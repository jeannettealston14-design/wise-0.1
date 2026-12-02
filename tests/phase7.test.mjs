import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  store,
  saveCourseChunkEmbeddings,
  getCourseChunkEmbeddings,
  deleteCourseChunkEmbeddings,
  getSqliteStats
} from '../backend/db.mjs';
import {
  updateNotionMasteryUnified,
  inferChatMasterySignal,
  getBrainDashboardSnapshot
} from '../backend/brain-engine.mjs';
import {
  parsePhysicalQuantity,
  arePhysicallyEquivalent,
  evaluateSingleAssessmentItem
} from '../backend/modules/exercises-engine.mjs';
import {
  cleanTextForNaturalSpeech,
  selectRelevantChunksHybrid,
  verifyCitationsInCourse
} from '../backend/ia.mjs';
import { renderScientificDiagramSvg } from '../frontend/diagram-engine.js';
import { renderWiseOwlSvg, MASCOT_STATES } from '../frontend/wise-mascot.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = 'http://localhost:3000';

test('Phase 7.1 : FSRS-6 unifié sur notions + inferChatMasterySignal sans faux positif', () => {
  const testNotionId = 998877;
  const beforeLen = store.data.progression_notions.length;
  try {
    const p = updateNotionMasteryUnified(1, testNotionId, 0.9, 'quiz');
    assert.equal(p.fsrs_version, 'FSRS-6');
    assert.ok(p.stability > 0 && p.retrievability > 0 && p.difficulty >= 1);
    assert.ok(p.prochaine_revision >= new Date().toISOString().slice(0, 10));

    const snap = getBrainDashboardSnapshot(1);
    assert.ok(snap.fsrs_summary && typeof snap.fsrs_summary.avg_retrievability_pct === 'number');
  } finally {
    store.data.progression_notions = store.data.progression_notions.filter(x => x.notion_id !== testNotionId);
    if (store.data.progression_notions.length !== beforeLen) store.save();
  }

  assert.equal(inferChatMasterySignal('Explique-moi le théorème ?'), null);
  const wrongWithConnector = inferChatMasterySignal(
    'Je pense que la vitesse vaut 10 m/s parce que m = 2 kg et g = 5.',
    'Attention, c’est inexact : tu confonds accélération et vitesse, vérifions le signe.'
  );
  assert.ok(wrongWithConnector !== null && wrongWithConnector < 0.5, 'Ne doit jamais donner 0.78 sur une erreur corrigée');

  const goodAnswer = inferChatMasterySignal(
    'D’après le PFD, somme des forces égale masse fois accélération donc a = F/m.',
    'Très bien ! Ton raisonnement est exact et bien justifié.'
  );
  assert.ok(goodAnswer >= 0.75);
});

test('Phase 7.2 : Équivalence mathématique/SI QRC (0,5 == 1/2, 500 g == 0.5 kg, km/h -> m/s) + erreur de signe', () => {
  const q1 = parsePhysicalQuantity('36 km/h');
  assert.ok(q1 && q1.baseUnit === 'm/s' && Math.abs(q1.siValue - 10) < 0.01);

  assert.equal(arePhysicallyEquivalent('0,5', '1/2').matched, true);
  assert.equal(arePhysicallyEquivalent('500 g', '0.5 kg').matched, true);
  assert.equal(arePhysicallyEquivalent('36 km/h', '10 m/s').matched, true);

  const signCheck = arePhysicallyEquivalent('-4.9 m/s²', '4.9 m/s²');
  assert.equal(signCheck.matched, false);
  assert.equal(signCheck.signError, true);

  const evalSign = evaluateSingleAssessmentItem({ type: 'qrc', enonce: 'Calculer a', bonne_reponse: '4.9 m/s²' }, '-4,9 m/s²');
  assert.equal(evalSign.correct, false);
  assert.ok(/signe/i.test(evalSign.feedback));

  const evalOk = evaluateSingleAssessmentItem({ type: 'qrc', enonce: 'Calculer m', bonne_reponse: '0.5 kg' }, '500 g');
  assert.equal(evalOk.correct, true);
  assert.equal(evalOk.score_01, 1);
});

