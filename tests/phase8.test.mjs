import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  areAlgebraicallyEquivalent,
  safeEvalParametricExpr
} from '../backend/modules/cas-engine.mjs';
import { evaluateSingleAssessmentItem } from '../backend/modules/exercises-engine.mjs';
import { queryUserCoursesRelational, getSqliteStats } from '../backend/db.mjs';
import { getStorageEngineInfo, listCoursesForUser } from '../backend/storage-adapter.mjs';
import { renderScientificDiagramSvg } from '../frontend/diagram-engine.js';
import { renderWiseOwlSvg, MASCOT_STATES } from '../frontend/wise-mascot.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = 'http://localhost:3000';

test('Phase 8.1 : Moteur CAS symbolique pur JS (identités, fractions LaTeX, équations & QRC)', () => {
  assert.equal(areAlgebraicallyEquivalent('2(x + 1)', '2x + 2').matched, true);
  assert.equal(areAlgebraicallyEquivalent('(a + b)^2', 'a^2 + 2*a*b + b^2').matched, true);
  assert.equal(areAlgebraicallyEquivalent('\\frac{1}{2} m v^2', '0.5*m*v^2').matched, true);
  assert.equal(areAlgebraicallyEquivalent('sin(x)^2 + cos(x)^2', '1').matched, true);
  assert.equal(areAlgebraicallyEquivalent('F = m*a', 'a = F/m').matched, true);

  const signWrong = areAlgebraicallyEquivalent('-m*g*h', 'm*g*h');
  assert.equal(signWrong.matched, false);
  assert.equal(signWrong.signError, true);

  assert.equal(areAlgebraicallyEquivalent('2x + 1', '3x + 1').matched, false);

  const evalEq = evaluateSingleAssessmentItem(
    { type: 'qrc', enonce: 'Développer 2(x+1)', bonne_reponse: '2x + 2' },
    '2(x+1)'
  );
  assert.equal(evalEq.correct, true);
  assert.equal(evalEq.score_01, 1);

  const evalNeg = evaluateSingleAssessmentItem(
    { type: 'qrc', enonce: 'Expression de l’énergie', bonne_reponse: 'm*g*h' },
    '-m*g*h'
  );
  assert.equal(evalNeg.correct, false);
  assert.ok(/signe/i.test(evalNeg.feedback));

  const yAtOne = safeEvalParametricExpr('-4.9*t^2 + 10*t', 1);
  assert.ok(Math.abs(yAtOne - 5.1) < 1e-6);
});

test('Phase 8.2 : Tables SQLite relationnelles normalisées + Adaptateur stockage + /api/sante', async () => {
  const stats = getSqliteStats();
  assert.equal(stats.storage_engine, 'sqlite_relational_fts5_wal');
  assert.ok(stats.rel_users >= 1);
  assert.ok(stats.rel_cours >= 1);
  assert.ok(stats.rel_notions >= 1);

  const info = getStorageEngineInfo();
  assert.equal(info.engine, 'sqlite_relational_fts5_wal');
  assert.ok(fs.existsSync(info.schema_sql));

  const relCourses = queryUserCoursesRelational(1);
  const adapterCourses = listCoursesForUser(1);
  assert.ok(Array.isArray(relCourses) && relCourses.length >= 1);
  assert.equal(relCourses.length, adapterCourses.length);
  assert.ok('dossier_nom' in relCourses[0] && 'titre' in relCourses[0]);

  const santeRes = await fetch(`${BASE_URL}/api/sante`);
  assert.equal(santeRes.status, 200);
  const sante = await santeRes.json();
  assert.equal(sante.storage_engine, 'sqlite_relational_fts5_wal');
  assert.equal(typeof sante.live_ws_ready, 'boolean');
});

test('Phase 8.3 : Pont WebSocket Gemini 3.8 Live (/api/live/status + handshake /ws/live-tutor)', { timeout: 25000 }, async () => {
  const stRes = await fetch(`${BASE_URL}/api/live/status`);
  assert.equal(stRes.status, 200);
  const stData = await stRes.json();
  assert.equal(typeof stData.live_ws_ready, 'boolean');
  assert.equal(stData.model, 'gemini-3.8-live');
  assert.equal(stData.ws_path, '/ws/live-tutor');
  assert.ok(Array.isArray(stData.tools) && stData.tools.includes('draw_whiteboard_diagram'));
  assert.ok(stData.tools.includes('animate_parametric_motion'));

  const wsOutcome = await new Promise(resolve => {
    const ws = new WebSocket('ws://localhost:3000/ws/live-tutor');
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      resolve({ ok: false, reason: 'timeout' });
    }, 12000);

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'init', voice: 'Sulafat', langue: 'fr', page_visible: 1 }));
    };
    ws.onmessage = ev => {
      try {
        const msg = JSON.parse(String(ev.data || '{}'));
        if (msg.type === 'setup_complete' || msg.type === 'error') {
          clearTimeout(timer);
          try { ws.close(); } catch {}
          resolve({ ok: true, msg });
        }
      } catch {
        // Ignore non-json frames
      }
    };
    ws.onerror = err => {
      clearTimeout(timer);
      resolve({ ok: false, reason: err?.message || 'ws_error' });
    };
  });

  assert.equal(wsOutcome.ok, true, `Handshake WebSocket /ws/live-tutor doit répondre proprement (${wsOutcome.reason || ''})`);
  assert.ok(['setup_complete', 'error'].includes(wsOutcome.msg.type));
});

