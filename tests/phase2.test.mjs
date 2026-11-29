import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SUPPORTED_LANGUAGES,
  TRANSLATIONS,
  t,
  buildLanguageDirective,
  getLanguageMeta
} from '../frontend/i18n.js';
import {
  detectDocumentLanguage,
  detectSubjectAutomatically,
  extractDeepCourseHierarchy
} from '../backend/deep-analyzer.mjs';
import { MINISTRY_EXAM_PROTOTYPES } from '../backend/epreuves-officielles.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

test('1. i18n couvre 7 langues dont Auto et arabe RTL', () => {
  assert.equal(SUPPORTED_LANGUAGES.length, 7);
  for (const code of ['fr', 'en', 'es', 'de', 'pt', 'ar']) {
    assert.ok(TRANSLATIONS[code]?.nav_study, `Traduction manquante pour ${code}`);
  }
  assert.equal(t('nav_study', '', 'en'), 'PDF Study');
  assert.equal(t('nav_study', '', 'es'), 'Estudio PDF');
  assert.equal(getLanguageMeta('ar').dir, 'rtl');
  assert.ok(buildLanguageDirective('en').includes('English'));
  assert.ok(buildLanguageDirective('auto').includes('detect the exact language'));
});

test('2. Deep Analyzer multilingue détecte langue, matière anglaise et sommaire anglais', () => {
  const enPhysics = `
    Table of Contents
    Chapter 1 Kinematics and Forces . . . . . . 1
    1.1 Velocity and Acceleration . . . . . . 2
    Chapter 2 Gravity and Newton Laws . . . . . . 8
    2.1 Universal Gravitation . . . . . . 9
  `;
  const frText = 'Dans ce chapitre, nous étudions les forces et la cinématique dans un référentiel galiléen.';
  assert.equal(detectDocumentLanguage(enPhysics + ' Motion and velocity in physics with acceleration and force.'), 'en');
  assert.equal(detectDocumentLanguage(frText), 'fr');
  assert.equal(detectSubjectAutomatically('Physics Grade 12', enPhysics), 'Physique');

  const pages = [
    { page: 1, text: enPhysics },
    ...Array.from({ length: 12 }, (_, i) => ({
      page: i + 2,
      text: i < 7 ? 'Chapter 1 Kinematics velocity and acceleration m/s^2' : 'Chapter 2 Gravity Newton gravitation F = G m1 m2 / r^2'
    }))
  ];
  const hierarchy = extractDeepCourseHierarchy(pages, 'Physics Book');
  assert.ok(hierarchy.length >= 2);
});

test('3. Prototypes officiels incluent GCE Anglophone et International', () => {
  assert.equal(MINISTRY_EXAM_PROTOTYPES.length, 7);
  assert.ok(MINISTRY_EXAM_PROTOTYPES.some(p => p.id === 'proto_gce_olevel_alevel'));
  assert.ok(MINISTRY_EXAM_PROTOTYPES.some(p => p.id === 'proto_international_adaptive'));
});

test('4. Intégration serveur multilingue et génération Gemini en anglais', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'frontend/index.html'), 'utf8');
  assert.ok(html.includes('topbar-lang-select'), 'Sélecteur de langue manquant dans index.html');

  const baseUrl = 'http://127.0.0.1:3000';

  const rBad = await fetch(`${baseUrl}/api/utilisateur/langue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ langue: 'xx' })
  });
  assert.equal(rBad.status, 400);

  const rEn = await fetch(`${baseUrl}/api/utilisateur/langue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ langue: 'en' })
  });
  assert.equal(rEn.status, 200);
  const enData = await rEn.json();
  assert.equal(enData.langue, 'en');

  const rAccueil = await fetch(`${baseUrl}/api/accueil`);
  const acc = await rAccueil.json();
  assert.equal(acc.utilisateur.langue, 'en');

  // Appel Gemini réel en anglais via relais sécurisé
  const rSess = await fetch(`${baseUrl}/api/auth/session-locale`, { method: 'POST' });
  const { token } = await rSess.json();
  const rGem = await fetch(`${baseUrl}/api/ia/generer`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      systemInstruction: `${buildLanguageDirective('en')} Answer concisely in one sentence.`,
      userPrompt: 'Explain Newton first law of inertia briefly.',
      fonction: 'test_phase2_en'
    })
  });
  assert.equal(rGem.status, 200);
  const gem = await rGem.json();
  assert.equal(gem.ok, true);
  assert.equal(gem.fournisseur, 'backend-gemini-interactions');
  assert.ok(/\b(?:object|motion|rest|force|inertia|body|remains)\b/i.test(gem.rawText || ''), `Réponse attendue en anglais : ${gem.rawText}`);

  // Restauration propre en français pour l'utilisateur
  await fetch(`${baseUrl}/api/utilisateur/langue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ langue: 'fr' })
  });
});
