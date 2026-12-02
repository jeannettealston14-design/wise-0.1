import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { store, searchChunksFTS5, getSqliteStats } from '../backend/db.mjs';
import { reviewCardFSRS6 } from '../backend/fsrs.mjs';
import { detectSubjectAutomatically, extractDeepCourseHierarchy } from '../backend/deep-analyzer.mjs';
import { MINISTRY_EXAM_PROTOTYPES } from '../backend/epreuves-officielles.mjs';
import { streamServiceIA } from '../backend/ia.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

test('1. Migration SQLite et recherche FTS5 préservent toutes les données', () => {
  const jsonOrig = JSON.parse(fs.readFileSync(path.join(ROOT, 'donnees.json'), 'utf8'));
  for (const key of ['utilisateurs', 'dossiers', 'cahiers', 'cours', 'notions', 'morceaux', 'cartes', 'messages', 'epreuves']) {
    assert.ok(
      (store.data[key]?.length || 0) >= (jsonOrig[key]?.length || 0),
      `Perte de données détectée sur ${key} (${store.data[key]?.length || 0} < ${jsonOrig[key]?.length || 0})`
    );
  }
  const stats = getSqliteStats();
  assert.ok(stats.kv_keys >= 25);
  assert.ok(stats.fts_chunks >= 200);

  const hits = searchChunksFTS5(2, 'gravitation newton champ', 3);
  assert.ok(hits.length >= 1, 'FTS5 doit retrouver des pages sur la gravitation dans le manuel');
});

test('2. Algorithme FSRS-6 DSR calcule des intervalles cohérents pour les 4 notes', () => {
  const baseCard = { id: 999, facilite: 2.5, intervalle_jours: 0 };
  const cAgain = reviewCardFSRS6({ ...baseCard }, 'a_revoir', '2026-11-29');
  const cHard = reviewCardFSRS6({ ...baseCard }, 'difficile', '2026-11-29');
  const cGood = reviewCardFSRS6({ ...baseCard }, 'bien', '2026-11-29');
  const cEasy = reviewCardFSRS6({ ...baseCard }, 'facile', '2026-11-29');

  assert.equal(cGood.fsrs_version, 'FSRS-6');
  assert.equal(cAgain.intervalle_jours, 0);
  assert.equal(cHard.intervalle_jours, 1);
  assert.ok(cEasy.intervalle_jours >= cGood.intervalle_jours);
  assert.ok(cGood.stability > 0 && cGood.difficulty >= 1 && cGood.difficulty <= 10);

  // Rétrocompatibilité avec une carte déjà revue sous SM-2
  const migrated = reviewCardFSRS6({ id: 1000, facilite: 2.35, intervalle_jours: 5 }, 'bien', '2026-11-29');
  assert.ok(migrated.intervalle_jours >= 5);
  assert.equal(migrated.reps, 2);
});

test('3. Deep Analyzer détecte la matière sans formulaire et extrait la hiérarchie du manuel', () => {
  const coursPhys = store.data.cours.find(c => c.id === 2) || store.data.cours[0];
  assert.ok(coursPhys, 'Un cours de référence doit exister');
  const detected = detectSubjectAutomatically(coursPhys.titre, coursPhys.texte_nettoye || '');
  assert.equal(detected, 'Physique');

  const hierarchy = extractDeepCourseHierarchy(coursPhys.pages || [], coursPhys.titre);
  assert.ok(Array.isArray(hierarchy) && hierarchy.length >= 2);
});

test('4. Référentiel officiel APC MINEDUB/MINESEC/GCE/International valide', () => {
  assert.ok(MINISTRY_EXAM_PROTOTYPES.length >= 5);
  for (const p of MINISTRY_EXAM_PROTOTYPES) {
    assert.ok(p.id && p.code_officiel && p.duree_recommandee_min > 0 && Array.isArray(p.structure_officielle));
  }
});

