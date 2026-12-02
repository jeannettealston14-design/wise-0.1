import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { store } from '../backend/db.mjs';
import { getSimoFixture } from './_fixtures.mjs';
import { cleanTextForNaturalSpeech } from '../backend/ia.mjs';
import {
  MINISTRY_EXAM_PROTOTYPES,
  EXAM_PROTOTYPES_EXTENDED,
  findExamPrototype
} from '../backend/epreuves-officielles.mjs';
import {
  selectCompliantCourseContext,
  validateExamCompliance
} from '../backend/modules/exam-studio-engine.mjs';
import {
  renderScientificDiagramSvg,
  sanitizeLatexText
} from '../frontend/diagram-engine.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = 'http://localhost:3000';
const FORBIDDEN_PURPLES = ['#6366f1', '#8b5cf6', '#7c3aed', '#a855f7', '#9333ea'];

test('Phase 5.1 : Normes officielles APC / LMD / GCE / Libres & exclusion stricte du sommaire PDF', () => {
  assert.equal(MINISTRY_EXAM_PROTOTYPES.length, 7);
  assert.ok(EXAM_PROTOTYPES_EXTENDED.length >= 8);
  assert.equal(findExamPrototype('proto_minesec_examen_obc').id, 'proto_minesec_apc_sciences');
  assert.equal(findExamPrototype('proto_universite_hors_canevas').id, 'proto_univ_lmd_partiel');
  assert.equal(findExamPrototype('proto_minesec_apc_maths').total_points, 20);

  const { simo } = getSimoFixture(store);
  assert.ok(simo, 'Le cours Simo doit être présent');
  const ctx = selectCompliantCourseContext({ userId: simo.utilisateur_id || 1, cours: simo, modeCiblage: 'faibles' });
  assert.ok(ctx.selectedPages.length >= 2, 'Doit sélectionner de vraies pages de leçon');
  assert.ok(!ctx.sliceText.includes('Table des matières'), 'Le sommaire doit être strictement exclu');
  for (const p of ctx.selectedPages) {
    assert.ok(!ctx.excludedTocPages.includes(Number(p.page)), `Page sommaire ${p.page} ne doit pas fuiter`);
  }
});

test('Phase 5.2 : Validateur Gatekeeper — rejet non-conforme & validation APC / Université LMD 20/20', () => {
  const apcProto = findExamPrototype('proto_minesec_apc_sciences');
  const badExam = {
    prototype_id: apcProto.id,
    sections: [{ titre_partie: 'Exo 1', points_partie: 7, contenu: 'Question courte' }],
    enonce_complet: 'Table des matières ..... 5 Explique le principe fondamental mobilisé et précise les hypothèses. Question (2 pts).'
  };
  const badAudit = validateExamCompliance(badExam, apcProto);
  assert.equal(badAudit.conforme, false);
  assert.ok(badAudit.blocages.length >= 2, 'Doit détecter sommaire + barème faux + sections manquantes');

  const goodApcExam = {
    prototype_id: apcProto.id,
    sections: [
      { titre_partie: 'PARTIE A : ÉVALUATION DES RESSOURCES (12 points)', points_partie: 12, contenu: '...' },
      { titre_partie: 'PARTIE B : ÉVALUATION DES COMPÉTENCES (8 points)', points_partie: 8, contenu: '...' }
    ],
    enonce_complet: `REPUBLIQUE DU CAMEROUN • MINESEC / OBC • ÉPREUVE DE PHYSIQUE (APC)
PARTIE A : EVALUATION DES RESSOURCES (12 points)
EXERCICE 1 : Vérification des savoirs (4 points)
1. Définir force magnétique de Lorentz et donner son unité SI. (2 pts)
2. Énoncer la règle de la main droite et préciser les vecteurs. (2 pts)
EXERCICE 2 : Application directe des savoirs (8 points)
Un électron (q = -1,6e-19 C) pénètre à v = 2e6 m/s dans un champ B = 0,4 T orthogonal.
Calculer l'intensité F = |q| v B. (4 pts) et le rayon R = mv/(|q|B). (4 pts)
PARTIE B : EVALUATION DES COMPETENCES (8 points)
SITUATION PROBLEME CONTEXTUALISEE :
Dans un atelier hospitalier à Yaoundé, on règle un spectromètre avec U = 4000 V et B = 0,25 T pour trier deux isotopes.
TACHE 1 : Déterminer la vitesse d'injection v à la sortie de la chambre d'accélération. (3 pts)
TACHE 2 : Justifier le sens de déviation sur l'écran et calculer la séparation. (3 pts)
TACHE 3 : Proposer un réglage de sécurité. Critères : Pertinence, Utilisation correcte des outils, Cohérence. (2 pts)`
  };
  const goodApcAudit = validateExamCompliance(goodApcExam, apcProto);
  assert.equal(goodApcAudit.conforme, true, `Blocages inattendus: ${goodApcAudit.blocages.join('; ')}`);
  assert.equal(goodApcAudit.total_points_detecte, 20);

  const lmdProto = findExamPrototype('proto_univ_lmd_partiel');
  const goodLmdExam = {
    prototype_id: lmdProto.id,
    sections: [
      { titre_partie: 'PARTIE I : MAÎTRISE CONCEPTUELLE (5 points)', points_partie: 5, contenu: '...' },
      { titre_partie: 'PARTIE II : PROBLÈME PROGRESSIF (8 points)', points_partie: 8, contenu: '...' },
      { titre_partie: 'PARTIE III : ÉTUDE DE CAS CRITIQUE (7 points)', points_partie: 7, contenu: '...' }
    ],
    enonce_complet: `UNIVERSITE - EXAMEN TERMINAL LMD (20 points)
PARTIE I : MAITRISE CONCEPTUELLE ET DEMONSTRATION (5 points)
1. Démontrer le théorème du travail de la force de Lorentz W = 0 dans un champ magnétostatique. (3 pts)
2. Préciser le domaine de validité relativiste. (2 pts)
PARTIE II : PROBLEME PROGRESSIF DE MODELISATION (8 points)
On considère un cyclotron accélérant des protons (m = 1,67e-27 kg, B = 1,2 T, R = 0,5 m).
1. Établir l'expression de la pulsation cyclotron. On admettra f = qB/(2pi m) pour la suite. (4 pts)
2. Calculer l'énergie cinétique maximale en MeV. (4 pts)
PARTIE III : ETUDE DE CAS CRITIQUE ET TRANSFERT (7 points)
Analyser la perte de synchronisme à haute vitesse et proposer une correction de fréquence. (7 pts)`
  };
  const goodLmdAudit = validateExamCompliance(goodLmdExam, lmdProto);
  assert.equal(goodLmdAudit.conforme, true, `Blocages LMD: ${goodLmdAudit.blocages.join('; ')}`);
});

