import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { store } from '../backend/db.mjs';
import { getSimoFixture, getActiveUser1Course } from './_fixtures.mjs';
import {
  buildSemanticCacheKey,
  getSemanticCacheEntry,
  setSemanticCacheEntry,
  assessOpenAnswerLocally,
  getBrainDashboardSnapshot
} from '../backend/brain-engine.mjs';
import {
  generateLocalMultiFormatQuestions,
  validateMultiFormatQuestions,
  evaluateSingleAssessmentItem
} from '../backend/modules/exercises-engine.mjs';
import { searchInsideCoursePages } from '../backend/modules/ocr-vision.mjs';
import { buildCourseMarkdownExport } from '../backend/modules/sheets-engine.mjs';
import { getPlanningState } from '../backend/modules/planning-engine.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = 'http://localhost:3000';

test('Phase 4.1 : Cerveau Central WISE — cache sémantique, snapshot et notation ouverte stricte', () => {
  const key = buildSemanticCacheKey('unit_test', ['doc1', 'ch2', 2]);
  setSemanticCacheEntry(key, { ok: true, sample: 'Lorentz' }, 900);
  const hit = getSemanticCacheEntry(key);
  assert.equal(hit?.sample, 'Lorentz');
  delete store.data.semantic_cache[key];

  const badCheck = assessOpenAnswerLocally(
    'Expliquer la force de Lorentz F = q v vectoriel B en tesla.',
    'asdfghjkl qwerty zxcvb dfgdfg'
  );
  assert.equal(badCheck.valide, false);
  assert.equal(badCheck.note_sur_20, 0);

  const goodCheck = assessOpenAnswerLocally(
    'Expliquer la force de Lorentz F = q v vectoriel B en tesla.',
    'D après le cours sur la force de Lorentz, la charge q animée d une vitesse v dans un champ magnétique B subit une force F orthogonale à v et B en tesla.'
  );
  assert.equal(goodCheck.valide, true);
  assert.ok(goodCheck.note_sur_20 >= 10);

  const snap = getBrainDashboardSnapshot(1);
  assert.ok(snap.readiness_score >= 5 && snap.readiness_score <= 99);
  assert.ok(snap.recommended_action && snap.recommended_action.view);
});

test('Phase 4.2 : Différenciation stricte QCM / QRC / Texte à trous et évaluation sémantique', () => {
  const simo = store.data.cours.find(c => /simo/i.test(c.titre)) || store.data.cours[0];
  const notions = store.data.notions.filter(n => n.cours_id === simo.id);

  const qcmList = generateLocalMultiFormatQuestions(simo, notions, 3, 'qcm');
  const qrcList = generateLocalMultiFormatQuestions(simo, notions, 3, 'qrc');
  const clozeList = generateLocalMultiFormatQuestions(simo, notions, 3, 'cloze');
  const mixList = validateMultiFormatQuestions([], simo, notions, 6, 'mixte');

  assert.ok(qcmList.every(q => q.type === 'qcm' && q.choix.length === 4));
  assert.ok(qrcList.every(q => q.type === 'qrc' && q.choix.length === 0 && Array.isArray(q.mots_cles)));
  assert.ok(clozeList.every(q => q.type === 'cloze' && q.enonce.includes('[________]')));
  assert.equal(new Set(mixList.map(q => q.type)).size, 3, 'Le mode mixte doit produire QCM, QRC et Cloze');

  const qrcItem = qrcList[0];
  const qrcGib = evaluateSingleAssessmentItem(qrcItem, 'zxcvb asdfg qwert');
  assert.equal(qrcGib.correct, false);
  assert.equal(qrcGib.score_01, 0);

  const clozeItem = clozeList[0];
  const clozeOk = evaluateSingleAssessmentItem(clozeItem, clozeItem.bonne_reponse);
  assert.equal(clozeOk.correct, true);
  assert.equal(clozeOk.score_01, 1);
});

