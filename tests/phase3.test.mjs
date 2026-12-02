import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { store } from '../backend/db.mjs';
import { classifyPageRole, selectRelevantChunks, verifyCitationsInCourse, evaluateCompositionLocally } from '../backend/ia.mjs';
import { COGNITIVE_PHASES, inferConversationPhase } from '../frontend/cognitive-engine.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = 'http://localhost:3000';

test('Phase 3.1 : classifyPageRole distingue sommaire (p.5), leçon (p.29) et exercices (p.34)', () => {
  const simo = store.data.cours.find(c => /simo/i.test(c.titre)) || store.data.cours[0];
  assert.ok(simo && Array.isArray(simo.pages) && simo.pages.length >= 35, 'Manuel SIMO présent');

  const p5 = simo.pages.find(p => p.page === 5);
  const p29 = simo.pages.find(p => p.page === 29);
  const p34 = simo.pages.find(p => p.page === 34);

  assert.equal(classifyPageRole(p5.text, 5), 'toc');
  assert.equal(classifyPageRole(p29.text, 29), 'lesson');
  assert.equal(classifyPageRole(p34.text, 34), 'exercises');
});

test('Phase 3.2 : Ciblage force de Lorentz résout la leçon Page 29 (jamais Sommaire p.5)', () => {
  const simo = store.data.cours.find(c => /simo/i.test(c.titre)) || store.data.cours[0];
  const notions = store.data.notions.filter(n => n.cours_id === simo.id);
  const morceaux = store.data.morceaux.filter(m => m.cours_id === simo.id);

  const chunks = selectRelevantChunks(simo, morceaux, 'C est quoi la force de Lorentz ?', 6);
  assert.ok(chunks.length > 0);
  assert.notEqual(Number(chunks[0].page), 5, 'Le sommaire p.5 ne doit pas passer en tête');
  assert.ok(chunks.some(c => Number(c.page) === 29), 'Page 29 incluse dans les morceaux pertinents');

  const verified = verifyCitationsInCourse(
    [{ page: 29, extrait: 'Caractéristiques de la force de Lorentz' }],
    simo,
    notions,
    { preferredPages: chunks.map(c => Number(c.page)), allowToc: false, allowExercises: false }
  );
  assert.equal(verified.length, 1);
  assert.equal(Number(verified[0].page), 29);
});

test('Phase 3.3 : Évolution cognitive humaniste en 4 phases fluides', () => {
  assert.equal(COGNITIVE_PHASES.length, 4);
  const p1 = inferConversationPhase([], 'C est quoi le champ magnétique ?');
  assert.equal(p1.index, 1);
  const p3 = inferConversationPhase(
    [{ role: 'eleve', texte_reponse: 'a' }, { role: 'eleve', texte_reponse: 'b' }],
    'Pourquoi le produit vectoriel est nul ici ?'
  );
  assert.equal(p3.index, 3);
  const p4 = inferConversationPhase(
    [{ role: 'eleve', texte_reponse: 'a' }, { role: 'eleve', texte_reponse: 'b' }, { role: 'eleve', texte_reponse: 'c' }],
    'Que devient la trajectoire si on double B ?'
  );
  assert.equal(p4.index, 4);
});