test('Phase 5.3 : Moteur schémas SVG (6 types), nettoyage LaTeX & voix sans JSON de diagramme', () => {
  for (const type of ['vectors_forces', 'circuit', 'graph_curve', 'geometry', 'process_flow', 'concept_map']) {
    const html = renderScientificDiagramSvg({
      type,
      titre: `Test ${type}`,
      legende: 'Légende vérifiée',
      config: {}
    });
    assert.ok(html.includes('<svg') && html.includes('</svg>'), `SVG invalide pour ${type}`);
    for (const badHex of FORBIDDEN_PURPLES) {
      assert.ok(!html.toLowerCase().includes(badHex), `Hex violet interdit détecté dans ${type}`);
    }
  }

  const fixed = sanitizeLatexText('$$\\\\vec{F} = q\\\\,\\\\vec{v} \\\\times \\\\vec{B} + \\\\frac{1}{2}mv^2$$');
  assert.ok(fixed.includes('\\vec{F}') && !fixed.includes('\\\\vec'));

  const spoken = cleanTextForNaturalSpeech(
    'La force vaut $F = qvB$.\n```wise-diagram\n{"type":"vectors_forces","config":{}}\n```\nElle courbe la trajectoire.'
  );
  assert.ok(!spoken.includes('wise-diagram') && !spoken.includes('vectors_forces'));
});

test('Phase 5.4 : Routes HTTP Phase 5 live + KaTeX Tableau Humain + invariants visuels', { timeout: 60000 }, async () => {
  const rProto = await fetch(`${BASE_URL}/api/epreuves/prototypes`);
  assert.equal(rProto.status, 200);
  const protoData = await rProto.json();
  assert.ok(Array.isArray(protoData.prototypes) && protoData.prototypes.length >= 8);

  const rCreate = await fetch(`${BASE_URL}/api/epreuves`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      titre: 'Test Phase 5 Mécanique / Lorentz',
      matiere: 'Physique',
      enonce: 'Exercice 1 (4 pts): Un proton q = 1.6e-19 C se déplace à v = 1e6 m/s dans B = 0.5 T orthogonal. Calculer F = q v B.'
    })
  });
  assert.equal(rCreate.status, 201);
  const { epreuve } = await rCreate.json();
  assert.ok(epreuve?.id);

  const rBoard = await fetch(`${BASE_URL}/api/epreuves/${epreuve.id}/corrige-detaille`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ langue: 'fr' })
  });
  assert.equal(rBoard.status, 200);
  const boardData = await rBoard.json();
  assert.ok(boardData.corrige && Array.isArray(boardData.corrige.exercices) && boardData.corrige.exercices.length >= 1);
  assert.ok(Array.isArray(boardData.corrige.exercices[0].etapes) && boardData.corrige.exercices[0].etapes.length >= 1);

  const appJs = fs.readFileSync(path.join(ROOT, 'frontend/app.js'), 'utf8');
  const compJs = fs.readFileSync(path.join(ROOT, 'frontend/composition-studio.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'frontend/styles.css'), 'utf8');
  assert.ok((appJs + compJs).includes('#generated-exam-preview-body') && (appJs + compJs).includes('hydrateCorrectionBoard'));
  const blurRules = css.match(/^\s*backdrop-filter\s*:\s*blur\(16px\)/gm) || [];
  assert.ok(blurRules.length <= 10);
  const cardRule = css.match(/\.card\s*\{[^}]*\}/);
  assert.ok(cardRule && !cardRule[0].includes('backdrop-filter'));
  for (const hex of FORBIDDEN_PURPLES) {
    assert.ok(!css.toLowerCase().includes(hex), `Hex violet interdit dans styles.css: ${hex}`);
  }
});