test('Phase 8.4 : Schémas 2026, Compagnon articulé 8 états, Crop PDF authentique, Aperçu vocal & Modularisation', () => {
  // 1. Modularisation stricte frontend
  const appPath = path.join(ROOT, 'frontend/app.js');
  const appLines = fs.readFileSync(appPath, 'utf8').split(/\r?\n/).length;
  assert.ok(appLines < 2000, `frontend/app.js doit rester sous 2000 lignes (actuel : ${appLines})`);
  const appJs = fs.readFileSync(appPath, 'utf8');
  assert.ok(appJs.includes('./composition-studio.js'));
  assert.ok(appJs.includes('./workspace-studios.js'));
  assert.ok(appJs.includes('./live-whiteboard.js'));
  assert.ok(appJs.includes('capturePageFigureDataUrl'));
  assert.ok(appJs.includes('btn-open-live-board'));

  // 2. Qualité vectorielle 2026 des schémas (ombres douces, grille fine, zéro violet interdit)
  for (const spec of [
    { type: 'vectors_forces', titre: 'Forces 2026' },
    { type: 'graph_curve', titre: 'Courbe 2026', config: { fn: 'damped_sine', annotation: 'Régime amorti' } },
    { type: 'motion_trajectory', titre: 'Projectile 2026', config: { trajectory: 'parabola', angle_deg: 45 } },
    { type: 'concept_map', titre: 'Carte 2026' },
    { type: 'scene_canvas', titre: 'Scène 2026', config: { shapes: [{ kind: 'rect', x: 100, y: 80, w: 140, h: 60, label: 'Bloc A' }] } }
  ]) {
    const svg = renderScientificDiagramSvg(spec);
    assert.ok(svg.includes('<feDropShadow'), `${spec.type} doit utiliser <feDropShadow>`);
    assert.ok(!/#6366f1|#8b5cf6|#7c3aed|#a855f7|#9333ea/i.test(svg));
  }

  // Vérification solveur anti-collision 2D sur labels superposés
  const overlapSvg = renderScientificDiagramSvg({
    type: 'scene_canvas',
    config: {
      shapes: [
        { kind: 'arrow', x1: 250, y1: 140, x2: 350, y2: 140, label: 'Poids P' },
        { kind: 'arrow', x1: 250, y1: 140, x2: 350, y2: 140, label: 'Réaction R' }
      ]
    }
  });
  const pillYs = [...overlapSvg.matchAll(/<rect x="[^"]+" y="([^"]+)" width="[^"]+" height="19\.5"/g)].map(m => Number(m[1]));
  assert.equal(pillYs.length, 2);
  assert.ok(Math.abs(pillYs[0] - pillYs[1]) >= 20, 'Deux labels pilules superposés doivent être écartés automatiquement');

  // 3. Compagnon Chouette multi-articulé sur 8 états
  const states = Object.keys(MASCOT_STATES);
  assert.equal(states.length, 8);
  for (const st of states) {
    const owlSvg = renderWiseOwlSvg(st, 36);
    assert.ok(owlSvg.includes('owl-body-rig') && owlSvg.includes('owl-wing-left') && owlSvg.includes('owl-wing-right'));
    assert.ok(!/#6366f1|#8b5cf6|#7c3aed/i.test(owlSvg));
  }
  assert.ok(renderWiseOwlSvg('idle', 34).includes('owl-eyelid-left'));

  // 4. CSS : animations organiques + Quiet Sci-Fi minimaliste Dark-First + glassmorphism scopé
  const css = fs.readFileSync(path.join(ROOT, 'frontend/styles.css'), 'utf8');
  const blurRules = css.match(/^\s*backdrop-filter\s*:\s*blur\(16px\)/gm) || [];
  assert.ok(blurRules.length >= 1 && blurRules.length <= 10);
  assert.ok(css.includes('wiseOwlGlideFlight') && css.includes('wiseOwlBlink') && css.includes('.pdf-extracted-fig'));
  assert.ok(css.includes('#090B10') && css.includes('#11151E') && css.includes('#3B82F6') && css.includes('#10B981'));
  assert.ok(css.includes('--font-mono') && css.includes('.ai-status-shimmer') && css.includes('.nav-slide-indicator'));

  const iconsJs = fs.readFileSync(path.join(ROOT, 'frontend/icons.js'), 'utf8');
  const polishJs = fs.readFileSync(path.join(ROOT, 'frontend/ui-polish.js'), 'utf8');
  const exStudio = fs.readFileSync(path.join(ROOT, 'frontend/exercises-studio.js'), 'utf8');
  const shStudio = fs.readFileSync(path.join(ROOT, 'frontend/sheets-studio.js'), 'utf8');
  const coStudio = fs.readFileSync(path.join(ROOT, 'frontend/composition-studio.js'), 'utf8');
  assert.ok(iconsJs.includes('stroke-width="1.5"'));
  assert.ok(polishJs.includes('initUiPolish') && polishJs.includes('syncSlidingNavIndicator') && polishJs.includes('playBootLogoSequence'));
  assert.ok(polishJs.includes('triggerWiseReaction') && polishJs.includes('wise-boot-orb-a') && polishJs.includes('wise-boot-blue-wash') && polishJs.includes('wise-boot-skip') && polishJs.includes('3000') && polishJs.includes('4200'));
  assert.ok(css.includes('wiseBootArcDraw') && css.includes('.wise-boot-blue-wash') && css.includes('3800ms') && css.includes('.wise-boot-skip') && css.includes('.wise-reaction-banner') && css.includes('.wise-confetti-piece') && css.includes('.wise-shake'));
  assert.ok(exStudio.includes('triggerWiseReaction') && shStudio.includes('triggerWiseReaction') && coStudio.includes('triggerWiseReaction'));
  assert.ok(appJs.includes('initUiPolish'));

  // 5. Extraction directe figure PDF + Aperçu vocal partout
  const pdfJs = fs.readFileSync(path.join(ROOT, 'frontend/pdf-viewer.js'), 'utf8');
  assert.ok(pdfJs.includes('capturePageFigureDataUrl') && pdfJs.includes('export async function extractFilePages'));

  const onboardingJs = fs.readFileSync(path.join(ROOT, 'frontend/onboarding.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'frontend/index.html'), 'utf8');
  const workJs = fs.readFileSync(path.join(ROOT, 'frontend/workspace-studios.js'), 'utf8');
  assert.ok(onboardingJs.includes('data-preview-voice'));
  assert.ok(html.includes('btn-preview-dock-voice'));
  assert.ok(workJs.includes('prof-voice-sel') && workJs.includes('btn-preview-profile-voice'));
});

test('Phase 8.5 : Exercices 3 niveaux + Sujet libre, Composition Pause/Arrêt/Durée/Pays, RBAC Contrôleur & Schémas Web', async () => {
  const { resolveCountryExamContext } = await import('../backend/epreuves-officielles.mjs');
  const cmCtx = resolveCountryExamContext('Cameroun');
  const frCtx = resolveCountryExamContext('France');
  const customCtx = resolveCountryExamContext('Madagascar');
  assert.ok(cmCtx.ministere_principal.includes('MINESEC') && cmCtx.ministere_principal.includes('OBC'));
  assert.ok(frCtx.ministere_principal.includes('Éduscol') || frCtx.examens_nationaux.includes('Baccalauréat'));
  assert.ok(customCtx.ministere_principal.includes('Madagascar'));

  // 1. UI Fixes : aucun API key / cache sémantique exposé dans Profil cognitif public
  const workJs = fs.readFileSync(path.join(ROOT, 'frontend/workspace-studios.js'), 'utf8');
  assert.ok(!workJs.includes('form-key-update'));
  assert.ok(!workJs.includes('inp-new-key'));
  assert.ok(!workJs.includes('Cache sémantique'));
  assert.ok(workJs.includes('prof-pays-input'));

  // 2. Exercices & Quiz : champ sujet libre, 3 niveaux, KaTeX & sélecteurs compacts sans class="field"
  const exStudio = fs.readFileSync(path.join(ROOT, 'frontend/exercises-studio.js'), 'utf8');
  assert.ok(exStudio.includes('exo-topic-input') && exStudio.includes('data-qz-level="1"') && exStudio.includes('data-qz-level="2"'));
  assert.ok(exStudio.includes('formatPedagogicalMathHtml') && exStudio.includes('compact-select'));
  assert.ok(!exStudio.includes('id="exo-notion-sel" class="field"'));
  assert.ok(!exStudio.includes('id="qz-scope" class="field"'));

  // 3. Composition : pause, arrêt inline, minuteur libre, pays, fallback officiel + compression photo
  const coStudio = fs.readFileSync(path.join(ROOT, 'frontend/composition-studio.js'), 'utf8');
  assert.ok(coStudio.includes('btn-pause-comp') && coStudio.includes('btn-stop-comp') && coStudio.includes('btn-confirm-stop-comp'));
  assert.ok(coStudio.includes('inp-comp-duree-min') && coStudio.includes('inp-comp-pays') && coStudio.includes('compressImageFileToJpeg'));

  // 4. Backend RBAC : un client standard ne peut PAS accéder aux routes Contrôleur / Config Clé / Journal IA
  const santeRes = await fetch(`${BASE_URL}/api/sante`);
  assert.equal(santeRes.status, 200);
  const santeJson = await santeRes.json();
  assert.equal('type_cle' in santeJson, false);

  const clientJournalRes = await fetch(`${BASE_URL}/api/journal-ia`);
  assert.equal(clientJournalRes.status, 403);
  const clientAdminRes = await fetch(`${BASE_URL}/api/admin/controller`);
  assert.equal(clientAdminRes.status, 403);

  // 5. Endpoint quiz avec sujet_libre + niveau_quiz + pays, et cycle Composition personnalisée + /arreter
  const bibRes = await fetch(`${BASE_URL}/api/bibliotheque`);
  const bib = await bibRes.json();
  const readyCourse = (bib.cours || []).find(c => c.statut === 'pret');
  if (readyCourse) {
    const qzRes = await fetch(`${BASE_URL}/api/quiz/generer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cours_id: readyCourse.id,
        sujet_libre: 'gravitation champ force',
        niveau_quiz: 1,
        pays: 'Cameroun',
        format: 'qcm',
        nb_questions: 3
      })
    });
    assert.equal(qzRes.status, 201);
    const qzPayload = await qzRes.json();
    assert.equal(qzPayload.quiz.questions.length, 3);
    assert.equal(qzPayload.quiz.pays, 'Cameroun');
  }

  const epCreate = await fetch(`${BASE_URL}/api/epreuves`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      titre: 'Épreuve Test Phase 8.5',
      matiere: 'Physique',
      enonce: 'Exercice 1 (4 pts) : Calculer la force gravitationnelle entre deux masses m1=2 kg et m2=3 kg séparées de d=1 m.'
    })
  });
  assert.equal(epCreate.status, 201);
  const epJson = await epCreate.json();

  const compStart = await fetch(`${BASE_URL}/api/compositions/demarrer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ epreuve_id: epJson.epreuve.id, duree_minutes: 45 })
  });
  assert.ok([200, 201].includes(compStart.status));
  const compJson = await compStart.json();
  const compId = compJson.composition.id;
  if (!compJson.reprise) {
    assert.equal(compJson.composition.duree_minutes, 45);
  }

  const compStop = await fetch(`${BASE_URL}/api/compositions/${compId}/arreter`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ copie_texte: 'Arrêt test' })
  });
  assert.equal(compStop.status, 200);
  const stopJson = await compStop.json();
  assert.equal(stopJson.composition.statut, 'annulee');
});

test('Phase 8.6 : Design System 2026 (Command Palette, Studios, Bento KPI, Fiches/Notes/FSRS approfondis & Invariants)', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'DESIGN.md')));
  assert.ok(fs.existsSync(path.join(ROOT, 'frontend/command-palette.js')));

  const cmdJs = fs.readFileSync(path.join(ROOT, 'frontend/command-palette.js'), 'utf8');
  assert.ok(cmdJs.includes('export function initCommandPalette') && cmdJs.includes('export function openCommandPalette') && cmdJs.includes('export function closeCommandPalette'));

  const html = fs.readFileSync(path.join(ROOT, 'frontend/index.html'), 'utf8');
  assert.ok(html.includes('id="wise-cmd-palette"') && html.includes('id="btn-open-cmdk"') && html.includes('id="btn-mobile-upload"') && html.includes('id="btn-mobile-theme"'));
  assert.equal(html.includes('Charles'), false);

  const css = fs.readFileSync(path.join(ROOT, 'frontend/styles.css'), 'utf8');
  assert.ok(css.includes('.studio-header') && css.includes('.perplexity-prompt-bar') && css.includes('.studio-mode-tabs') && css.includes('.bento-kpi-strip'));
  assert.equal((css.match(/^\s*backdrop-filter\s*:\s*blur\(16px\)/gm) || []).length <= 10, true);
  for (const hex of ['#6366f1', '#8b5cf6', '#7c3aed', '#a855f7', '#9333ea', '#d946ef', '#ec4899']) {
    assert.equal(css.toLowerCase().includes(hex), false);
  }

  const exStudio = fs.readFileSync(path.join(ROOT, 'frontend/exercises-studio.js'), 'utf8');
  assert.ok(exStudio.includes('id="btn-fetch-official-exo"') && exStudio.includes('perplexity-prompt-bar'));

  const coStudio = fs.readFileSync(path.join(ROOT, 'frontend/composition-studio.js'), 'utf8');
  assert.ok(coStudio.includes('studio-mode-tabs') && coStudio.includes('data-comp-tab="composer"') && coStudio.includes('data-comp-tab="annales"') && coStudio.includes('data-comp-tab="generer"'));

  const shStudio = fs.readFileSync(path.join(ROOT, 'frontend/sheets-studio.js'), 'utf8');
  assert.ok(shStudio.includes('id="btn-deepen-note-ia"') && shStudio.includes('renderStudyDeepBlocksHtml') && shStudio.includes('id="fc-reload-deck"'));
  assert.equal(shStudio.includes('id="fiches-notion-sel" class="field"'), false);
  assert.equal(shStudio.includes('id="vs-select-notion" class="field"'), false);

  const appJs = fs.readFileSync(path.join(ROOT, 'frontend/app.js'), 'utf8');
  const homeHubJs = fs.readFileSync(path.join(ROOT, 'frontend/home-hub.js'), 'utf8');
  const appLineCount = appJs.split(/\r?\n/).length;
  assert.ok(appLineCount < 2000, `app.js line count (${appLineCount}) must stay < 2000`);
  assert.ok((appJs + homeHubJs).includes('bento-kpi-strip') && !appJs.includes('Charles'));

  const sheetsEngine = fs.readFileSync(path.join(ROOT, 'backend/modules/sheets-engine.mjs'), 'utf8');
  assert.ok(sheetsEngine.includes('PROFONDEUR ANALYTIQUE OBLIGATOIRE'));
});