test('Phase 3.4 : Flèches et zone Graphe supprimées, encadrement à l arrivée présent', () => {
  const html = fs.readFileSync(path.join(ROOT, 'frontend/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'frontend/app.js'), 'utf8');
  const pdfJs = fs.readFileSync(path.join(ROOT, 'frontend/pdf-viewer.js'), 'utf8');

  assert.equal(html.includes('id="arrow-overlay"'), false, 'SVG flèche supprimé de index.html');
  assert.equal(appJs.includes('computeArrowPath'), false, 'computeArrowPath supprimé de app.js');
  assert.equal(appJs.includes('drawAnimatedBezierArrow'), false, 'drawAnimatedBezierArrow supprimé de app.js');
  assert.equal(appJs.includes('data-stab="graphe"'), false, 'Onglet Graphe supprimé de app.js');
  assert.equal(appJs.includes('data-quick-graph'), false, 'Bouton rapide Graphe supprimé de app.js');
  assert.equal(pdfJs.includes("classList.add('arrived')"), true, 'Encadrement doux à l arrivée actif dans pdf-viewer.js');
});

test('Phase 3.5 : Design 2026–2028 Dark-First + glassmorphism scopé + fiches colorées (0 violet)', () => {
  const css = fs.readFileSync(path.join(ROOT, 'frontend/styles.css'), 'utf8');
  const blurRules = css.match(/^\s*backdrop-filter\s*:\s*blur\(16px\)/gm) || [];
  assert.equal(blurRules.length <= 10 && blurRules.length >= 1, true, 'Glassmorphism blur(16px) strictement scopé');
  assert.equal(/#(6366f1|8b5cf6|7c3aed|a855f7|9333ea|d946ef|ec4899)/i.test(css), false, 'Zéro hex violet/magenta');
  assert.equal(css.includes('--bg-base: #090B10'), true, 'Fond Dark-First #090B10 configuré');
  assert.equal(css.includes('--bg-base: #F8FAFC'), true, 'Mode clair #F8FAFC configuré');
  for (const tone of ['tone-blue', 'tone-teal', 'tone-green', 'tone-amber', 'tone-slate']) {
    assert.equal(css.includes(`.sheet-cell.${tone}`), true, `Style ${tone} présent pour les fiches`);
  }
});

test('Phase 3.6 : Synthèse vocale neuronale Gemini 3.8 Flash TTS via POST /api/voix/synthese', async () => {
  const sessRes = await fetch(`${BASE_URL}/api/auth/session-locale`, { method: 'POST' });
  assert.equal(sessRes.status, 200);
  const { token } = await sessRes.json();

  const ttsRes = await fetch(`${BASE_URL}/api/voix/synthese`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      texte: 'Bonjour Charles, on avance pas à pas sur le chapitre.',
      voix: 'Sulafat',
      langue: 'fr'
    })
  });
  assert.equal(ttsRes.status, 200);
  const data = await ttsRes.json();
  assert.equal(data.ok, true);
  assert.equal(data.mime_type, 'audio/wav');
  assert.ok(typeof data.audio_base64 === 'string' && data.audio_base64.length > 5000);

  const wavHead = Buffer.from(data.audio_base64, 'base64').subarray(0, 4).toString('ascii');
  assert.equal(wavHead, 'RIFF', 'Audio décodé valide au format WAV RIFF');
});

test('Phase 3.7 : Branding WISE, micro-interactions, diagramme SVG et notation stricte 0/20 sur charabia', () => {
  const html = fs.readFileSync(path.join(ROOT, 'frontend/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'frontend/app.js'), 'utf8');
  const compJs = fs.readFileSync(path.join(ROOT, 'frontend/composition-studio.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'frontend/styles.css'), 'utf8');

  assert.equal(html.includes('>WISE</span>'), true, 'Marque WISE affichée dans la sidebar');
  assert.equal(appJs.includes('btn-ripple-wave'), true, 'Onde de clic sur boutons présente');
  assert.equal(appJs.includes('buildMasteryCurveSvg'), true, 'Courbe SVG de maîtrise présente');
  assert.equal((appJs + compJs).includes('exam-answer-pad'), true, 'Zone rédaction composition stylée');
  assert.equal(css.includes('--glass-specular'), true, 'Translucidité lumineuse présente');
  assert.equal((css.match(/^\s*backdrop-filter\s*:\s*blur\(16px\)/gm) || []).length <= 10, true, 'Glassmorphism strictement scopé');

  const enonce = 'Exercice 1 : Déterminer la force de Lorentz F = q V vectoriel B agissant sur une particule chargée en mouvement dans un champ magnétique uniforme B en tesla.';
  const gib = evaluateCompositionLocally(enonce, 'asdfghjkl qwerty zxcvb dfgdfg dfgdfg');
  assert.equal(gib.note_sur_20, 0, 'Charabia clavier strictement noté 0/20');

  const realAnswer = evaluateCompositionLocally(
    enonce,
    'D après le cours sur la force de Lorentz, la particule chargée de charge q animée d une vitesse V dans un champ magnétique uniforme B subit la force F = q V B sin alpha en newton.'
  );
  assert.ok(realAnswer.note_sur_20 >= 10, `Réponse pertinente doit obtenir >= 10/20 (reçu ${realAnswer.note_sur_20})`);
});