test('Phase 7.3 : Infographies SVG Niveau Napkin (9 types + variables CSS Dark Mode) & Phonétique vocale', () => {
  const specs = [
    { type: 'comparison_matrix', titre: 'Comparatif' },
    { type: 'timeline_cycle', titre: 'Cycle', config: { cycle: true } },
    { type: 'formula_triangle', titre: 'Triangle', config: { top: 'U', left: 'R', right: 'I' } }
  ];
  for (const sp of specs) {
    const svg = renderScientificDiagramSvg(sp);
    assert.ok(svg.includes('<svg') && svg.includes('var(--'), `${sp.type} doit utiliser des variables CSS theme-aware`);
    assert.ok(!/#6366f1|#8b5cf6|#7c3aed/i.test(svg));
  }

  const spoken = cleanTextForNaturalSpeech('On calcule $\\frac{F}{m} = 4,9\\,m/s²$ avec $\\Delta t$ et $q = 1,6 \\times 10^{-19}$.');
  assert.ok(spoken.includes('F sur m'));
  assert.ok(spoken.includes('mètres par seconde carré'));
  assert.ok(spoken.includes('dix puissance moins 19'));
  assert.ok(spoken.includes('delta'));
});

test('Phase 7.4 : Table SQLite chunk_embeddings + Routes Phase 7 (Fiche priorités, Vecteurs, Audio) & UI fixes', { timeout: 90000 }, async () => {
  const testCid = 987654;
  saveCourseChunkEmbeddings(testCid, [{ chunk_idx: 0, page: 1, content_hash: 'h1', vector: [0.1, 0.2, 0.3] }]);
  const rows = getCourseChunkEmbeddings(testCid);
  assert.equal(rows.length, 1);
  assert.ok(getSqliteStats().embedded_chunks >= 1);
  deleteCourseChunkEmbeddings(testCid);

  const demoCours = store.data.cours.find(c => c.utilisateur_id === 1 && c.statut === 'pret') || store.data.cours[0];
  const morceaux = store.data.morceaux.filter(m => m.cours_id === demoCours.id);
  const hybridHits = await selectRelevantChunksHybrid(demoCours, morceaux, 'deuxième loi de Newton PFD', 4);
  assert.ok(Array.isArray(hybridHits) && hybridHits.length >= 1);

  const rAudioBad = await fetch(`${BASE_URL}/api/cours/importer-audio`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ titre: 'Test vide', audio_base64: '' })
  });
  assert.equal(rAudioBad.status, 400);

  const rAudioMime = await fetch(`${BASE_URL}/api/cours/importer-audio`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ titre: 'Bad mime', audio_base64: 'AAA=', mime_type: 'application/exe' })
  });
  assert.equal(rAudioMime.status, 400);

  const rVec = await fetch(`${BASE_URL}/api/cours/${demoCours.id}/indexer-vecteurs`, { method: 'POST' });
  assert.equal(rVec.status, 200);
  const vData = await rVec.json();
  assert.equal(vData.ok, true);

  const rFiche = await fetch(`${BASE_URL}/api/fiches-studio/generer-fiche`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cours_id: demoCours.id, mode: 'fiche_revision', longueur: 'detaille', langue: 'fr' })
  });
  assert.equal(rFiche.status, 201);
  const fData = await rFiche.json();
  assert.ok(fData.fiche?.analogie_intuition);
  assert.ok(Array.isArray(fData.fiche?.priorites_examen) && fData.fiche.priorites_examen.length >= 1);
  assert.ok(Array.isArray(fData.fiche?.tableau_comparatif) && fData.fiche.tableau_comparatif.length >= 1);

  const appJs = fs.readFileSync(path.join(ROOT, 'frontend/app.js'), 'utf8');
  const voiceJs = fs.readFileSync(path.join(ROOT, 'frontend/voice-engine.js'), 'utf8');
  const exStudio = fs.readFileSync(path.join(ROOT, 'frontend/exercises-studio.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'frontend/styles.css'), 'utf8');

  assert.ok(appJs.includes('onlyIfOutOfView: !force') || fs.readFileSync(path.join(ROOT, 'frontend/pdf-viewer.js'), 'utf8').includes('onlyIfOutOfView'));
  assert.ok(!appJs.includes('extrait: cit?.extrait || activeNotion?.titre || \'\',\n      force: true'));
  assert.ok(voiceJs.includes('pendingPromise') && voiceJs.includes('lastEngineMode'));
  assert.ok(exStudio.includes('math-symbol-bar') && exStudio.includes('renderMathInElementSafe?.(stageEl)'));
  assert.ok(css.includes('overflow-x: auto') && css.includes('.fsrs-session-telemetry'));
});