test('Phase 8.7 : WISE Design System 2026–2028 (Dark-First, Glassmorphism Scopé, Apparence Live, Auth Morphing & Accueil IA)', () => {
  const designMd = fs.readFileSync(path.join(ROOT, 'DESIGN.md'), 'utf8');
  for (const token of ['#090B10', '#11151E', '#181E2B', '#3B82F6', 'backdrop-filter: blur(16px)', 'Crisp', 'Soft', 'Rounded']) {
    assert.ok(designMd.includes(token), `DESIGN.md doit contenir ${token}`);
  }

  const css = fs.readFileSync(path.join(ROOT, 'frontend/styles.css'), 'utf8');
  for (const rule of [
    '--bg-base: #090B10',
    '--bg-surface: #11151E',
    '--bg-elevated: #181E2B',
    '--glass-bg: rgba(17, 21, 30, 0.65)',
    '--accent: #3B82F6',
    '--bg-base: #F8FAFC',
    '[data-radius="crisp"]',
    '[data-radius="soft"]',
    '[data-radius="rounded"]',
    '[data-font-scale="lg"]',
    '.view-stage-enter',
    '.btn-morph-loading',
    '.field-invalid-shake',
    '.wise-boot-owl-trace'
  ]) {
    assert.ok(css.includes(rule), `styles.css doit inclure ${rule}`);
  }
  const blurRules = css.match(/^\s*backdrop-filter\s*:\s*blur\(16px\)/gm) || [];
  assert.ok(blurRules.length >= 4 && blurRules.length <= 10, 'Glassmorphism blur(16px) scopé uniquement sur surfaces flottantes');
  const cardRule = css.match(/\.card\s*\{[^}]*\}/);
  assert.ok(cardRule && !cardRule[0].includes('backdrop-filter'), 'Zéro backdrop-filter sur .card');
  assert.equal(/#(6366f1|8b5cf6|7c3aed|a855f7|9333ea|d946ef|ec4899)/i.test(css), false, 'Zéro hex violet/magenta');

  const appStudio = fs.readFileSync(path.join(ROOT, 'frontend/appearance-studio.js'), 'utf8');
  for (const sym of [
    'export function loadAppearancePrefs',
    'export function applyAppearancePrefs',
    'export function renderKnownProfileHtml',
    'export function renderAppearanceStudioSection',
    'Ce que WISE sait de toi',
    'id="appearance-live-preview"',
    'id="appearance-apply-bar"',
    'id="btn-appearance-cancel"',
    'id="btn-appearance-apply"'
  ]) {
    assert.ok(appStudio.includes(sym), `appearance-studio.js doit contenir ${sym}`);
  }

  const authJs = fs.readFileSync(path.join(ROOT, 'frontend/auth-modal.js'), 'utf8');
  for (const sym of [
    'export function openAuthModal',
    'export function closeAuthModal',
    '/api/auth/connexion',
    '/api/auth/inscription',
    'field-invalid-shake',
    'btn-morph-loading'
  ]) {
    assert.ok(authJs.includes(sym), `auth-modal.js doit contenir ${sym}`);
  }

  const homeJs = fs.readFileSync(path.join(ROOT, 'frontend/home-hub.js'), 'utf8');
  for (const sym of [
    'export function renderHomeHubModule',
    'home-ai-hero',
    'home-shortcut-grid',
    'shortcut-card',
    'bento-kpi-strip',
    'id="home-ai-floating-bar"'
  ]) {
    assert.ok(homeJs.includes(sym), `home-hub.js doit contenir ${sym}`);
  }

  const polishJs = fs.readFileSync(path.join(ROOT, 'frontend/ui-polish.js'), 'utf8');
  assert.ok(polishJs.includes('wise-boot-owl-trace'));

  const html = fs.readFileSync(path.join(ROOT, 'frontend/index.html'), 'utf8');
  assert.ok(html.includes('id="auth-modal"') && html.includes('id="btn-open-auth"') && html.includes('data-theme="dark"'));
  assert.ok(
    html.includes('sidebar-floating-dock') &&
    html.includes('id="btn-toggle-nav-dock"') &&
    html.includes('id="btn-mobile-nav-more"') &&
    html.includes('fluent-search-pill')
  );

  const springJs = fs.readFileSync(path.join(ROOT, 'frontend/spring-physics.js'), 'utf8');
  assert.ok(springJs.includes('export function initSpringPhysics') && springJs.includes('export function toggleFloatingNavDock'));

  for (const springRule of [
    '--ease-spring',
    '.sidebar-floating-dock',
    '.sidebar-floating-dock.is-expanded',
    '.nav-dock-scrim',
    'wiseDockItemSpring',
    'wiseBubbleEnter',
    'wiseModalSpring'
  ]) {
    assert.ok(css.includes(springRule), `styles.css doit inclure ${springRule}`);
  }

  const frontendDir = path.join(ROOT, 'frontend');
  for (const fname of fs.readdirSync(frontendDir)) {
    if (!/\.(js|html|css)$/i.test(fname)) continue;
    const raw = fs.readFileSync(path.join(frontendDir, fname), 'utf8');
    assert.equal(raw.includes('Charles'), false, `Aucune mention de Charles autorisée dans frontend/${fname}`);
  }
});