test('5. Assets locaux PDF.js/KaTeX et zéro CDN ni backdrop-filter coûteux', () => {
  for (const rel of [
    'frontend/vendor/pdfjs/pdf.min.mjs',
    'frontend/vendor/pdfjs/pdf.worker.min.mjs',
    'frontend/vendor/katex/katex.min.js',
    'frontend/vendor/katex/katex.min.css',
    'frontend/vendor/katex/auto-render.min.js'
  ]) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `Fichier local manquant: ${rel}`);
    assert.ok(fs.statSync(full).size > 1000, `Fichier vide: ${rel}`);
  }

  const appJs = fs.readFileSync(path.join(ROOT, 'frontend/app.js'), 'utf8');
  const pdfJs = fs.readFileSync(path.join(ROOT, 'frontend/pdf-viewer.js'), 'utf8');
  const geminiJs = fs.readFileSync(path.join(ROOT, 'frontend/gemini-client.js'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(ROOT, 'frontend/styles.css'), 'utf8');

  assert.ok(!pdfJs.includes('cdnjs.cloudflare.com'));
  assert.ok(!appJs.includes('cdn.jsdelivr.net'));
  assert.ok(!geminiJs.includes('/api/config/cle-locale'));
  assert.ok(!geminiJs.includes('generativelanguage.googleapis.com'));
  const blurRules = stylesCss.match(/^\s*backdrop-filter\s*:\s*blur\(16px\)/gm) || [];
  assert.ok(blurRules.length >= 1 && blurRules.length <= 10, 'Glassmorphism strictement scopé aux barres flottantes et modals');
  const cardRuleMatch = stylesCss.match(/\.card\s*\{[^}]*\}/);
  assert.ok(cardRuleMatch && !cardRuleMatch[0].includes('backdrop-filter'), 'Zéro backdrop-filter sur .card');
});

test('6. Sécurité HTTP, relais IA backend et streaming SSE Gemini en direct', async () => {
  const baseUrl = 'http://127.0.0.1:3000';

  const rSante = await fetch(`${baseUrl}/api/sante`);
  assert.equal(rSante.status, 200);
  const sante = await rSante.json();
  assert.equal(sante.statut, 'ok');
  assert.equal(sante.cle_configuree, true);

  // Route critique supprimée -> 410 et aucune clé exposée
  const rCle = await fetch(`${baseUrl}/api/config/cle-locale`);
  assert.equal(rCle.status, 410);
  const txtCle = await rCle.text();
  assert.ok(!txtCle.includes('AQ.') && !txtCle.includes('AIza'));

  // Accès non authentifié au relais IA refusé -> 401
  const rUnauth = await fetch(`${baseUrl}/api/ia/generer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userPrompt: 'Test sécurité' })
  });
  assert.equal(rUnauth.status, 401);

  // Vérification assets locaux servis en HTTP 200
  const rKatexCss = await fetch(`${baseUrl}/vendor/katex/katex.min.css`);
  assert.equal(rKatexCss.status, 200);
  const rPdfJs = await fetch(`${baseUrl}/vendor/pdfjs/pdf.min.mjs`);
  assert.equal(rPdfJs.status, 200);

  // Prototypes APC exposés
  const rProto = await fetch(`${baseUrl}/api/epreuves/prototypes`);
  assert.equal(rProto.status, 200);
  const protData = await rProto.json();
  assert.ok(protData.prototypes.length >= 5);

  // Session locale -> Bearer token sans clé API -> appel Gemini réel côté serveur
  const rSess = await fetch(`${baseUrl}/api/auth/session-locale`, { method: 'POST' });
  assert.equal(rSess.status, 200);
  const sess = await rSess.json();
  assert.ok(sess.token && sess.token.length >= 24);
  assert.ok(!JSON.stringify(sess).includes('AQ.'));

  const rGen = await fetch(`${baseUrl}/api/ia/generer`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sess.token}`
    },
    body: JSON.stringify({
      systemInstruction: 'Réponds très brièvement en français.',
      userPrompt: 'Donne en une phrase le sens physique de la deuxième loi de Newton.',
      fonction: 'test_phase1_live'
    })
  });
  assert.equal(rGen.status, 200);
  const genData = await rGen.json();
  assert.equal(genData.ok, true);
  assert.equal(genData.fournisseur, 'backend-gemini-interactions');
  assert.ok(String(genData.rawText || '').length > 10);

  // Validation stream HTTP + test streamServiceIA réel en SSE Gemini
  const rBadStream = await fetch(`${baseUrl}/api/conversations/1/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sess.token}`
    },
    body: JSON.stringify({ texte: '' })
  });
  assert.equal(rBadStream.status, 400);

  let deltas = 0;
  const sRes = await streamServiceIA({
    utilisateur: { id: 1 },
    fonction: 'test_sse_live',
    roleSysteme: 'Réponds brièvement en français.',
    contexte: '',
    tache: 'Explique la gravité en une courte phrase.',
    onDelta: chunk => { if (chunk) deltas += 1; }
  });
  assert.equal(sRes.mode, 'gemini');
  assert.ok(deltas >= 1, 'Le streaming SSE doit émettre au moins un fragment en direct');
  assert.ok(sRes.text.length > 10);
});