test('Phase 7.5 : Dual-canal [TABLEAU_ECRAN], cinématique SVG, anti-SAPI robotique, onboarding & installateur Windows', async () => {
  // 1. Le TTS oral ne lit pas le bloc technique [TABLEAU_ECRAN] mais conserve le résumé oral humain
  const dualSpeech = cleanTextForNaturalSpeech(
    'Un projectile décrit une parabole sous l’effet du poids.\n[TABLEAU_ECRAN]\n$$x(t) = v_0 \\cos(\\alpha) t$$\n```wise-diagram\n{"type":"motion_trajectory","config":{"angle_deg":40}}\n```'
  );
  assert.match(dualSpeech, /parabole/i);
  assert.ok(!dualSpeech.includes('TABLEAU_ECRAN') && !dualSpeech.includes('wise-diagram'));

  // 2. Schémas cinématique et canevas universel multi-disciplines
  const trajSvg = renderScientificDiagramSvg({
    type: 'motion_trajectory',
    titre: 'Tir oblique',
    config: { trajectory: 'parabola', angle_deg: 42, body_label: 'S', x_eq: 'x(t) = v₀ cos α·t' }
  });
  assert.ok(trajSvg.includes('<svg') && trajSvg.includes('Équations horaires') && trajSvg.includes('α=42°'));

  const sceneSvg = renderScientificDiagramSvg({
    type: 'scene_canvas',
    titre: 'Flux biologique',
    config: {
      shapes: [
        { kind: 'ellipse', cx: 200, cy: 145, rx: 85, ry: 50, label: 'Cellule' },
        { kind: 'arrow', x1: 290, y1: 145, x2: 410, y2: 145, label: 'O₂' }
      ]
    }
  });
  assert.ok(sceneSvg.includes('<svg') && sceneSvg.includes('Cellule') && sceneSvg.includes('O₂'));

  // 3. Garde anti-voix mécanique Windows SAPI dans voice-engine.js
  const voiceJs = fs.readFileSync(path.join(ROOT, 'frontend/voice-engine.js'), 'utf8');
  assert.ok(voiceJs.includes('text_only_no_robotic_sapi'));
  assert.ok(voiceJs.includes('TABLEAU_ECRAN'));

  // 4. Persistance onboarding & manifeste / icône / installateur Windows
  const profBefore = await (await fetch(`${BASE_URL}/api/accueil`)).json();
  const prevPrenom = profBefore.utilisateur?.prenom || 'Charles';
  const rProf = await fetch(`${BASE_URL}/api/utilisateur/profil`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prenom: prevPrenom,
      pays: 'Cameroun',
      systeme_educatif: 'MINESEC / OBC APC',
      niveau: 'Terminale',
      objectif: 'Reussir un examen officiel',
      langue: 'fr',
      onboarded: true
    })
  });
  assert.equal(rProf.status, 200);
  const dProf = await rProf.json();
  assert.equal(dProf.ok, true);
  assert.equal(dProf.utilisateur?.onboarded, true);

  const rManifest = await fetch(`${BASE_URL}/manifest.webmanifest`);
  assert.equal(rManifest.status, 200);
  const manifest = await rManifest.json();
  assert.equal(manifest.short_name, 'WISE');

  assert.ok(fs.existsSync(path.join(ROOT, 'Installer-WISE.bat')));
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts/Installer-WISE.ps1')));
  assert.ok(fs.existsSync(path.join(ROOT, 'WISE-Desktop.vbs')));
  assert.ok(fs.existsSync(path.join(ROOT, 'frontend/onboarding.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'frontend/wise-icon.svg')));

  // 5. Correction exacte du numéro de page PDF réel dans verifyCitationsInCourse
  const mockCours = {
    pages: [
      { page: 2, text: 'Chapitre 1 : Force électrostatique et champ électrique dans le vide.' },
      { page: 12, text: 'Table des matières ............ 12\nAvant-propos ............ 3' },
      { page: 18, text: 'Page 12\nLa force de Lorentz vaut F = q(E + v x B) sur toute charge en mouvement.' }
    ]
  };
  const mockNotions = [
    { id: 1, titre: 'Électrostatique', page_debut: 2, page_fin: 5 },
    { id: 2, titre: 'Force magnétique', page_debut: 16, page_fin: 22 }
  ];
  // Même si l'IA a cité le numéro imprimé "12", verifyCitationsInCourse doit pointer vers la vraie page physique PDF 18
  const verifiedCit = verifyCitationsInCourse(
    [{ page: 12, extrait: 'La force de Lorentz vaut F = q(E + v x B)' }],
    mockCours,
    mockNotions,
    { preferredPages: [2] }
  );
  assert.equal(verifiedCit.length, 1);
  assert.equal(verifiedCit[0].page, 18);
  assert.equal(verifiedCit[0].notion_id, 2);
});

test('Phase 7.6 : Compagnon Chouette WISE (8 états), icône ICO bureau, onboarding plein écran dynamique & reset cours isolé', async () => {
  // 1. 8 états chouette & zéro violet banni ni backdrop-filter
  const expectedStates = ['idle', 'reading', 'thinking', 'speaking', 'guiding', 'listening', 'bravo', 'hint'];
  for (const st of expectedStates) {
    assert.ok(MASCOT_STATES[st], `État manquant : ${st}`);
    const svg = renderWiseOwlSvg(st, 34);
    assert.ok(svg.includes('<svg') && svg.includes(`wise-owl-${st}`), `SVG invalide pour ${st}`);
  }

  const bannedRe = /#(?:6366f1|8b5cf6|7c3aed|a855f7|9333ea)\b/i;
  const mascotSrc = fs.readFileSync(path.join(ROOT, 'frontend/wise-mascot.js'), 'utf8');
  const owlIconSvg = fs.readFileSync(path.join(ROOT, 'frontend/wise-icon.svg'), 'utf8');
  const stylesCss = fs.readFileSync(path.join(ROOT, 'frontend/styles.css'), 'utf8');
  const onboardSrc = fs.readFileSync(path.join(ROOT, 'frontend/onboarding.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'frontend/app.js'), 'utf8');
  const workSrc = fs.readFileSync(path.join(ROOT, 'frontend/workspace-studios.js'), 'utf8');

  assert.ok(!bannedRe.test(mascotSrc) && !bannedRe.test(owlIconSvg) && !bannedRe.test(stylesCss));
  const blurRules = stylesCss.match(/^\s*backdrop-filter\s*:\s*blur\(16px\)/gm) || [];
  assert.ok(blurRules.length <= 10);
  const cardRule = stylesCss.match(/\.card\s*\{[^}]*\}/);
  assert.ok(cardRule && !cardRule[0].includes('backdrop-filter'));

  // 2. Icône PNG 256px & en-tête Windows ICO valide (00 00 01 00)
  const pngPath = path.join(ROOT, 'frontend/wise-icon-256.png');
  const icoPath = path.join(ROOT, 'frontend/wise-icon.ico');
  assert.ok(fs.existsSync(pngPath) && fs.statSync(pngPath).size > 5000);
  assert.ok(fs.existsSync(icoPath) && fs.statSync(icoPath).size > 5000);
  const icoHdr = fs.readFileSync(icoPath).subarray(0, 4);
  assert.deepEqual([...icoHdr], [0, 0, 1, 0]);

  // 3. Onboarding plein écran opaque & impact dynamique sur app.js
  assert.ok(stylesCss.includes('.onboarding-fullscreen') && onboardSrc.includes('protoId') && onboardSrc.includes('landingView'));
  assert.ok(appSrc.includes('loadUserOnboardingPrefs') && (appSrc + workSrc).includes('btn-reset-all-courses'));

  // 4. Route POST /api/espace/reinitialiser-cours isolée sur compte jetable (sans toucher aux cours de l'utilisateur #1)
  const bibUser1Before = await (await fetch(`${BASE_URL}/api/bibliotheque`)).json();
  const countUser1Before = (bibUser1Before.cours || []).length;

  const uniquePhone = `699${String(Date.now()).slice(-6)}`;
  const rReg = await fetch(`${BASE_URL}/api/auth/inscription`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prenom: 'TestReset', telephone: uniquePhone, annee_naissance: 2000, code_secret: '1234' })
  });
  assert.equal(rReg.status, 201);
  const regData = await rReg.json();
  const token = regData.token;
  assert.ok(token);

  const rCreate = await fetch(`${BASE_URL}/api/cours`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      titre: 'Cours jetable reset',
      type_fichier: 'txt',
      pages_extraites: [{ page: 1, text: 'Chapitre 1 : Cinématique du point matériel et équation horaire x(t) = v0*t.' }]
    })
  });
  assert.ok(rCreate.status === 201 || rCreate.status === 202);
  const crData = await rCreate.json();
  assert.ok(crData.cours_id);

  const rReset = await fetch(`${BASE_URL}/api/espace/reinitialiser-cours`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(rReset.status, 200);
  const dReset = await rReset.json();
  assert.equal(dReset.ok, true);
  assert.equal(dReset.cours_supprimes, 1);

  const bibUser1After = await (await fetch(`${BASE_URL}/api/bibliotheque`)).json();
  assert.equal((bibUser1After.cours || []).length, countUser1Before);
});