test('Phase 8.8 : Compréhension A->Z, accès explicite page 30, cascade suppression, squircle & UI polish', async () => {
  const { extractRequestedPages, buildCourseSemanticMap, selectRelevantChunks } = await import('../backend/ia.mjs');
  assert.deepEqual(extractRequestedPages('va à la page 30 voir p. 12-14', 50), [12, 13, 14, 30]);

  const fakePages = Array.from({ length: 35 }, (_, idx) => {
    const p = idx + 1;
    return {
      page: p,
      text: p === 30
        ? 'Exercices d’application sur la génétique et la synthèse des protéines. Exercice 4 : déterminer la séquence d’ARN messager.'
        : `Chapitre ${Math.ceil(p / 5)} : contenu détaillé de biologie cellulaire page ${p}. La membrane plasmique régule les échanges.`
    };
  });
  const synthCours = {
    id: 99999,
    titre: 'Biologie Cellulaire Complète',
    nb_pages: 35,
    pages: fakePages,
    texte_nettoye: fakePages.map(p => `[Page ${p.page}]\n${p.text}`).join('\n\n')
  };

  const semMap = buildCourseSemanticMap(synthCours, []);
  assert.equal(semMap.carte_pages.length, 35);
  assert.ok(semMap.pages_exercices.includes(30), 'Page 30 exercices repérée dans carte sémantique');

  const topChunks = selectRelevantChunks(synthCours, [], 'va à la page 30 il y a les exercices', 6);
  assert.ok(topChunks.some(c => Number(c.page) === 30), 'Page 30 doit figurer en tête des morceaux sélectionnés');

  const css = fs.readFileSync(path.join(ROOT, 'frontend/styles.css'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'frontend/index.html'), 'utf8');
  const onboardingJs = fs.readFileSync(path.join(ROOT, 'frontend/onboarding.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'frontend/app.js'), 'utf8');

  assert.ok(css.includes('corner-shape: squircle'));
  assert.ok(css.includes('wiseApplyBarIn') && css.includes('wiseReactionOut'));
  assert.ok(html.includes('nav-label-short'));
  assert.ok(onboardingJs.includes('auth-btn-spinner'));
  assert.ok(appJs.split('\n').length < 2000, `app.js doit rester < 2000 lignes (actuel : ${appJs.split('\n').length})`);

  // Test HTTP bout en bout : upload 32 pages -> comprehension_globale -> question page 30 -> suppression propre
  const importRes = await fetch(`${BASE_URL}/api/cours`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      titre: `Test Sémantique Page 30 ${Date.now()}`,
      dossier_id: 'auto',
      pages_extraites: fakePages
    })
  });
  assert.equal(importRes.status, 202);
  const imp = await importRes.json();
  assert.ok(imp.cours_id);

  let pret = false;
  for (let i = 0; i < 30; i += 1) {
    await new Promise(r => setTimeout(r, 250));
    const stRes = await fetch(`${BASE_URL}/api/cours/${imp.cours_id}/etat`);
    const st = await stRes.json();
    if (st.statut === 'pret') {
      pret = true;
      break;
    }
  }
  assert.equal(pret, true, 'Le cours 35 pages doit passer au statut pret');

  const detailRes = await fetch(`${BASE_URL}/api/cours/${imp.cours_id}`);
  assert.equal(detailRes.status, 200);
  const detail = await detailRes.json();
  assert.ok(detail.cours.comprehension_globale?.resume_global?.length > 20, 'Compréhension globale A->Z générée');
  assert.ok(detail.cours.carte_pages?.length === 35, 'Carte des 35 pages générée');

  const msgRes = await fetch(`${BASE_URL}/api/conversations/${detail.conversation.id}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      texte: 'Va à la page 30, il y a les exercices sur la synthèse des protéines.',
      page_visible: 1,
      autoriser_web: false
    })
  });
  assert.equal(msgRes.status, 200);
  const msgJson = await msgRes.json();
  assert.ok(msgJson.message_tuteur?.texte_reponse?.length > 10);

  const delRes = await fetch(`${BASE_URL}/api/cours/${imp.cours_id}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
  const afterDel = await fetch(`${BASE_URL}/api/cours/${imp.cours_id}`);
  assert.equal(afterDel.status, 404, 'Suppression complète du cours vérifiée');
});

