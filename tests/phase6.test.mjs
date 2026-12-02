import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { store } from '../backend/db.mjs';
import { getSimoFixture } from './_fixtures.mjs';
import { selectCleanChapterPages } from '../backend/modules/sheets-engine.mjs';
import { renderScientificDiagramSvg, sanitizeLatexText } from '../frontend/diagram-engine.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = 'http://localhost:3000';
const FORBIDDEN_PURPLES = ['#6366f1', '#8b5cf6', '#7c3aed', '#a855f7', '#9333ea'];

test('Phase 6.1 : selectCleanChapterPages exclut 100 % du sommaire (toc) même si une notion pointe dessus', () => {
  const { simo } = getSimoFixture(store);
  assert.ok(simo, 'Le cours Simo doit exister');

  const fakeTocNotion = { id: 999999, titre: 'Table des matières test', page_debut: 1, page_fin: 6 };
  const { selectedPages, excludedTocPages } = selectCleanChapterPages(simo, fakeTocNotion, 6);
  assert.ok(selectedPages.length >= 2, 'Doit basculer sur de vraies pages de leçon');
  for (const p of selectedPages) {
    assert.ok(!excludedTocPages.includes(Number(p.page)), `Page sommaire ${p.page} ne doit jamais être retenue`);
    assert.ok(!/table des mati[eè]res|(?:\.\s*){4,}\d+/i.test(String(p.text || '').slice(0, 350)));
  }
});

test('Phase 6.2 : vectors_forces sans plan incliné en espace libre vs avec angle_deg = 30', () => {
  const freeSpaceSvg = renderScientificDiagramSvg({
    type: 'vectors_forces',
    titre: 'Force de Lorentz en espace libre',
    config: {
      system_label: 'q+',
      vectors: [
        { label: 'v', angle_deg: 0, length: 80 },
        { label: 'F_B', angle_deg: 90, length: 75 }
      ]
    }
  });
  assert.ok(freeSpaceSvg.includes('<svg') && !freeSpaceSvg.includes('alpha ='), 'Espace libre ne doit jamais afficher alpha = ni faux plan');

  const inclineSvg = renderScientificDiagramSvg({
    type: 'vectors_forces',
    titre: 'Plan incliné à 30°',
    config: { angle_deg: 30, system_label: 'Bloc' }
  });
  assert.ok(inclineSvg.includes('alpha = 30°'), 'Plan incliné explicite doit afficher alpha = 30°');

  const repairedTab = sanitizeLatexText('1.6 \times 10^{-19}');
  assert.ok(repairedTab.includes('\\times'), 'Doit réparer \\t avalé par JSON en \\times');
});

test('Phase 6.3 : Routes HTTP Phase 6 (/generer-fiche & /resumes) + épuration UI + KaTeX partout', { timeout: 60000 }, async () => {
  const demoCours = store.data.cours.find(c => c.utilisateur_id === 1 && c.statut === 'pret') || store.data.cours[0];
  assert.ok(demoCours?.id);

  const rFiche = await fetch(`${BASE_URL}/api/fiches-studio/generer-fiche`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cours_id: demoCours.id,
      mode: 'fiche_revision',
      longueur: 'detaille',
      langue: 'fr'
    })
  });
  assert.equal(rFiche.status, 201);
  const fData = await rFiche.json();
  assert.equal(fData.ok, true);
  assert.ok(fData.fiche?.titre && fData.fiche?.resume_executif);
  assert.ok(Array.isArray(fData.fiche?.formulaire_decode));
  assert.ok(Array.isArray(fData.fiche?.auto_test_flash));
  assert.ok(fData.fiche?.schema_diagram?.type);

  const rRes = await fetch(`${BASE_URL}/api/resumes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cours_id: demoCours.id,
      longueur: 'court',
      langue: 'fr'
    })
  });
  assert.equal(rRes.status, 200);
  const resData = await rRes.json();
  assert.ok(resData.resume?.titre && Array.isArray(resData.resume?.plan_structure) && Array.isArray(resData.resume?.idees_cles));

  const sheetsStudio = fs.readFileSync(path.join(ROOT, 'frontend/sheets-studio.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'frontend/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'frontend/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'frontend/styles.css'), 'utf8');

  assert.ok(sheetsStudio.includes('renderScientificDiagramSvg') && sheetsStudio.includes('Je ne sais pas'));
  assert.ok(sheetsStudio.includes('renderMathInElementSafe(box.querySelector(\'#resume-reader-stage\'))'));
  assert.ok(!html.includes('btn-topbar-theme'), 'Bouton thème doublon supprimé');
  assert.ok(!appJs.includes("prompt('Nouvelle matière"), 'Plus de prompt() natif navigateur');
  const blurRules = css.match(/^\s*backdrop-filter\s*:\s*blur\(16px\)/gm) || [];
  assert.ok(blurRules.length <= 10);
  const cardRule = css.match(/\.card\s*\{[^}]*\}/);
  assert.ok(cardRule && !cardRule[0].includes('backdrop-filter'));
  for (const hex of FORBIDDEN_PURPLES) {
    assert.ok(!css.toLowerCase().includes(hex), `Hex violet interdit détecté: ${hex}`);
  }
});