test('Phase 4.3 : Recherche plein texte OCR/PDF hors sommaire, export Markdown et Planning FSRS', () => {
  const { simo, notions } = getSimoFixture(store);
  const hits = searchInsideCoursePages(simo, 'force de Lorentz', 5);
  assert.ok(hits.length > 0);
  assert.notEqual(hits[0].role, 'toc', 'Le sommaire ne doit jamais passer devant la leçon');
  assert.ok(hits.some(h => h.page === 29), 'Page 29 trouvée par recherche directe');

  const md = buildCourseMarkdownExport({ cours: simo, notions, userId: 1 });
  assert.ok(md.includes(`# ${simo.titre}`) && md.includes('## Chapitres'));

  const plan = getPlanningState(1);
  assert.ok(Array.isArray(plan.slots) && Array.isArray(plan.examens));
});

test('Phase 4.4 : Architecture modulaire frontend/backend + routes HTTP Phase 4 en direct', async () => {
  for (const rel of [
    'backend/brain-engine.mjs',
    'backend/modules/ocr-vision.mjs',
    'backend/modules/sheets-engine.mjs',
    'backend/modules/exercises-engine.mjs',
    'backend/modules/composition-engine.mjs',
    'backend/modules/planning-engine.mjs',
    'frontend/sheets-studio.js',
    'frontend/exercises-studio.js'
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Module manquant : ${rel}`);
  }

  const rSnap = await fetch(`${BASE_URL}/api/brain/snapshot`);
  assert.equal(rSnap.status, 200);
  const snap = await rSnap.json();
  assert.ok(typeof snap.readiness_score === 'number');

  const activeCourse = getActiveUser1Course(store);
  assert.ok(activeCourse?.id);
  let searchQuery = 'Lorentz';
  if (!/simo/i.test(activeCourse.titre)) {
    const samplePage = (activeCourse.pages || []).slice(2).find(p => String(p.text || '').trim().length > 40)
      || (activeCourse.pages || [])[0];
    const wordMatch = String(samplePage?.text || '').match(/[A-Za-zÀ-ÖØ-öø-ÿ]{6,}/);
    searchQuery = wordMatch ? wordMatch[0] : 'cours';
  }
  const rSearch = await fetch(`${BASE_URL}/api/cours/${activeCourse.id}/rechercher?q=${encodeURIComponent(searchQuery)}`);
  assert.equal(rSearch.status, 200);
  const sData = await rSearch.json();
  assert.ok(Array.isArray(sData.results) && sData.results.length >= 1);

  const rStudio = await fetch(`${BASE_URL}/api/cours/${activeCourse.id}/studio`);
  assert.equal(rStudio.status, 200);

  const rMd = await fetch(`${BASE_URL}/api/cours/${activeCourse.id}/export-markdown`);
  assert.equal(rMd.status, 200);
  const mdTxt = await rMd.text();
  assert.ok(mdTxt.includes(activeCourse.titre));

  // Cycle CRUD Notes personnelles
  const rCreateNote = await fetch(`${BASE_URL}/api/notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cours_id: activeCourse.id, titre: 'Test Note Phase 4', contenu: 'Méthode PFD vérifiée.' })
  });
  assert.equal(rCreateNote.status, 201);
  const { note } = await rCreateNote.json();
  assert.ok(note?.id);

  const rDelNote = await fetch(`${BASE_URL}/api/notes/${note.id}`, { method: 'DELETE' });
  assert.equal(rDelNote.status, 200);

  // Cycle CRUD Date Examen
  const rPlan = await fetch(`${BASE_URL}/api/planning`);
  assert.equal(rPlan.status, 200);

  const rExCreate = await fetch(`${BASE_URL}/api/examens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ matiere: 'Physique', date_examen: '2027-06-15', titre: 'Bac Blanc Test' })
  });
  assert.equal(rExCreate.status, 201);
  const { examen } = await rExCreate.json();
  assert.ok(examen?.id);

  const rExDel = await fetch(`${BASE_URL}/api/examens/${examen.id}`, { method: 'DELETE' });
  assert.equal(rExDel.status, 200);

  // Vérification validation stricte sur brouillon inexistant et exercice trop court
  const rBadDraft = await fetch(`${BASE_URL}/api/compositions/999999/brouillon`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ copie_texte: 'test' })
  });
  assert.equal(rBadDraft.status, 404);

  const rShortExo = await fetch(`${BASE_URL}/api/exercices/evaluer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cours_id: activeCourse.id, echelon: 1, enonce: 'Test', reponse_eleve: 'abc' })
  });
  assert.ok(rShortExo.status >= 400 && rShortExo.status < 600);
});