test('Phase 8.9 : Gemini 3.8 Live Voice — lecture intégrale A->Z, outils read_pdf_pages / point_pdf_page / search_course_document (Page 31 Exercice 13)', async () => {
  const {
    LIVE_TUTOR_TOOL_DECLARATIONS,
    buildCourseLiveContext,
    executeLiveDocumentTool
  } = await import('../backend/modules/live-ws-bridge.mjs');

  const toolMap = new Map(LIVE_TUTOR_TOOL_DECLARATIONS.map(t => [t.name, t]));
  assert.ok(toolMap.has('point_pdf_page') && toolMap.get('point_pdf_page').behavior === 'BLOCKING');
  assert.ok(toolMap.has('read_pdf_pages') && toolMap.get('read_pdf_pages').behavior === 'BLOCKING');
  assert.ok(toolMap.has('search_course_document') && toolMap.get('search_course_document').behavior === 'BLOCKING');
  assert.ok(toolMap.has('draw_whiteboard_diagram') && toolMap.get('draw_whiteboard_diagram').behavior === 'NON_BLOCKING');
  assert.ok(toolMap.has('animate_parametric_motion') && toolMap.get('animate_parametric_motion').behavior === 'NON_BLOCKING');
  assert.ok(toolMap.has('write_equation_step') && toolMap.get('write_equation_step').behavior === 'NON_BLOCKING');

  const syntheticPages = Array.from({ length: 35 }, (_, idx) => {
    const p = idx + 1;
    if (p === 31) {
      return {
        page: 31,
        text: 'Exercice 13 : Un solide de masse m = 2 kg glisse sans frottement sur un plan incliné d’angle alpha = 30 degrés. Calculer son accélération et sa vitesse après 4 m.'
      };
    }
    if (p === 32) {
      return {
        page: 32,
        text: 'Suite de la fiche d’exercices page 32 : Exercice 14 sur la conservation de l’énergie mécanique.'
      };
    }
    return {
      page: p,
      text: `Chapitre ${Math.ceil(p / 8)} (Page ${p}) : lois fondamentales de la mécanique et dynamique du point matériel.`
    };
  });

  const mockStore = {
    data: {
      cours: [{
        id: 777,
        titre: 'Physique Terminale C',
        matiere_detectee: 'Physique',
        statut: 'pret',
        nb_pages: 35,
        chemin_fichier: null,
        pages: syntheticPages,
        texte_nettoye: syntheticPages.map(p => `[Page ${p.page}]\n${p.text}`).join('\n\n')
      }],
      notions: [{
        id: 888,
        cours_id: 777,
        titre: 'Dynamique et Plan Incliné',
        page_debut: 25,
        page_fin: 35
      }],
      morceaux: []
    }
  };

  const liveCtx = buildCourseLiveContext(mockStore, 777, 1);
  assert.ok(liveCtx.includes('35 pages') && liveCtx.includes('Exercice 13'), 'Contexte initial Live doit couvrir tout le cours et les exercices p.31');

  const ptRes = executeLiveDocumentTool(mockStore, 777, 'point_pdf_page', { page: 31, excerpt: 'Exercice 13' }, 1);
  assert.equal(ptRes.response.ok, true);
  assert.equal(ptRes.response.page, 31);
  assert.ok(ptRes.response.content.includes('Exercice 13'), 'point_pdf_page doit renvoyer le texte exact de la page 31');
  assert.equal(ptRes.clientAction.type, 'point_pdf_page');
  assert.equal(ptRes.clientAction.captureImage, true);

  const readRes = executeLiveDocumentTool(mockStore, 777, 'read_pdf_pages', { start_page: 31, end_page: 32 }, 1);
  assert.equal(readRes.response.ok, true);
  assert.equal(readRes.response.start_page, 31);
  assert.equal(readRes.response.end_page, 32);
  assert.ok(readRes.response.content.includes('Exercice 13') && readRes.response.content.includes('Exercice 14'));

  const searchRes = executeLiveDocumentTool(mockStore, 777, 'search_course_document', { query: 'exercice 13' }, 1);
  assert.equal(searchRes.response.ok, true);
  assert.ok(searchRes.response.matches.some(m => m.page === 31 && m.snippet.includes('Exercice 13')), 'search_course_document doit localiser Exercice 13 sur page 31');

  const statusRes = await fetch(`${BASE_URL}/api/live/status`);
  assert.equal(statusRes.status, 200);
  const statusJson = await statusRes.json();
  assert.ok(statusJson.tools.includes('read_pdf_pages') && statusJson.tools.includes('search_course_document'));
});

test('Phase 8.10 — Portails multi-pays (cours/concours/APC), outils Live Web, panneau Liquid Glass flottant et route /api/cours/rechercher-en-ligne', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { resolveCountryExamContext } = await import('../backend/epreuves-officielles.mjs');
  const { LIVE_TUTOR_TOOL_DECLARATIONS } = await import('../backend/modules/live-ws-bridge.mjs');

  const cm = resolveCountryExamContext('Cameroun');
  assert.ok(cm.sites_annales_recommandes.includes('sujetexa.com'));
  assert.ok(cm.sites_annales_recommandes.includes('camerecole.org'));
  assert.ok(cm.sites_annales_recommandes.includes('epreuvesetcorriges.com'));
  assert.ok(cm.sites_annales_recommandes.includes('kamerpower.com'));
  assert.ok(cm.sites_annales_recommandes.includes('scribd.com'));
  assert.ok(cm.examens_nationaux.includes('Concours'));

  assert.ok(resolveCountryExamContext('Sénégal').sites_annales_recommandes.includes('samaschool.sn'));
  assert.ok(resolveCountryExamContext('Tunisie').sites_annales_recommandes.includes('devoir.tn'));
  assert.ok(resolveCountryExamContext('Maroc').sites_annales_recommandes.includes('alloschool.com'));
  assert.ok(resolveCountryExamContext('Nigeria').sites_annales_recommandes.includes('waeconline.org.ng'));
  assert.equal(resolveCountryExamContext('Congo-Brazzaville').pays, 'Congo-Brazzaville');
  assert.equal(resolveCountryExamContext('RDC').pays, 'RDC');

  const toolNames = LIVE_TUTOR_TOOL_DECLARATIONS.map(t => t.name);
  assert.ok(toolNames.includes('fetch_scientific_visual'));
  assert.ok(toolNames.includes('search_online_courses_and_exams'));
  for (const webToolName of ['fetch_scientific_visual', 'search_online_courses_and_exams']) {
    const decl = LIVE_TUTOR_TOOL_DECLARATIONS.find(t => t.name === webToolName);
    assert.equal(decl.behavior, 'BLOCKING', `${webToolName} doit être BLOCKING`);
  }

  const bridgeSrc = fs.readFileSync(path.resolve('backend/modules/live-ws-bridge.mjs'), 'utf8');
  assert.ok(bridgeSrc.includes('{ googleSearch: {} }'), 'live-ws-bridge doit activer googleSearch en Live');

  const wbJs = fs.readFileSync(path.resolve('frontend/live-whiteboard.js'), 'utf8');
  for (const id of [
    'live-wb-minimize-btn',
    'live-wb-expand-btn',
    'live-wb-zoom-in',
    'live-wb-zoom-out',
    'makeFloatingWindow',
    'live-wb-visual-search-form',
    'showWebVisuals',
    'showWebResources'
  ]) {
    assert.ok(wbJs.includes(id), `live-whiteboard.js doit contenir ${id}`);
  }

  const wsUiJs = fs.readFileSync(path.resolve('frontend/workspace-studios.js'), 'utf8');
  assert.ok(wsUiJs.includes('bib-web-resources-card') && wsUiJs.includes('/api/cours/rechercher-en-ligne'));

  const css = fs.readFileSync(path.resolve('frontend/styles.css'), 'utf8');
  const blurCount = (css.match(/(?<![-])backdrop-filter:\s*blur\(/g) || []).length;
  assert.ok(blurCount <= 10, `Plafond backdrop-filter: blur dépassé (${blurCount} > 10)`);
  assert.equal((css.match(/#(6366f1|8b5cf6|7c3aed|a855f7|9333ea)/gi) || []).length, 0, 'Zéro violet interdit');

  const statusRes = await fetch(`${BASE_URL}/api/live/status`);
  assert.equal(statusRes.status, 200);
  const statusJson = await statusRes.json();
  assert.ok(statusJson.tools.includes('fetch_scientific_visual'));
  assert.ok(statusJson.tools.includes('search_online_courses_and_exams'));

  const badRes = await fetch(`${BASE_URL}/api/cours/rechercher-en-ligne`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: '' })
  });
  assert.equal(badRes.status, 400);

  const okRes = await fetch(`${BASE_URL}/api/cours/rechercher-en-ligne`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'SVTEEHB Terminale D génétique APC',
      matiere: 'SVTEEHB',
      niveau: 'Terminale D',
      pays: 'Cameroun',
      resource_type: 'tout'
    })
  });
  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(okJson.portails_pays?.pays, 'Cameroun');
  assert.ok(Array.isArray(okJson.ressources));
  assert.ok(okJson.mode_ia);
});

test('Phase 8.11 — Correctifs audit critique (neurones IA, schémas Wikimedia, unités SI/CAS, score_pct, SSRF/XSS, fenêtre graphes isolée & thème clair bleuté)', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { arePhysicallyEquivalent } = await import('../backend/modules/exercises-engine.mjs');
  const { areAlgebraicallyEquivalent } = await import('../backend/modules/cas-engine.mjs');
  const { isBlockedPrivateIp } = await import('../backend/modules/exam-studio-engine.mjs');
  const { searchScientificVisuals } = await import('../backend/modules/scientific-visuals.mjs');

  // 1. Unités SI sensibles à la casse + aucune fausse note sur magnitude erronée
  const mvVsMv = arePhysicallyEquivalent('5 mV', '5 MV');
  assert.equal(mvVsMv.matched, false, '5 mV ne doit jamais valoir 5 MV');
  const wrongMagNoUnit = arePhysicallyEquivalent('999999', '10 m/s');
  assert.equal(wrongMagNoUnit.matched, false);
  assert.equal(wrongMagNoUnit.unitMismatch, false, 'Valeur fausse sans unité doit obtenir 0, pas unitMismatch (0.45)');

  // 2. CAS : échantillonnage négatif (sqrt(x^2) != x) et e physique (F = e*E)
  const sqrtEq = areAlgebraicallyEquivalent('sqrt(x^2)', 'x');
  assert.equal(sqrtEq.matched, false, 'sqrt(x^2) ne doit pas être considéré égal à x sur R');
  const physEq = areAlgebraicallyEquivalent('F = e*E', 'F = E*e');
  assert.equal(physEq.matched, true, 'e en physique (F = e*E) doit rester une variable');

  // 3. Anti-SSRF IPv6 / IPv4-mappé / CGNAT
  assert.equal(isBlockedPrivateIp('::ffff:127.0.0.1'), true);
  assert.equal(isBlockedPrivateIp('[::1]'), true);
  assert.equal(isBlockedPrivateIp('100.64.0.1'), true);
  assert.equal(isBlockedPrivateIp('8.8.8.8'), false);

  // 4. Pertinence Wikimedia Commons (zéro "Schema Grenade")
  const vis = await searchScientificVisuals({ user: null, query: 'mitochondrie biologie', matiere: 'SVTEEHB', limit: 3 });
  assert.ok(Array.isArray(vis.visuels));
  for (const item of vis.visuels) {
    assert.ok(!/grenade|megaloschema|plutchik/i.test(item.titre || ''), `Visuel hors-sujet filtré : ${item.titre}`);
  }

  // 5. Security & UI invariants (XSS controleur.html, score_pct quiz, Light ice-blue, SVG graph vars)
  const ctrlHtml = fs.readFileSync(path.resolve('frontend/controleur.html'), 'utf8');
  assert.ok(ctrlHtml.includes('esc(u.prenom)') && ctrlHtml.includes('esc(e.message)'));

  const css = fs.readFileSync(path.resolve('frontend/styles.css'), 'utf8');
  assert.ok(css.includes('--bg-surface: #F2F7FF;') && css.includes('[data-theme="light"] .live-wb-panel'));
  assert.ok(css.includes('.live-wb-visual-viewport') && css.includes('.board-diag-toolbar'));
  const blurCount = (css.match(/(?<![-])backdrop-filter:\s*blur\(/g) || []).length;
  assert.ok(blurCount <= 10, `Plafond backdrop-filter: blur dépassé (${blurCount})`);
  assert.equal((css.match(/#(6366f1|8b5cf6|7c3aed|a855f7|9333ea)/gi) || []).length, 0);

  const appLines = fs.readFileSync(path.resolve('frontend/app.js'), 'utf8').split(/\r?\n/).length;
  assert.ok(appLines < 2000, `app.js doit rester < 2000 lignes (${appLines})`);
});

test('Phase 8.12 — Mode Concours (+1/-0.25/0 + chrono bloquant), Multi-photos 8 pages, Grille APC 4 critères & Mobile 390px', async () => {
  const { computeApcRubricSummary } = await import('../backend/modules/composition-engine.mjs');

  // 1. Grille officielle APC 4 critères + règle des 2/3
  const apcOk = computeApcRubricSummary({
    pertinence: { note: 4.5, max: 6 },
    correction_outils: { note: 4.2, max: 6 },
    coherence: { note: 2.5, max: 5 },
    perfectionnement: { note: 2, max: 3 }
  });
  assert.equal(apcOk.minimaux_valides, 2);
  assert.equal(apcOk.regle_deux_tiers_validee, true, '2/3 critères minimaux atteints => règle des 2/3 validée');
  assert.equal(apcOk.total_apc_sur_20, 13.2);

  const apcFail = computeApcRubricSummary({
    pertinence: { note: 4.5, max: 6 },
    correction_outils: { note: 2.0, max: 6 },
    coherence: { note: 2.0, max: 5 },
    perfectionnement: { note: 1.0, max: 3 }
  });
  assert.equal(apcFail.minimaux_valides, 1);
  assert.equal(apcFail.regle_deux_tiers_validee, false, '1/3 critère minimal atteint => règle des 2/3 non acquise');

  // 2. QCM Concours (+1 / -0.25 / 0 abstention) en direct HTTP
  const bibRes = await fetch(`${BASE_URL}/api/bibliotheque`);
  assert.equal(bibRes.status, 200);
  const bib = await bibRes.json();
  const activeCourse = (bib.cours || []).find(c => c.statut === 'pret') || (bib.cours || [])[0];
  assert.ok(activeCourse?.id, 'Un cours actif doit exister pour tester le quiz Concours');

  const qGenRes = await fetch(`${BASE_URL}/api/quiz/generer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cours_id: activeCourse.id,
      nb_questions: 4,
      format: 'qcm',
      mode: 'concours',
      bareme_concours: true,
      langue: 'fr'
    })
  });
  assert.equal(qGenRes.status, 201);
  const qGen = await qGenRes.json();
  assert.equal(qGen.quiz?.bareme_concours, true);
  const qs = qGen.quiz?.questions || [];
  assert.ok(qs.length >= 3, 'Au moins 3 questions générées');

  const wrongChoice = (qs[1].choix || []).find(c => c !== qs[1].bonne_reponse) || 'Mauvaise réponse volontaire';
  const subRes = await fetch(`${BASE_URL}/api/quiz/soumettre`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quiz_id: qGen.quiz.id,
      bareme_concours: true,
      reponses: {
        [qs[0].id]: qs[0].bonne_reponse,
        [qs[1].id]: wrongChoice
      },
      duree_s: 45
    })
  });
  assert.equal(subRes.status, 200);
  const sub = await subRes.json();
  assert.equal(sub.bareme_concours, true);
  assert.equal(sub.bonnes, 1);
  assert.equal(sub.mauvaises, 1);
  assert.equal(sub.abstentions, qs.length - 2);
  assert.equal(sub.points_bruts, 0.75);

  // 3. Composition Mode Concours strict (sans pause)
  const epRes = await fetch(`${BASE_URL}/api/epreuves`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      titre: 'Concours Test Chrono Strict 8.12',
      matiere: 'Physique',
      enonce: 'Exercice 1 (10 pts) : Mouvement rectiligne uniforme. Exercice 2 (10 pts) : Force de Lorentz.'
    })
  });
  assert.equal(epRes.status, 201);
  const epJson = await epRes.json();
  const startRes = await fetch(`${BASE_URL}/api/compositions/demarrer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ epreuve_id: epJson.epreuve.id, duree_minutes: 30, mode_concours: true })
  });
  assert.ok(startRes.status === 200 || startRes.status === 201);
  const startJson = await startRes.json();
  assert.equal(startJson.composition?.mode_concours, true);
  const stopRes = await fetch(`${BASE_URL}/api/compositions/${startJson.composition.id}/arreter`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ copie_texte: '' })
  });
  assert.equal(stopRes.status, 200);

  // 4. Vérifications statiques Mobile 390px, multi-photos & invariants
  const appJs = fs.readFileSync(path.resolve('frontend/app.js'), 'utf8');
  const workJs = fs.readFileSync(path.resolve('frontend/workspace-studios.js'), 'utf8');
  const compJs = fs.readFileSync(path.resolve('frontend/composition-studio.js'), 'utf8');
  const exoJs = fs.readFileSync(path.resolve('frontend/exercises-studio.js'), 'utf8');
  const css = fs.readFileSync(path.resolve('frontend/styles.css'), 'utf8');

  assert.ok(appJs.includes('study-mobile-tabs') && appJs.includes('data-study-mpane'));
  assert.ok(workJs.includes('week-mobile-agenda') && workJs.includes('id="bib-web-search-btn" class="btn-primary btn-sm" style="height:36px;"'));
  assert.ok(compJs.includes('copies_images_dataurls') && compJs.includes('grille_apc') && compJs.includes('chk-comp-concours'));
  assert.ok(exoJs.includes('qz-concours-chk') && exoJs.includes('data-qid-clear'));
  assert.ok(css.includes('.study-mobile-tabs') && css.includes('.week-mobile-agenda'));
  assert.ok(appJs.split(/\r?\n/).length < 2000, 'app.js doit rester < 2000 lignes');
  assert.ok((css.match(/(?<![-])backdrop-filter:\s*blur\(/g) || []).length <= 10);
  assert.equal((css.match(/#(6366f1|8b5cf6|7c3aed|a855f7|9333ea)/gi) || []).length, 0);
});

test('Phase 8.13 — Cerveau auto-réparateur (/api/brain/health), Live Voice Failover + Scroll Vocal, Tableau Multi-Matières & 8 Bordures', async () => {
  const { runBrainSelfHealthCheck, buildCognitiveOrchestrationBrief } = await import('../backend/brain-engine.mjs');
  const { store } = await import('../backend/db.mjs');

  // 1. Cerveau Central : auto-réparation + brief disciplinaire strict
  const heal = runBrainSelfHealthCheck({ force: true });
  assert.equal(heal.ok, true);
  assert.ok(typeof heal.repaired_count === 'number');

  const bioCourse = store.data.cours.find(c => c.utilisateur_id === 1 && c.statut === 'pret');
  const brief = buildCognitiveOrchestrationBrief(1, bioCourse?.id || null);
  assert.ok(brief.includes('CERVEAU CENTRAL WISE') && brief.includes('RÈGLE DISCIPLINAIRE'), 'Le brief cognitif doit cadrer la vraie matière active');

  // 2. Endpoint /api/brain/health en direct
  const healthRes = await fetch(`${BASE_URL}/api/brain/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.ok, true);
  assert.ok(Array.isArray(healthJson.ai_models) && healthJson.ai_models.length >= 4);
  assert.ok(Array.isArray(healthJson.live_models) && healthJson.live_models.some(m => m.model === 'gemini-2.5-flash-native-audio-latest'));

  // 3. Handshake WebSocket Live Réel avec failover automatique (gemini-3.8-live -> gemini-2.5-flash-native-audio-latest)
  const wsResult = await new Promise(resolve => {
    const ws = new WebSocket('ws://localhost:3000/ws/live-tutor');
    const timer = setTimeout(() => { try { ws.close(); } catch {} resolve({ timeout: true }); }, 10000);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'init', cours_id: bioCourse?.id || null, langue: 'fr', page_visible: 1 }));
    ws.onmessage = ev => {
      const msg = JSON.parse(String(ev.data || '{}'));
      if (msg.type === 'setup_complete' || msg.type === 'error') {
        clearTimeout(timer);
        try { ws.close(); } catch {}
        resolve(msg);
      }
    };
    ws.onerror = () => { clearTimeout(timer); resolve({ error: 'WS_ERR' }); };
  });
  assert.equal(wsResult.type, 'setup_complete', `Le pont Live Audio doit basculer proprement jusqu'au setup_complete (reçu: ${JSON.stringify(wsResult)})`);

  // 4. Flux Tuteur Vocal SSE (mode_vocal=true) : vraie réponse Gemini + citation vérifiée pour auto-scroll PDF
  if (bioCourse?.id) {
    const cRes = await fetch(`${BASE_URL}/api/cours/${bioCourse.id}`);
    const cData = await cRes.json();
    const convId = cData?.conversation?.id;
    assert.ok(convId, 'Conversation active présente pour le cours');
    const sseRes = await fetch(`${BASE_URL}/api/conversations/${convId}/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        texte: 'Page 11 : explique clairement le stade diplotène et ce qui se passe au niveau du chiasma.',
        page_visible: 1,
        mode_vocal: true
      })
    });
    assert.equal(sseRes.status, 200);
    const rawSse = await sseRes.text();
    const doneChunk = rawSse.split(/\r?\n\r?\n/).reverse().find(c => c.includes('event: done'));
    assert.ok(doneChunk, 'Événement done SSE reçu en mode vocal');
    const dataLine = doneChunk.split(/\r?\n/).find(l => l.startsWith('data:'));
    const donePayload = JSON.parse(dataLine.slice(5).trim());
    assert.equal(donePayload.mode_ia, 'gemini', 'Ne doit pas tomber sur hors_ligne_local en mode vocal');
    assert.ok((donePayload.message_tuteur?.citations || []).length >= 1, 'Citations vérifiées présentes pour scroller le PDF en mode vocal');
  }

  // 5. Contrôles fenêtres universels (8 bordures + croix rouge + démo multi-matières + SpeechRec recovery)
  const fwJs = fs.readFileSync(path.resolve('frontend/floating-window.js'), 'utf8');
  const wbJs = fs.readFileSync(path.resolve('frontend/live-whiteboard.js'), 'utf8');
  const voiceJs = fs.readFileSync(path.resolve('frontend/voice-engine.js'), 'utf8');
  const appJs = fs.readFileSync(path.resolve('frontend/app.js'), 'utf8');
  const css = fs.readFileSync(path.resolve('frontend/styles.css'), 'utf8');

  assert.ok(fwJs.includes("'ne', 'nw', 'se', 'sw'") && fwJs.includes('fw-close') && fwJs.includes('attachGlobalFloatingWindows'));
  assert.ok(wbJs.includes('triggerSubjectAwareDemo') && wbJs.includes('is-click-zoomed') && wbJs.includes('fw-win-controls'));
  assert.ok(voiceJs.includes('recognitionRetries') && voiceJs.includes('audio-capture'));
  assert.ok(appJs.includes('modeVocal || explicitNavIntent') && appJs.includes('attachGlobalFloatingWindows'));
  assert.ok(css.includes('.fw-r-nw') && css.includes('.fw-btn.fw-close') && css.includes('#EF4444'));
  assert.ok(appJs.split(/\r?\n/).length < 2000);
  assert.ok((css.match(/(?<![-])backdrop-filter:\s*blur\(/g) || []).length <= 10);
  assert.equal((css.match(/#(6366f1|8b5cf6|7c3aed|a855f7|9333ea)/gi) || []).length, 0);
});
