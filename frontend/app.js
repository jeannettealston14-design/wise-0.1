// WISE v3.5 — Architecture Pure d'Apprentissage & d'Élévation Cognitive
// Intègre : Visionneuse PDF visuelle côte-à-côte + ciblage doux à l'arrivée, Voix Neuronale Gemini,
// Fiches Visuelles SVG & Dossiers Cognitifs Approfondis, Échelle d'Exercices Progressifs (Palier 1 -> 5),
// Répétition FSRS-6 (DSR), Composition Chronométrée et Planning Hebdomadaire personnalisable.

import {
  COGNITIVE_PRISMS,
  callGeminiFromBrowser,
  synthesizeAdaptiveLocalReply,
  clearCachedKeyConfig,
  ensureLocalBearerToken
} from './gemini-client.js';
import {
  SUPPORTED_LANGUAGES,
  getActiveLanguage,
  setActiveLanguage,
  getLanguageMeta,
  t,
  applyDocumentLanguage,
  buildLanguageDirective
} from './i18n.js';
import { sensory, GEMINI_VOICE_PRESETS } from './voice-engine.js';
import { icon, stripKeyboardEmojis } from './icons.js';
import { pdfViewer, loadPdfJsLib, extractFilePages } from './pdf-viewer.js';
import {
  AGE_BRACKETS,
  COGNITIVE_TIERS,
  COGNITIVE_PHASES,
  PROVEN_RESEARCH_PROTOCOLS,
  loadLearnerCalibration,
  saveLearnerCalibration,
  inferConversationPhase,
  buildCognitiveAdaptationDirective
} from './cognitive-engine.js';
import {
  renderFichesAndDossiersHubModule,
  renderVisualChapterSheetModule,
  renderDeepCognitiveDossierModule
} from './sheets-studio.js';
import { renderExercisesAndQuizHubModule } from './exercises-studio.js';
import { renderScientificDiagramSvg, sanitizeLatexText } from './diagram-engine.js';
import { renderHumanCorrectionBoard, hydrateCorrectionBoard } from './correction-board.js';
import { openOnboardingWizard, loadUserOnboardingPrefs } from './onboarding.js';
import { renderWiseOwlSvg, setWiseMascotState } from './wise-mascot.js';
import { initUiPolish, syncSlidingNavIndicator } from './ui-polish.js';
import { liveWhiteboard, GeminiLiveSession } from './live-whiteboard.js';
import { loadAndRenderComposition } from './composition-studio.js';
import { renderEditablePlanning, renderBibliotheque, renderCognitiveAndSettings } from './workspace-studios.js';
import { initCommandPalette, openCommandPalette } from './command-palette.js';

function loadCustomSchedule() {
  try {
    const raw = localStorage.getItem('ap_custom_schedule_v3');
    if (raw) return JSON.parse(raw);
  } catch {}
  return [
    { id: 's1', day: 'Lun', time: '16:00', subject: 'Physique', mechanism: 'Étude PDF', done: false },
    { id: 's2', day: 'Mer', time: '16:00', subject: 'Physique', mechanism: 'Exercices progressifs', done: false },
    { id: 's3', day: 'Sam', time: '09:00', subject: 'Physique', mechanism: 'Composition', done: false }
  ];
}

function saveCustomSchedule(list) {
  localStorage.setItem('ap_custom_schedule_v3', JSON.stringify(list));
}

const state = {
  view: 'accueil',
  token: localStorage.getItem('ap_token') || '',
  sante: null,
  accueil: null,
  bibliotheque: { dossiers: [], cahiers: [], cours: [] },
  activeDossierId: null,
  activeCoursId: null,
  activeCoursData: null,
  activeNotionId: null,
  // Sous-modes Étude PDF
  readerTab: 'cours', // 'cours' | 'visuel' | 'dossier'
  drawerOpen: false,
  // Studio Fiches & Dossiers
  fichesMode: 'visuelles', // 'visuelles' | 'dossiers' | 'notes' | 'fsrs'
  visualSheetsCache: {},
  deepDossiersCache: {},
  editingNoteId: null,
  resumeScope: 'chapitre',
  resumeLength: 'detaille',
  fcConfidence: null,
  showNewSubjectInput: false,
  // Studio Exercices & Quiz
  exoMode: 'progression', // 'progression' | 'quiz' | 'erreurs'
  exoTopicQuery: '',
  quizFormat: 'mixte',
  quizLevel: 'progressif',
  quizCount: 6,
  quizHints: {},
  exerciseLaddersCache: {},
  unlockedEchelon: 1,
  exoDrafts: {},
  exoFeedback: {},
  brainSnapshot: null,
  bibQuery: '',
  confirmResetAll: false,
  compPaused: false,
  compPausedRemainingS: null,
  confirmStopComp: false,
  customCompMinutes: 180,
  onlineSearchMeta: null,
  userPrefs: loadUserOnboardingPrefs(),
  planningExams: [],
  selectedGradedId: null,
  compTab: 'composer',
  // Calibrage Âge & Palier Cognitif (1 -> 5)
  calibration: loadLearnerCalibration(),
  lang: getActiveLanguage(),
  pdfNightFilter: localStorage.getItem('ap_pdf_night') === '1',
  // Planning libre de l'élève
  schedule: loadCustomSchedule(),
  scheduleHours: ['08:00', '10:00', '14:00', '16:00', '18:00', '20:00'],
  // Conversation & Voix
  activePrism: 'learnlm_socratique',
  autoriserWeb: true,
  lastUserScrollAt: 0,
  pdfMountPromise: null,
  // Minuteur
  timerSeconds: 25 * 60,
  timerRunning: false,
  timerInterval: null,
  // Cartes FSRS
  flashcards: [],
  fcIndex: 0,
  fcFlipped: false,
  // Quiz
  currentQuiz: null,
  quizAnswers: {},
  quizSubmitted: null,
  quizStartMs: 0,
  // Composition
  compositionsData: { epreuves: [], compositions: [] },
  activeComp: null,
  examDrafts: {},
  generatedPreviewExam: null,
  onlineExamResults: [],
  activeBoardCorrige: null,
  activeBoardExamId: null,
  showManualExamForm: false,
  examNotionsList: [],
  stagedCopyImage: null,
  examZoom: 100,
  serverClockOffsetMs: 0,
  compInterval: null
};

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.erreur || `Erreur HTTP ${res.status}`);
  return data;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanText(str) {
  return escapeHtml(stripKeyboardEmojis(str));
}

function renderMathInElementSafe(el) {
  if (!el || typeof window.renderMathInElement !== 'function') return;
  try {
    window.renderMathInElement(el, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '$', right: '$', display: false },
        { left: '\\(', right: '\\)', display: false },
        { left: '\\[', right: '\\]', display: true }
      ],
      throwOnError: false,
      strict: false,
      trust: false,
      maxSize: 20
    });
  } catch {
    // Ignore les expressions LaTeX incomplètes sans bloquer l'affichage
  }
}

function showToast(msg) {
  const box = document.getElementById('toast-container');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = stripKeyboardEmojis(msg);
  box.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function syncTopbarCalibrationBadge() {
  const btn = document.getElementById('btn-topbar-palier');
  if (!btn) return;
  const age = AGE_BRACKETS.find(a => a.id === state.calibration.ageId) || AGE_BRACKETS[2];
  btn.innerHTML = `${icon('brain', 13)} <span>${escapeHtml(age.label)} • Palier ${state.calibration.currentTier} → ${state.calibration.targetTier}</span>`;
}

function hydrateStaticIcons() {
  const brandSlot = document.getElementById('brand-mark-slot');
  if (brandSlot) brandSlot.innerHTML = '<img src="/wise-icon-256.png" alt="WISE" style="width:100%; height:100%; object-fit:cover; display:block;" />';
  const voiceSlot = document.getElementById('voice-mascot-slot');
  if (voiceSlot) voiceSlot.innerHTML = renderWiseOwlSvg('listening', 34);

  document.querySelectorAll('[data-icon]').forEach(el => {
    const name = el.dataset.icon;
    const sz = el.classList.contains('dropzone-ico') ? 26 : 15;
    el.innerHTML = icon(name, sz);
  });

  const btnPlay = document.getElementById('btn-timer-toggle');
  if (btnPlay) btnPlay.innerHTML = icon('play', 13);
  const btnReset = document.getElementById('btn-timer-reset');
  if (btnReset) btnReset.innerHTML = icon('rotateCcw', 13);

  const btnPtt = document.getElementById('btn-voice-ptt');
  if (btnPtt) btnPtt.innerHTML = icon('mic', 15);
  const btnMute = document.getElementById('btn-voice-mute');
  if (btnMute) btnMute.innerHTML = icon('pause', 15);
  const btnHangup = document.getElementById('btn-voice-hangup');
  if (btnHangup) btnHangup.innerHTML = icon('x', 15);
  const btnCloseUp = document.getElementById('btn-close-upload');
  if (btnCloseUp) btnCloseUp.innerHTML = icon('x', 15);
  const btnPrevDock = document.getElementById('btn-preview-dock-voice');
  if (btnPrevDock) {
    btnPrevDock.innerHTML = `${icon('volume2', 13)} <span>Écouter</span>`;
    if (!btnPrevDock.dataset.boundPreview) {
      btnPrevDock.dataset.boundPreview = '1';
      btnPrevDock.addEventListener('click', () => {
        if (btnPrevDock.classList.contains('playing')) {
          sensory.stopCurrentAudio();
          btnPrevDock.classList.remove('playing');
          btnPrevDock.innerHTML = `${icon('volume2', 13)} <span>Écouter</span>`;
          setWiseMascotState('idle', 'Repos');
          return;
        }
        const sel = document.getElementById('voice-select-picker');
        if (sel?.value) {
          sensory.preferredVoiceURI = sel.value;
          localStorage.setItem('ap_voice_uri', sel.value);
        }
        btnPrevDock.classList.add('playing');
        btnPrevDock.innerHTML = `${icon('pause', 13)} <span>Stop</span>`;
        setWiseMascotState('speaking', 'Explication');
        sensory.speakStandalone('Bonjour, je suis WISE. Je t’explique ton cours pas à pas.', {
          onFinished: () => {
            btnPrevDock.classList.remove('playing');
            btnPrevDock.innerHTML = `${icon('volume2', 13)} <span>Écouter</span>`;
            setWiseMascotState('idle', 'Repos');
          }
        });
      });
    }
  }

  syncTopbarCalibrationBadge();
}

document.getElementById('btn-topbar-palier')?.addEventListener('click', () => {
  state.view = 'cognitif';
  renderApp();
});

document.addEventListener('click', e => {
  if (e.target.closest('button')) sensory.playEarcon('tap');
});

// L'extraction PDF/OCR à l'import est désormais gérée par pdf-viewer.js (extractFilePages).

// ================= BARRE DE MATIÈRES SEGMENTÉE =================
function renderSubjectBar() {
  const container = document.getElementById('subject-pills-container');
  if (!container || !state.bibliotheque?.dossiers) return;
  const dossiers = state.bibliotheque.dossiers;

  container.innerHTML = `
    <button type="button" class="seg-item ${!state.activeDossierId ? 'active' : ''}" data-subj-id="">
      ${icon('layers', 13)} Toutes (${state.bibliotheque.cours.length})
    </button>
    ${dossiers.map(d => {
      const count = state.bibliotheque.cours.filter(c => c.dossier_id === d.id).length;
      return `
        <button type="button" class="seg-item ${state.activeDossierId === d.id ? 'active' : ''}" data-subj-id="${d.id}">
          ${cleanText(d.nom)} (${count})
        </button>
      `;
    }).join('')}
    ${state.showNewSubjectInput ? `
      <form id="inline-subject-form" class="inline-subject-pop">
        <input type="text" id="inline-subject-name" placeholder="Nom de la matière…" required />
        <button type="submit" class="btn-primary btn-xs">Ajouter</button>
        <button type="button" class="btn-outline btn-xs" id="inline-subject-cancel">${icon('x', 11)}</button>
      </form>
    ` : `
      <button type="button" class="seg-item" id="top-add-subject" title="Nouvelle matière">
        ${icon('plus', 13)}
      </button>
    `}
  `;

  container.querySelectorAll('[data-subj-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.subjId ? Number(btn.dataset.subjId) : null;
      state.activeDossierId = val;
      if (val) {
        const firstCourse = state.bibliotheque.cours.find(c => c.dossier_id === val && c.statut === 'pret');
        if (firstCourse) {
          state.activeCoursId = firstCourse.id;
          state.activeNotionId = null;
        }
      }
      renderSubjectBar();
      renderApp();
    });
  });

  container.querySelector('#top-add-subject')?.addEventListener('click', () => {
    state.showNewSubjectInput = true;
    renderSubjectBar();
    document.getElementById('inline-subject-name')?.focus();
  });

  container.querySelector('#inline-subject-cancel')?.addEventListener('click', () => {
    state.showNewSubjectInput = false;
    renderSubjectBar();
  });

  container.querySelector('#inline-subject-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const nom = container.querySelector('#inline-subject-name')?.value?.trim();
    if (!nom) return;
    const res = await api('/api/dossiers', { method: 'POST', body: JSON.stringify({ nom }) });
    state.showNewSubjectInput = false;
    await refreshCoreData();
    state.activeDossierId = res.dossier.id;
    renderSubjectBar();
    renderApp();
    showToast(`Matière « ${nom} » créée.`);
  });
}

// ================= CHARGEMENT DU COURS ACTIF =================
async function ensureActiveCourseLoaded() {
  let pool = state.bibliotheque.cours.filter(c => c.statut === 'pret');
  if (state.activeDossierId) {
    const filtered = pool.filter(c => c.dossier_id === state.activeDossierId);
    if (filtered.length) pool = filtered;
  }
  if (!pool.length) return null;
  if (!pool.some(c => c.id === state.activeCoursId)) {
    state.activeCoursId = pool[pool.length - 1].id;
  }
  if (!state.activeCoursData || state.activeCoursData.cours.id !== state.activeCoursId) {
    state.activeCoursData = await api(`/api/cours/${state.activeCoursId}`);
  }
  if (!state.activeNotionId || !state.activeCoursData.notions.some(n => n.id === state.activeNotionId)) {
    state.activeNotionId = state.activeCoursData.notions[0]?.id || null;
  }
  return state.activeCoursData;
}

// ================= CIBLAGE VISUEL DIRECT SUR LE PDF (DÉFILEMENT RESPECTUEUX SANS SAUT ERRATIQUE) =================
export async function aller_a({ notionId = null, page = null, extrait = '', force = false } = {}) {
  if (state.view !== 'etude') {
    if (!force) return;
    state.view = 'etude';
    state.readerTab = 'cours';
    await renderApp();
  } else if (state.readerTab !== 'cours') {
    if (!force) return;
    state.readerTab = 'cours';
    await renderStudyCenterTab();
  }

  if (state.pdfMountPromise) {
    await state.pdfMountPromise;
  }

  let notionTitle = '';
  let resolvedPage = page;
  if (notionId && state.activeCoursData) {
    const n = state.activeCoursData.notions.find(x => x.id === Number(notionId));
    if (n) {
      notionTitle = n.titre;
      if (!resolvedPage) resolvedPage = n.page_debut;
      if (force) {
        state.activeNotionId = Number(notionId);
        document.querySelectorAll('.tree-btn').forEach(el => {
          el.classList.toggle('active', Number(el.dataset.notionId) === state.activeNotionId);
        });
      }
    }
  }

  const jumpBox = document.getElementById('deferred-jump-btn');
  const targetP = resolvedPage ? Number(resolvedPage) : Number(pdfViewer.currentPage || 1);
  const scrolledRecently = Date.now() - state.lastUserScrollAt < 12000;
  const isDifferentPage = resolvedPage && Number(resolvedPage) !== Number(pdfViewer.currentPage || 1);

  if (!force && (scrolledRecently || isDifferentPage)) {
    if (jumpBox) {
      jumpBox.innerHTML = `
        <button type="button" class="deferred-jump-confirm" data-jump-confirm="1">
          ${icon('arrowDownRight', 14)} <span>Voir le passage cité (Page ${targetP})</span>
        </button>
        <button type="button" class="deferred-jump-close" data-dismiss-jump="1" aria-label="Ignorer">${icon('x', 13)}</button>
      `;
      jumpBox.classList.remove('hidden');
      jumpBox.querySelector('[data-jump-confirm]')?.addEventListener('click', () => {
        jumpBox.classList.add('hidden');
        aller_a({ notionId, page: targetP, extrait, force: true });
      });
      jumpBox.querySelector('[data-dismiss-jump]')?.addEventListener('click', () => {
        jumpBox.classList.add('hidden');
      });
    }
    return;
  }

  if (force && jumpBox) {
    jumpBox.classList.add('hidden');
  }

  setWiseMascotState('guiding', 'Guidage', 2500);
  await pdfViewer.focusAndFramePassage({
    page: targetP,
    extrait: stripKeyboardEmojis(extrait),
    notionTitle,
    onlyIfOutOfView: !force
  });
}

// ================= ROUTAGE PRINCIPAL =================
async function refreshCoreData() {
  if (!state.token) {
    state.token = await ensureLocalBearerToken();
  }
  const [sante, accueil, bib, brain, planData] = await Promise.all([
    api('/api/sante'),
    api('/api/accueil'),
    api('/api/bibliotheque'),
    api('/api/brain/snapshot').catch(() => null),
    api('/api/planning').catch(() => null)
  ]);
  if (!localStorage.getItem('ap_lang') && accueil?.utilisateur?.langue) {
    await applyUILanguage(accueil.utilisateur.langue, false);
  }
  state.sante = sante;
  state.accueil = accueil;
  state.bibliotheque = bib;
  if (brain) state.brainSnapshot = brain;
  if (planData) {
    if (Array.isArray(planData.slots)) {
      state.schedule = planData.slots;
      saveCustomSchedule(state.schedule);
    }
    state.planningExams = planData.examens || [];
  }

  if (!state.activeCoursId && bib.cours.length > 0) {
    const ready = bib.cours.filter(c => c.statut === 'pret');
    state.activeCoursId = (ready[ready.length - 1] || ready[0])?.id || 1;
  }

  renderSubjectBar();
  syncTopbarCalibrationBadge();
}

function getStudioCtx() {
  return {
    state,
    api,
    cleanText,
    escapeHtml,
    renderMathInElementSafe,
    showToast,
    aller_a,
    refreshCoreData,
    ensureActiveCourseLoaded,
    openContinuousVoiceCall,
    openUploadModal,
    buildCognitiveAdaptationDirective,
    syncTopbarCalibrationBadge
  };
}

function getStudioCtxExtra() {
  return {
    ...getStudioCtx(),
    icon,
    t,
    sanitizeLatexText,
    renderScientificDiagramSvg,
    renderHumanCorrectionBoard,
    hydrateCorrectionBoard,
    extractFilePages,
    callGeminiFromBrowser,
    buildLanguageDirective,
    saveCustomSchedule,
    askNeuroCognitiveTutor,
    renderApp,
    openOnboardingWizard,
    getOnboardingCtx,
    executeResetAllCourses,
    applyUILanguage,
    populateVoicePicker,
    applyTheme,
    toggleTheme,
    saveLearnerCalibration,
    clearCachedKeyConfig,
    getLanguageMeta,
    stripKeyboardEmojis,
    sensory,
    SUPPORTED_LANGUAGES,
    AGE_BRACKETS,
    COGNITIVE_TIERS,
    COGNITIVE_PHASES,
    PROVEN_RESEARCH_PROTOCOLS,
    GEMINI_VOICE_PRESETS
  };
}

async function renderApp() {
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.nav === state.view);
  });
  syncSlidingNavIndicator();

  const root = document.getElementById('view-root');
  if (!state.accueil) await refreshCoreData();

  if (state.view !== 'etude') {
    pdfViewer.destroy();
    document.getElementById('deferred-jump-btn')?.classList.add('hidden');
  }

  if (state.view === 'accueil') renderAccueil(root);
  else if (state.view === 'etude') await loadAndRenderStudy(root);
  else if (state.view === 'fiches') await renderFichesAndDossiersHubModule(root, getStudioCtx());
  else if (state.view === 'exercices') await renderExercisesAndQuizHubModule(root, getStudioCtx());
  else if (state.view === 'composition') await loadAndRenderComposition(root, getStudioCtxExtra());
  else if (state.view === 'planning') await renderEditablePlanning(root, getStudioCtxExtra());
  else if (state.view === 'bibliotheque') renderBibliotheque(root, getStudioCtxExtra());
  else if (state.view === 'cognitif') await renderCognitiveAndSettings(root, getStudioCtxExtra());
}

// ================= 1. SUIVI D'APPRENTISSAGE (ZÉRO TITRE BAVARD, ZÉRO EMOJI) =================
function buildMasteryCurveSvg(themes = []) {
  const vals = themes.length
    ? themes.slice(0, 7).map(t => (t.etat === 'non_evaluee' ? 12 : Math.max(8, Math.min(100, Number(t.pourcentage) || 12))))
    : [18, 28, 34, 42];
  if (vals.length === 1) vals.unshift(Math.max(8, Math.round(vals[0] * 0.6)));
  const w = 320;
  const h = 76;
  const padX = 10;
  const padY = 10;
  const pts = vals.map((v, i) => {
    const x = padX + (i / Math.max(1, vals.length - 1)) * (w - padX * 2);
    const y = h - padY - (v / 100) * (h - padY * 2);
    return { x, y, v };
  });
  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaD = `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${h - 2} L ${pts[0].x.toFixed(1)} ${h - 2} Z`;

  return `
    <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:76px; display:block; margin-bottom:10px;" aria-label="Courbe de maîtrise">
      <defs>
        <linearGradient id="wiseCurveGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#4481b5" stop-opacity="0.26" />
          <stop offset="100%" stop-color="#3a8b68" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      <path d="${areaD}" fill="url(#wiseCurveGrad)" />
      <path d="${lineD}" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
      ${pts.map(p => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.4" fill="var(--bg-card)" stroke="var(--green)" stroke-width="2" />`).join('')}
    </svg>
  `;
}

function renderAccueil(root) {
  const a = state.accueil;
  const br = state.brainSnapshot;
  const shortDays = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  const tierObj = COGNITIVE_TIERS.find(t => t.level === state.calibration.currentTier) || COGNITIVE_TIERS[1];
  const prenom = a.utilisateur?.prenom || 'Apprenant';
  const sysBadge = a.utilisateur?.systeme_educatif || state.userPrefs?.systeme || a.utilisateur?.pays || '';
  const goalView = state.userPrefs?.landingView || 'etude';
  const goalLabel = state.userPrefs?.ctaLabel || 'Étudier le PDF';
  const dateLabel = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const filteredPlan = state.activeDossierId
    ? a.plan_du_jour.filter(t => {
        const c = state.bibliotheque.cours.find(x => x.id === t.cours_id);
        return c?.dossier_id === state.activeDossierId;
      })
    : a.plan_du_jour;

  const reco = br?.recommended_action || null;

  root.innerHTML = `
    <div class="page-wrap">
      <section class="hero-welcome-bar">
        <div>
          <h1 class="hero-greeting">Bonjour, ${cleanText(prenom)}</h1>
          <div class="hero-date-sub" style="text-transform:capitalize;">
            ${escapeHtml(dateLabel)} • ${escapeHtml(tierObj.shortLabel)}${sysBadge ? ` • ${cleanText(sysBadge)}` : ''}
          </div>
        </div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          ${br?.open_errors_count ? `<button type="button" class="btn-outline btn-sm" id="home-goto-errors">${icon('alertTriangle', 13)} ${br.open_errors_count} erreur(s)</button>` : ''}
          <button type="button" class="btn-primary btn-sm" id="home-goto-study" data-goal-view="${escapeHtml(goalView)}">${icon('bookOpen', 13)} ${cleanText(goalLabel)}</button>
        </div>
      </section>

      <div class="bento-kpi-strip">
        <div class="kpi-tile">
          <div class="kpi-tile-lbl">${icon('flame', 13)} Série active</div>
          <div class="kpi-tile-val">${a.serie} j</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-tile-lbl">${icon('activity', 13)} Préparation</div>
          <div class="kpi-tile-val">${br ? `${br.readiness_score}%` : '—'}</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-tile-lbl">${icon('layers', 13)} Cartes FSRS dues</div>
          <div class="kpi-tile-val">${br ? br.due_flashcards_count : 0}</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-tile-lbl">${icon('bookOpen', 13)} Cours prêts</div>
          <div class="kpi-tile-val">${a.nb_cours || 0}</div>
        </div>
      </div>

      ${reco ? `
        <section class="brain-reco-bar">
          <div style="display:flex; align-items:center; gap:10px; min-width:0;">
            <span class="subtle-badge blue">${icon('brain', 12)} Priorité du Cerveau WISE</span>
            <span style="font-size:13px; font-weight:500;">${cleanText(reco.label)}</span>
          </div>
          <button type="button" class="btn-accent btn-sm" id="home-launch-reco">${icon('arrowUpRight', 13)} Commencer maintenant</button>
        </section>
      ` : ''}

      <div class="bento-grid-2">
        <div style="display:flex; flex-direction:column; gap:16px;">
          <section class="card">
            <div class="section-label">
              <span>${icon('activity', 13)} Discipline & Régularité</span>
              <span class="subtle-badge green">${a.serie} jour${a.serie > 1 ? 's' : ''}</span>
            </div>
            <div class="metric-large">${a.serie} jour${a.serie > 1 ? 's' : ''} d'entraînement</div>
            <div class="week-rings">
              ${a.sept_derniers_jours.map(d => {
                const label = shortDays[new Date(d.jour + 'T12:00:00Z').getUTCDay()];
                return `
                  <div class="day-col">
                    <span>${label}</span>
                    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
                      <circle cx="13" cy="13" r="10" fill="${d.actif ? 'var(--green-soft)' : 'var(--bg-muted)'}" stroke="${d.actif ? 'var(--green)' : 'var(--border-strong)'}" stroke-width="1.8" />
                      ${d.actif ? '<path d="M8.8 13.2l2.8 2.8 5.6-5.8" fill="none" stroke="var(--green)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />' : ''}
                    </svg>
                  </div>
                `;
              }).join('')}
            </div>
            <div style="display:flex; gap:6px; margin-top:14px; flex-wrap:wrap; align-items:center;">
              <button type="button" class="btn-outline btn-xs" id="home-goto-exos">${icon('listChecks', 12)} Exercices</button>
              <button type="button" class="btn-outline btn-xs" id="home-goto-plan">${icon('calendar', 12)} Planning</button>
              ${br ? `<span class="subtle-badge">${br.due_flashcards_count} carte(s) FSRS due(s)</span>` : ''}
              ${br?.fsrs_summary?.tracked_notions_count ? `<span class="subtle-badge blue">Rappel FSRS : ${br.fsrs_summary.avg_retrievability_pct}% • Stabilité moy. ${br.fsrs_summary.avg_stability_days}j</span>` : ''}
            </div>
          </section>

          <section class="card">
            <div class="section-label">
              <span>${icon('clock', 13)} Séquence prioritaire (${filteredPlan.length})</span>
              <div style="display:flex; gap:4px;">
                <button type="button" class="btn-outline btn-xs" id="home-plan-30">30 min</button>
                <button type="button" class="btn-outline btn-xs" id="home-plan-60">60 min</button>
              </div>
            </div>
            ${filteredPlan.length === 0
              ? `<div style="color:var(--text-muted); font-size:13px;">Aucune révision urgente dans cette matière.</div>`
              : filteredPlan.slice(0, 5).map(t => `
                  <div class="list-row">
                    <div>
                      <div style="font-weight:500; margin-bottom:3px;">${cleanText(t.titre)}</div>
                      <span class="subtle-badge">${cleanText(t.matiere)}</span>
                      <span style="font-size:11.5px; color:var(--text-muted); margin-left:6px;">${t.minutes} min</span>
                    </div>
                    <button type="button" class="btn-outline btn-sm" data-plan-cours="${t.cours_id}" data-plan-notion="${t.notion_id}">${icon('arrowUpRight', 13)} Lancer</button>
                  </div>
                `).join('')
            }
          </section>
        </div>

        <div style="display:flex; flex-direction:column; gap:16px;">
          <section class="card">
            <div class="section-label">
              <span>${icon('brain', 13)} Progression cognitive active</span>
              <button type="button" class="btn-outline btn-xs" id="home-cal-btn">Calibrer</button>
            </div>
            <div style="font-weight:600; font-size:14px; margin-bottom:4px;">${escapeHtml(tierObj.shortLabel)}</div>
            <div style="font-size:12px; color:var(--text-muted); margin-bottom:10px;">${escapeHtml(tierObj.desc)}</div>
            ${buildMasteryCurveSvg(a.comprehension_themes)}
            ${a.progression_matieres.map(m => `
              <div style="margin-bottom:11px;">
                <div style="display:flex; justify-content:space-between; font-size:12.5px; font-weight:500; margin-bottom:4px;">
                  <span>${cleanText(m.matiere)}</span>
                  <span style="color:var(--text-muted); font-variant-numeric:tabular-nums;">${m.etat === 'non_evaluee' ? 'Non évalué' : `${m.pourcentage}%`}</span>
                </div>
                <div class="prog-bar">
                  <div class="prog-fill blue" style="width:${m.etat === 'non_evaluee' ? 4 : Math.max(4, m.pourcentage)}%"></div>
                </div>
              </div>
            `).join('')}
          </section>

          <section class="card">
            <div class="section-label"><span>${icon('layers', 13)} Maîtrise par chapitre</span></div>
            ${a.comprehension_themes.slice(0, 5).map(th => {
              const tone = th.etat === 'non_evaluee' ? '' : th.pourcentage < 45 ? 'amber' : 'green';
              const txt = th.etat === 'non_evaluee' ? 'Non évalué' : `${th.pourcentage}%`;
              return `
                <div class="list-row">
                  <div style="min-width:0; flex:1;">
                    <div style="font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${cleanText(th.titre)}</div>
                    <div style="font-size:11.5px; color:var(--text-muted);">${cleanText(th.matiere)}</div>
                  </div>
                  <span class="subtle-badge ${tone}">${txt}</span>
                </div>
              `;
            }).join('')}
          </section>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#home-goto-study')?.addEventListener('click', e => {
    state.view = e.currentTarget.dataset.goalView || 'etude';
    renderApp();
  });
  root.querySelector('#home-goto-fiches')?.addEventListener('click', () => { state.view = 'fiches'; renderApp(); });
  root.querySelector('#home-goto-exos')?.addEventListener('click', () => { state.view = 'exercices'; renderApp(); });
  root.querySelector('#home-goto-errors')?.addEventListener('click', () => { state.view = 'exercices'; state.exoMode = 'erreurs'; renderApp(); });
  root.querySelector('#home-goto-plan')?.addEventListener('click', () => { state.view = 'planning'; renderApp(); });
  root.querySelector('#home-cal-btn')?.addEventListener('click', () => { state.view = 'cognitif'; renderApp(); });

  root.querySelector('#home-launch-reco')?.addEventListener('click', () => {
    if (!reco) return;
    if (reco.cours_id) state.activeCoursId = Number(reco.cours_id);
    if (reco.notion_id) state.activeNotionId = Number(reco.notion_id);
    state.activeCoursData = null;
    if (reco.submode && reco.view === 'exercices') state.exoMode = reco.submode;
    if (reco.submode && reco.view === 'fiches') state.fichesMode = reco.submode;
    state.view = reco.view || 'etude';
    renderApp();
  });

  root.querySelector('#home-plan-30')?.addEventListener('click', async () => {
    state.accueil = await api('/api/accueil?minutes=30');
    renderAccueil(root);
  });
  root.querySelector('#home-plan-60')?.addEventListener('click', async () => {
    state.accueil = await api('/api/accueil?minutes=60');
    renderAccueil(root);
  });
  root.querySelectorAll('[data-plan-notion]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeCoursId = Number(btn.dataset.planCours);
      state.activeNotionId = Number(btn.dataset.planNotion);
      state.view = 'etude';
      state.readerTab = 'cours';
      aller_a({ notionId: state.activeNotionId, force: true });
    });
  });
}

// ================= 2. ÉTUDE PDF CÔTE-À-CÔTE (CADRE PDF VISUEL + CONVERSATION ADAPTATIVE) =================
async function loadAndRenderStudy(root) {
  const d = await ensureActiveCourseLoaded();
  if (!d) {
    root.innerHTML = `
      <div class="page-wrap">
        <div class="card" style="text-align:center; padding:40px;">
          <button type="button" class="btn-primary" id="st-up">${icon('plus', 14)} Importer un document PDF</button>
        </div>
      </div>
    `;
    root.querySelector('#st-up')?.addEventListener('click', openUploadModal);
    return;
  }
  await renderStudyWorkspace(root);
}

async function renderStudyWorkspace(root = document.getElementById('view-root')) {
  const d = state.activeCoursData;
  if (!d) return;
  const allReady = state.bibliotheque.cours.filter(c => c.statut === 'pret');

  root.innerHTML = `
    <div class="study-split-workspace">
      <!-- VOLET GAUCHE : CADRE DU DOCUMENT PDF / GRAPHIFY / FICHES -->
      <section class="pane-frame" id="document-viewport-frame">
        <div class="pane-toolbar">
          <div style="display:flex; align-items:center; gap:6px; min-width:0;">
            <button type="button" class="btn-outline btn-xs ${state.drawerOpen ? 'active' : ''}" id="btn-toggle-notions" title="Sommaire des chapitres">
              ${icon('sidebarLeft', 14)} (${d.notions.length})
            </button>
            <select id="study-course-select" class="course-select-clean" aria-label="Choisir le document">
              ${allReady.map(c => `<option value="${c.id}" ${c.id === d.cours.id ? 'selected' : ''}>${cleanText(c.titre)}</option>`).join('')}
            </select>
          </div>

          <div class="toolbar-segments" role="tablist">
            <button type="button" class="seg-item ${state.readerTab === 'cours' ? 'active' : ''}" data-stab="cours">${icon('fileText', 13)} PDF</button>
            <button type="button" class="seg-item ${state.readerTab === 'visuel' ? 'active' : ''}" data-stab="visuel">${icon('layoutGrid', 13)} Fiche</button>
            <button type="button" class="seg-item ${state.readerTab === 'dossier' ? 'active' : ''}" data-stab="dossier">${icon('brain', 13)} Dossier</button>
          </div>
        </div>

        <div class="doc-body-split">
          ${state.drawerOpen ? `
            <aside class="outline-drawer">
              ${d.notions.map((n, i) => `
                <button type="button" class="tree-btn ${n.id === state.activeNotionId ? 'active' : ''}" data-notion-id="${n.id}">
                  <span style="font-size:12px; line-height:1.35;">${i + 1}. ${cleanText(n.titre)}</span>
                  <span style="font-size:10.5px; opacity:0.7;">Page ${n.page_debut}</span>
                </button>
              `).join('')}
            </aside>
          ` : ''}

          <div id="reader-scroll-container" class="reader-scroll ${state.readerTab === 'cours' ? '' : 'surface-mode'} ${state.pdfNightFilter ? 'pdf-night-pages' : ''}"></div>
        </div>

        ${state.readerTab === 'cours' ? `
          <div id="pdf-scan-banner" class="pdf-scan-banner hidden">
            <span>Page scannée ou image détectée — peu de texte sélectionnable sur cette vue.</span>
            <button type="button" class="btn-outline btn-xs" id="btn-banner-ocr">${icon('camera', 12)} Lancer Vision OCR</button>
          </div>
          <div class="pdf-floating-bar" id="pdf-floating-hud">
            <button type="button" class="pdf-bar-btn" id="pdf-prev-page" title="Page précédente">${icon('chevronLeft', 14)}</button>
            <span id="pdf-hud-page-label" style="padding:0 5px;">Page 1 / ${d.cours.nb_pages}</span>
            <button type="button" class="pdf-bar-btn" id="pdf-next-page" title="Page suivante">${icon('chevronRight', 14)}</button>
            <span class="pdf-bar-sep"></span>
            <button type="button" class="pdf-bar-btn" id="pdf-zoom-out" title="Réduire">${icon('minus', 13)}</button>
            <span id="pdf-hud-zoom-label" style="min-width:34px; text-align:center;">${Math.round(pdfViewer.zoom * 100)}%</span>
            <button type="button" class="pdf-bar-btn" id="pdf-zoom-in" title="Agrandir">${icon('plus', 13)}</button>
            <span class="pdf-bar-sep"></span>
            <form id="pdf-search-form" class="pdf-search-box" title="Rechercher un concept dans le document">
              <input type="search" id="pdf-search-input" placeholder="Chercher…" />
            </form>
            <button type="button" class="pdf-bar-btn" id="btn-pdf-ocr-page" title="Analyser cette page / schéma avec Vision OCR" style="width:auto; padding:0 7px; font-size:11px; gap:4px; display:inline-flex; align-items:center;">
              ${icon('camera', 12)} <span>Vision</span>
            </button>
            <button type="button" class="pdf-bar-btn" id="pdf-night-toggle" title="Adapter les pages blanches du PDF au Mode Nuit" style="width:auto; padding:0 7px; font-size:11px; gap:4px; display:inline-flex; align-items:center;">
              ${icon('sunMoon', 12)} <span>${state.pdfNightFilter ? t('pdf_light') : t('pdf_night')}</span>
            </button>
          </div>
        ` : ''}
      </section>

      <!-- VOLET DROIT : CONVERSATION ADAPTÉE À L'ÂGE ET AU PALIER COGNITIF -->
      <section class="pane-frame" id="tutor-chat-frame">
        <div class="pane-toolbar">
          <div style="display:flex; align-items:center; gap:7px;">
            <span id="tutor-mascot-slot" class="wise-mascot-chip" data-wise-mascot="idle" data-size="30">${renderWiseOwlSvg('idle', 30)}</span>
            <span style="font-weight:600; font-size:13px;">${cleanText(t('tutor_label'))} (${state.calibration.currentTier}/5)</span>
            <span id="tutor-mascot-label" class="wise-mascot-state-label" data-state="idle">Repos</span>
          </div>
          <div style="display:flex; align-items:center; gap:10px;">
            <label class="apple-switch-label" title="Web">
              <input type="checkbox" id="chk-web-enrich" class="apple-switch" ${state.autoriserWeb ? 'checked' : ''} />
              <span>Web</span>
            </label>
            <button type="button" class="btn-outline btn-sm" id="btn-open-live-board" title="Ouvrir le tableau blanc interactif en direct">
              ${icon('layoutGrid', 13)} Tableau Live
            </button>
            <button type="button" class="btn-accent btn-sm" id="btn-launch-live-call">
              ${icon('waveform', 14)} ${cleanText(t('btn_voice'))}
            </button>
          </div>
        </div>

        <div id="cognitive-phase-strip" class="cognitive-phase-strip" aria-label="Progression cognitive en 4 phases">
          ${renderCognitivePhasePillsHtml(d.messages)}
        </div>

        <div class="prism-bar" role="tablist" aria-label="Mécanisme d'explication">
          ${COGNITIVE_PRISMS.map(p => `
            <button type="button" class="prism-tab ${state.activePrism === p.id ? 'active' : ''}" data-prism="${p.id}" title="${cleanText(p.short)}">
              ${icon(p.iconName, 13)}
              <span>${cleanText(p.label)}</span>
            </button>
          `).join('')}
        </div>

        <div id="chat-messages-box" class="chat-messages">
          ${d.messages.map(m => renderBubble(m)).join('')}
        </div>

        <div class="quick-actions-row">
          <button type="button" class="quick-btn" data-quick-ask="${escapeHtml(t('qa_step_by_step'))}">${cleanText(t('qa_step_by_step'))}</button>
          <button type="button" class="quick-btn" data-quick-ask="${escapeHtml(t('qa_analogy'))}">${cleanText(t('qa_analogy'))}</button>
          <button type="button" class="quick-btn" data-quick-exo="1">${cleanText(t('qa_practice'))} (${state.calibration.currentTier}→5)</button>
        </div>

        <form id="form-tutor-send" class="chat-input-wrap">
          <div class="chat-input-box">
            <textarea id="tutor-textarea" rows="1" placeholder="${escapeHtml(t('chat_placeholder'))}"></textarea>
            <button type="button" class="icon-btn-sm" id="btn-mic-inline" title="${escapeHtml(t('btn_voice'))}">${icon('mic', 15)}</button>
            <button type="submit" class="send-sq-btn" title="${escapeHtml(t('btn_send'))}">${icon('arrowUp', 15)}</button>
          </div>
        </form>
      </section>
    </div>
  `;

  bindStudyEvents(root);
  const chatBoxEl = document.getElementById('chat-messages-box');
  renderMathInElementSafe(chatBoxEl);
  scrollChatBottom();
  await renderStudyCenterTab();
  await hydratePdfFigureSlots(chatBoxEl);
}

function renderCognitivePhasePillsHtml(messages = [], latestText = '') {
  const active = inferConversationPhase(messages, latestText);
  return COGNITIVE_PHASES.map(ph => {
    const cls = ph.index === active.index ? 'active' : (ph.index < active.index ? 'done' : '');
    return `<span class="phase-pill ${cls}" title="${escapeHtml(ph.desc)}">${escapeHtml(ph.shortLabel)}</span>`;
  }).join('');
}

function syncCognitivePhaseStrip(messages = [], latestText = '') {
  const el = document.getElementById('cognitive-phase-strip');
  if (el) el.innerHTML = renderCognitivePhasePillsHtml(messages, latestText);
}

function renderBubble(m) {
  if (m.role === 'eleve') {
    return `<div class="chat-bubble eleve">${cleanText(m.texte_reponse)}</div>`;
  }
  const provMap = {
    cours: 'Document PDF',
    connaissance_generale: 'Médiation cognitive',
    web: 'Document + Web',
    mixte: 'Document + Analogie'
  };
  const cits = m.citations || [];
  const sourcesWeb = m.sources_web || [];
  const schemasWeb = m.schemas_web || [];

  return `
    <div class="chat-bubble tuteur" id="tutor-msg-${m.id}">
      <div class="bubble-meta-row">
        <span class="subtle-badge green">${provMap[m.provenance] || 'Document'}</span>
        <button type="button" class="btn-listen-inline" data-speak-msg="${m.id}" title="Écouter avec voix humaine IA">
          ${icon('volume2', 12)} <span>Écouter</span>
        </button>
      </div>
      <div style="white-space:pre-wrap;">${formatRichText(m.texte_reponse)}</div>
      ${schemasWeb.length ? `
        <div class="web-science-gallery">
          ${schemasWeb.map(sw => `
            <figure class="web-science-card">
              <div class="web-science-card-head">
                <span>${cleanText(sw.source_nom || 'Schéma scientifique')}</span>
                ${sw.source_url ? `<a href="${escapeHtml(sw.source_url)}" target="_blank" rel="noopener" class="btn-outline btn-xs">Source</a>` : ''}
              </div>
              <img src="${escapeHtml(sw.image_url)}" alt="${escapeHtml(sw.titre || 'Schéma scientifique')}" loading="lazy" onerror="this.closest('.web-science-card').remove()" />
              <figcaption><strong>${cleanText(sw.titre)}</strong>${sw.legende ? ` — ${cleanText(sw.legende)}` : ''}</figcaption>
            </figure>
          `).join('')}
        </div>
      ` : ''}
      ${m.question_verification ? `
        <div class="metacog-box">
          <strong>Vérification active :</strong> ${cleanText(m.question_verification)}
        </div>
      ` : ''}
      ${(cits.length || sourcesWeb.length) ? `
        <div>
          ${cits.map(c => `
            <button type="button" class="citation-btn" data-cit-page="${c.page}" data-cit-notion="${c.notion_id || ''}" data-cit-extrait="${cleanText(c.extrait)}" data-cit-msg="tutor-msg-${m.id}" title="Ouvrir cette page du document à gauche">
              ${icon('bookOpen', 12)} Source : PDF p. ${c.page}
            </button>
          `).join('')}
          ${sourcesWeb.map(sw => `
            <a href="${escapeHtml(sw.lien)}" target="_blank" rel="noopener" class="citation-btn">
              ${icon('arrowUpRight', 12)} ${cleanText(sw.titre.slice(0, 28))}
            </a>
          `).join('')}
        </div>
      ` : ''}
    </div>
  `;
}

function formatRichText(txt) {
  const figHtmlBlocks = [];
  const withFigTokens = String(txt || '')
    .replace(/\[TABLEAU_ECRAN\]/gi, '\n\n### Tableau visuel et formalisation\n')
    .replace(/\[FIGURE_PDF\s+page=(\d{1,3})([^\]]*)\]/gi, (_, pgStr, attrs) => {
      const box = {};
      for (const m of String(attrs || '').matchAll(/\b([xywh])=(\d{1,3})/gi)) {
        box[m[1].toLowerCase()] = Number(m[2]);
      }
      const idx = figHtmlBlocks.length;
      figHtmlBlocks.push(`<div class="pdf-extracted-fig-slot" data-pdf-fig-page="${Number(pgStr)}" data-pdf-fig-box='${JSON.stringify(box)}'></div>`);
      return `@@WISE_FIG_${idx}@@`;
    });
  const raw = sanitizeLatexText(stripKeyboardEmojis(withFigTokens));
  const diagramHtmlBlocks = [];
  const withPlaceholders = raw.replace(/```wise-diagram\s*([\s\S]*?)```/gi, (_, jsonBody) => {
    try {
      const parsed = JSON.parse(String(jsonBody || '').trim());
      const svgCard = renderScientificDiagramSvg(parsed);
      if (svgCard) {
        const idx = diagramHtmlBlocks.length;
        diagramHtmlBlocks.push(`<div class="inline-diagram-slot">${svgCard}</div>`);
        return `@@WISE_DIAGRAM_${idx}@@`;
      }
    } catch {
      // Ignore un bloc JSON partiel en streaming
    }
    return '';
  });

  let html = escapeHtml(withPlaceholders)
    .replace(/^###\s+(.+)$/gm, '<div class="chat-heading">$1</div>')
    .replace(/^##\s+(.+)$/gm, '<div class="chat-heading">$1</div>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code style="background:var(--bg-panel); padding:1px 5px; border-radius:4px; border:1px solid var(--border);">$1</code>');

  diagramHtmlBlocks.forEach((blk, idx) => {
    html = html.replace(`@@WISE_DIAGRAM_${idx}@@`, blk);
  });
  figHtmlBlocks.forEach((blk, idx) => {
    html = html.replace(`@@WISE_FIG_${idx}@@`, blk);
  });
  return html;
}

async function hydratePdfFigureSlots(containerEl, specificMsgEl = null, msgObj = null, questionText = '') {
  if (!containerEl || !state.activeCoursData?.has_original_pdf) return;
  const scope = specificMsgEl || containerEl;
  const asksFigure = /(sch[eé]ma|figure|graphique|courbe|croquis|illustration|diagramme|montre.*image|montre.*page)/i.test(String(questionText || ''));
  if (specificMsgEl && asksFigure && !specificMsgEl.querySelector('.pdf-extracted-fig-slot') && !specificMsgEl.querySelector('.board-diagram-card')) {
    const citPage = Number(msgObj?.citations?.[0]?.page || pdfViewer.currentPage || 0);
    if (citPage >= 1) {
      const autoSlot = document.createElement('div');
      autoSlot.className = 'pdf-extracted-fig-slot';
      autoSlot.dataset.pdfFigPage = String(citPage);
      autoSlot.dataset.pdfFigBox = JSON.stringify({ x: 4, y: 10, w: 92, h: 66 });
      const metaRow = specificMsgEl.querySelector('.bubble-meta-row');
      if (metaRow) metaRow.insertAdjacentElement('afterend', autoSlot);
    }
  }

  const slots = [...scope.querySelectorAll('.pdf-extracted-fig-slot:not([data-hydrated])')];
  for (const slot of slots) {
    slot.dataset.hydrated = '1';
    const pageNum = Number(slot.dataset.pdfFigPage) || pdfViewer.currentPage || 1;
    let box = null;
    try { box = JSON.parse(slot.dataset.pdfFigBox || 'null'); } catch { box = null; }
    const captured = await pdfViewer.capturePageFigureDataUrl?.(pageNum, box && Object.keys(box).length ? box : null);
    if (!captured?.dataUrl) continue;
    slot.innerHTML = `
      <figure class="pdf-extracted-fig">
        <div class="pdf-extracted-fig-head">
          <span>Extrait authentique du support PDF • Page ${captured.page}</span>
          <button type="button" class="btn-outline btn-xs" data-jump-pdf-page="${captured.page}">Voir dans le PDF</button>
        </div>
        <img src="${captured.dataUrl}" alt="Figure extraite du document page ${captured.page}" />
        <figcaption>Capture directe recadrée depuis la page ${captured.page} de votre support original.</figcaption>
      </figure>
    `;
  }
}

async function renderStudyCenterTab() {
  const box = document.getElementById('reader-scroll-container');
  const d = state.activeCoursData;
  if (!box || !d) return;

  box.classList.toggle('surface-mode', state.readerTab !== 'cours');

  if (state.readerTab === 'cours') {
    const activeNotion = d.notions.find(n => n.id === state.activeNotionId);
    const startPage = activeNotion?.page_debut || 1;
    state.pdfMountPromise = pdfViewer.mount({
      container: box,
      coursData: d,
      token: state.token,
      initialPage: startPage,
      onPageChange: (cur, tot) => {
        const lbl = document.getElementById('pdf-hud-page-label');
        if (lbl) lbl.textContent = `Page ${cur} / ${tot}`;
        updatePdfScanBannerNotice();
        setWiseMascotState('reading', 'Lecture PDF', 2400);
      }
    });
    await state.pdfMountPromise;
    state.pdfMountPromise = null;
    const lbl = document.getElementById('pdf-hud-page-label');
    if (lbl) lbl.textContent = `Page ${pdfViewer.currentPage} / ${pdfViewer.totalPages}`;
    updatePdfScanBannerNotice();
    return;
  }

  pdfViewer.destroy();

  if (state.readerTab === 'graphe') {
    state.readerTab = 'cours';
    await renderStudyCenterTab();
    return;
  }

  if (state.readerTab === 'visuel') {
    await renderVisualChapterSheetModule(box, d, getStudioCtx(), false);
    return;
  }

  if (state.readerTab === 'dossier') {
    await renderDeepCognitiveDossierModule(box, d, getStudioCtx(), false);
  }
}

// ---------- INTERACTION TUTEUR STREAMING SSE + SYNCHRONISATION DIRECTE SUR LE PDF ----------
async function askNeuroCognitiveTutor(texte, modeVocal = false) {
  const d = state.activeCoursData;
  if (!d) return null;

  setWiseMascotState('thinking', 'Réflexion');
  if (!state.token) {
    state.token = await ensureLocalBearerToken();
  }

  const box = document.getElementById('chat-messages-box');
  let liveWrapper = null;
  let liveTextEl = null;

  if (box) {
    const userDiv = document.createElement('div');
    userDiv.className = 'chat-bubble eleve';
    userDiv.textContent = stripKeyboardEmojis(texte);
    box.appendChild(userDiv);

    liveWrapper = document.createElement('div');
    liveWrapper.id = 'typing-ind';
    liveWrapper.className = 'chat-bubble tuteur';
    const badge = document.createElement('div');
    badge.className = 'ai-status-row';
    badge.innerHTML = '<span class="ai-orbital-dot" aria-hidden="true"></span><span class="ai-status-shimmer">Analyse du support et synthèse en cours…</span>';
    liveTextEl = document.createElement('div');
    liveTextEl.style.whiteSpace = 'pre-wrap';
    liveTextEl.style.color = 'var(--text-muted)';
    liveTextEl.textContent = 'Connexion au tuteur et repérage du passage…';
    liveWrapper.appendChild(badge);
    liveWrapper.appendChild(liveTextEl);
    box.appendChild(liveWrapper);
    scrollChatBottom();
  }

  const activeNotion = d.notions.find(n => n.id === state.activeNotionId) || d.notions[0] || null;
  const prism = COGNITIVE_PRISMS.find(p => p.id === state.activePrism) || COGNITIVE_PRISMS[0];
  const activePhase = inferConversationPhase(d.messages, texte);
  syncCognitivePhaseStrip(d.messages, texte);
  const wantsVision = /sch[eé]ma|figure|image|courbe|graph|tableau|dessin/i.test(texte);
  const imageBase64 = wantsVision ? await pdfViewer.capturePageImageBase64?.(pdfViewer.currentPage).catch(() => null) : null;

  let finalPayload = null;
  let streamedBuffer = '';

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;

    const res = await fetch(`/api/conversations/${d.conversation.id}/stream`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        texte: stripKeyboardEmojis(texte),
        notion_active_id: activeNotion?.id || null,
        page_visible: pdfViewer.currentPage || activeNotion?.page_debut || 1,
        mode_vocal: Boolean(modeVocal),
        prisme_cognitif: state.activePrism,
        prisme_prompt: prism?.prompt || '',
        directive_calibration: buildCognitiveAdaptationDirective(state.calibration, activePhase),
        langue: state.lang,
        image_base64: imageBase64 || null
      })
    });

    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let sseBuffer = '';
    let currentEvent = 'message';

    const handleLine = rawLine => {
      const line = rawLine.trimEnd();
      if (!line) {
        currentEvent = 'message';
        return;
      }
      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim();
        return;
      }
      if (line.startsWith('data:')) {
        const jsonPart = line.slice(5).trim();
        if (!jsonPart) return;
        let dataObj;
        try {
          dataObj = JSON.parse(jsonPart);
        } catch {
          return;
        }
        if (currentEvent === 'delta' && dataObj.text) {
          streamedBuffer += dataObj.text;
          if (liveTextEl) {
            liveTextEl.style.color = 'inherit';
            liveTextEl.textContent = stripKeyboardEmojis(streamedBuffer.replace(/\[TABLEAU_ECRAN\]/gi, '\n\n--- Tableau visuel ---\n'));
            scrollChatBottom();
          }
        } else if (currentEvent === 'done') {
          finalPayload = dataObj;
        }
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
      const lines = sseBuffer.split(/\r?\n/);
      sseBuffer = lines.pop() || '';
      for (const line of lines) handleLine(line);
    }
    if (sseBuffer.trim()) handleLine(sseBuffer);
  } catch {
    // Repli local complet uniquement si le serveur est injoignable
    const fallbackReply = synthesizeAdaptiveLocalReply({
      question: texte,
      prismId: state.activePrism,
      cours: d.cours,
      activeNotion,
      relevantPages: d.cours.pages?.slice(0, 3) || [],
      modeVocal
    });
    finalPayload = {
      message_eleve: { id: Date.now(), role: 'eleve', texte_reponse: stripKeyboardEmojis(texte) },
      message_tuteur: { id: Date.now() + 1, role: 'tuteur', ...fallbackReply }
    };
  }

  document.getElementById('typing-ind')?.remove();
  if (!finalPayload?.message_tuteur) {
    setWiseMascotState('idle', 'Repos');
    return null;
  }

  d.messages.push(finalPayload.message_eleve, finalPayload.message_tuteur);
  const tutorMsg = finalPayload.message_tuteur;
  setWiseMascotState('speaking', 'Explication', 3200);

  if (box) {
    box.insertAdjacentHTML('beforeend', renderBubble(tutorMsg));
    const newEl = document.getElementById(`tutor-msg-${tutorMsg.id}`);
    renderMathInElementSafe(newEl);
    hydratePdfFigureSlots(box, newEl, tutorMsg, texte).then(() => scrollChatBottom());
    scrollChatBottom();
  }

  const cit = Array.isArray(tutorMsg.citations) && tutorMsg.citations.length ? tutorMsg.citations[0] : null;
  syncCognitivePhaseStrip(d.messages);

  if (cit?.page) {
    setTimeout(() => {
      aller_a({
        page: cit.page,
        notionId: cit.notion_id || tutorMsg.notion_principale || activeNotion?.id,
        extrait: cit.extrait || activeNotion?.titre || '',
        force: false
      });
    }, 120);
  }

  return tutorMsg;
}

function scrollChatBottom() {
  const b = document.getElementById('chat-messages-box');
  if (b) b.scrollTop = b.scrollHeight;
}

function updatePdfScanBannerNotice() {
  const banner = document.getElementById('pdf-scan-banner');
  if (!banner) return;
  const shouldShow = state.readerTab === 'cours' && state.activeCoursData?.has_original_pdf && pdfViewer.isPageLowText?.(pdfViewer.currentPage);
  banner.classList.toggle('hidden', !shouldShow);
}

function bindStudyEvents(root) {
  const reader = root.querySelector('#reader-scroll-container');
  const markUserScroll = () => { state.lastUserScrollAt = Date.now(); };
  reader?.addEventListener('wheel', markUserScroll, { passive: true });
  reader?.addEventListener('touchstart', markUserScroll, { passive: true });
  reader?.addEventListener('pointerdown', markUserScroll, { passive: true });
  reader?.addEventListener('keydown', e => {
    if (['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' '].includes(e.key)) {
      markUserScroll();
    }
  });

  root.querySelector('#btn-toggle-notions')?.addEventListener('click', () => {
    state.drawerOpen = !state.drawerOpen;
    renderStudyWorkspace(root);
  });

  root.querySelector('#study-course-select')?.addEventListener('change', e => {
    state.activeCoursId = Number(e.target.value);
    state.activeCoursData = null;
    state.activeNotionId = null;
    loadAndRenderStudy(root);
  });

  root.querySelectorAll('.tree-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const nId = Number(btn.dataset.notionId);
      const n = state.activeCoursData.notions.find(x => x.id === nId);
      state.activeNotionId = nId;
      if (state.readerTab === 'visuel' || state.readerTab === 'dossier') renderStudyCenterTab();
      else aller_a({ notionId: nId, page: n?.page_debut || 1, extrait: n?.titre || '', force: true });
    });
  });

  root.querySelectorAll('[data-stab]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.readerTab = btn.dataset.stab;
      renderStudyWorkspace(root);
    });
  });

  root.querySelector('#pdf-prev-page')?.addEventListener('click', () => pdfViewer.scrollToPage(pdfViewer.currentPage - 1, 'smooth'));
  root.querySelector('#pdf-next-page')?.addEventListener('click', () => pdfViewer.scrollToPage(pdfViewer.currentPage + 1, 'smooth'));
  root.querySelector('#pdf-zoom-in')?.addEventListener('click', async () => {
    const z = await pdfViewer.setZoom(pdfViewer.zoom + 0.15);
    const lbl = document.getElementById('pdf-hud-zoom-label');
    if (lbl) lbl.textContent = `${Math.round(z * 100)}%`;
  });
  root.querySelector('#pdf-zoom-out')?.addEventListener('click', async () => {
    const z = await pdfViewer.setZoom(pdfViewer.zoom - 0.15);
    const lbl = document.getElementById('pdf-hud-zoom-label');
    if (lbl) lbl.textContent = `${Math.round(z * 100)}%`;
  });
  root.querySelector('#pdf-night-toggle')?.addEventListener('click', e => {
    state.pdfNightFilter = !state.pdfNightFilter;
    localStorage.setItem('ap_pdf_night', state.pdfNightFilter ? '1' : '0');
    reader?.classList.toggle('pdf-night-pages', state.pdfNightFilter);
    e.currentTarget.innerHTML = `${icon('sunMoon', 12)} <span>${state.pdfNightFilter ? 'PDF Clair' : 'PDF Nuit'}</span>`;
  });

  root.querySelector('#pdf-search-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const q = root.querySelector('#pdf-search-input')?.value?.trim();
    if (!q || !state.activeCoursData) return;
    try {
      const res = await api(`/api/cours/${state.activeCoursData.cours.id}/rechercher?q=${encodeURIComponent(q)}`);
      if (!res.results?.length) {
        showToast(`Aucun passage trouvé pour « ${q} ».`);
        return;
      }
      const best = res.results[0];
      showToast(`${res.results.length} résultat(s) • Page ${best.page}`);
      await aller_a({ page: best.page, extrait: best.extrait, force: true });
    } catch (err) {
      showToast(err.message);
    }
  });

  root.querySelector('#btn-banner-ocr')?.addEventListener('click', () => {
    root.querySelector('#btn-pdf-ocr-page')?.click();
  });

  root.querySelector('#btn-pdf-ocr-page')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    if (!state.activeCoursData) return;
    const p = pdfViewer.currentPage || 1;
    btn.disabled = true;
    try {
      const b64 = await pdfViewer.capturePageImageBase64?.(p);
      if (!b64) {
        await askNeuroCognitiveTutor(`Explique en détail la page ${p} du document.`, false);
        return;
      }
      showToast(`Analyse Vision OCR de la page ${p}…`);
      const ocrRes = await api(`/api/cours/${state.activeCoursData.cours.id}/ocr-page`, {
        method: 'POST',
        body: JSON.stringify({ page: p, image_base64: b64, langue: state.lang })
      });
      await askNeuroCognitiveTutor(`Voici la lecture Vision de la page ${p} : explique clairement le schéma ou les équations clés.\n${String(ocrRes.texte_vision || '').slice(0, 600)}`, false);
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelectorAll('[data-prism]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activePrism = btn.dataset.prism;
      root.querySelectorAll('.prism-tab').forEach(c => c.classList.toggle('active', c.dataset.prism === state.activePrism));
      const p = COGNITIVE_PRISMS.find(x => x.id === state.activePrism);
      showToast(`Mécanisme : ${p.label}`);
    });
  });

  root.querySelector('#chk-web-enrich')?.addEventListener('change', e => { state.autoriserWeb = e.target.checked; });

  root.querySelectorAll('[data-quick-ask]').forEach(btn => {
    btn.addEventListener('click', () => askNeuroCognitiveTutor(btn.dataset.quickAsk, false));
  });
  root.querySelectorAll('[data-quick-exo]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.view = 'exercices';
      state.exoMode = 'progression';
      renderApp();
    });
  });

  root.querySelector('#btn-open-live-board')?.addEventListener('click', () => {
    liveWhiteboard.ensurePanel({
      renderMathFn: renderMathInElementSafe,
      onNavigatePage: args => aller_a({ page: Number(args?.page) || 1, extrait: args?.excerpt || '', force: true })
    });
    liveWhiteboard.show('Tableau blanc prêt • Trace ou clique Démo projectile');
  });
  root.querySelector('#btn-launch-live-call')?.addEventListener('click', openContinuousVoiceCall);
  root.querySelector('#btn-mic-inline')?.addEventListener('click', openContinuousVoiceCall);

  const chatBox = root.querySelector('#chat-messages-box');
  if (chatBox) {
    let speakingMsgId = null;
    chatBox.onclick = e => {
      const speakBtn = e.target.closest('[data-speak-msg]');
      if (speakBtn) {
        const msgId = Number(speakBtn.dataset.speakMsg);
        const msgObj = state.activeCoursData?.messages?.find(x => Number(x.id) === msgId);
        if (!msgObj) return;
        if (speakingMsgId === msgId) {
          sensory.stopCurrentAudio();
          speakingMsgId = null;
          speakBtn.classList.remove('playing');
          speakBtn.innerHTML = `${icon('volume2', 12)} <span>Écouter</span>`;
          return;
        }
        chatBox.querySelectorAll('[data-speak-msg].playing').forEach(b => {
          b.classList.remove('playing');
          b.innerHTML = `${icon('volume2', 12)} <span>Écouter</span>`;
        });
        speakingMsgId = msgId;
        speakBtn.classList.add('playing');
        speakBtn.innerHTML = `${icon('pause', 12)} <span>Stop</span>`;
        setWiseMascotState('speaking', 'Explication');
        sensory.speakStandalone(msgObj.texte_reponse, {
          onFinished: () => {
            if (speakingMsgId === msgId) speakingMsgId = null;
            setWiseMascotState('idle', 'Repos');
            if (speakBtn.isConnected) {
              speakBtn.classList.remove('playing');
              speakBtn.innerHTML = `${icon('volume2', 12)} <span>Écouter</span>`;
            }
          }
        });
        return;
      }

      const figJump = e.target.closest('[data-jump-pdf-page]');
      if (figJump) {
        aller_a({ page: Number(figJump.dataset.jumpPdfPage) || 1, force: true });
        return;
      }

      const cit = e.target.closest('[data-cit-page]');
      if (cit) {
        aller_a({
          page: Number(cit.dataset.citPage),
          notionId: cit.dataset.citNotion || null,
          extrait: cit.dataset.citExtrait || '',
          force: true
        });
      }
    };
  }

  root.querySelector('#form-tutor-send')?.addEventListener('submit', async e => {
    e.preventDefault();
    const ta = root.querySelector('#tutor-textarea');
    const txt = ta.value.trim();
    if (!txt) return;
    ta.value = '';
    await askNeuroCognitiveTutor(txt, false);
  });

  root.querySelector('#tutor-textarea')?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      root.querySelector('#form-tutor-send')?.requestSubmit();
    }
  });
}

// ================= SESSION VOCALE CONTINUE =================
function populateVoicePicker() {
  const sel = document.getElementById('voice-select-picker');
  if (!sel) return;
  const localVoices = sensory.getRankedFrenchVoices().slice(0, 6);
  const geminiOpts = GEMINI_VOICE_PRESETS.map(
    v => `<option value="${escapeHtml(v.id)}" ${v.id === sensory.preferredVoiceURI ? 'selected' : ''}>${escapeHtml(v.label)}</option>`
  ).join('');
  const localOpts = localVoices.map(
    v => `<option value="${escapeHtml(v.voiceURI)}" ${v.voiceURI === sensory.preferredVoiceURI ? 'selected' : ''}>${escapeHtml(v.name.replace(/Microsoft |Online |\(Natural\)|- French.*/gi, '').trim() || v.name)}</option>`
  ).join('');

  sel.innerHTML = `<optgroup label="Voix Humaines Gemini">${geminiOpts}</optgroup>${localOpts ? `<optgroup label="Voix locales (hors-ligne)">${localOpts}</optgroup>` : ''}`;
  sel.onchange = () => {
    sensory.preferredVoiceURI = sel.value;
    localStorage.setItem('ap_voice_uri', sel.value);
  };
}
if ('speechSynthesis' in window) {
  window.speechSynthesis.onvoiceschanged = populateVoicePicker;
}

let activeGeminiLive = null;

async function openContinuousVoiceCall() {
  const dock = document.getElementById('voice-call-dock');
  dock.classList.remove('hidden');
  populateVoicePicker();

  const canvas = document.getElementById('voice-wave-canvas');
  const titleEl = document.getElementById('voice-state-label');
  const subEl = document.getElementById('voice-live-transcript');

  const onLiveStatus = (st, title, sub) => {
    if (titleEl && title) titleEl.textContent = stripKeyboardEmojis(title);
    if (subEl && sub) subEl.textContent = stripKeyboardEmojis(sub);
    const owlMode = st === 'listening' ? 'listening' : st === 'thinking' ? 'thinking' : st === 'speaking' ? 'speaking' : 'idle';
    setWiseMascotState(owlMode);
  };

  if (activeGeminiLive) {
    activeGeminiLive.close();
    activeGeminiLive = null;
  }

  const liveSession = new GeminiLiveSession();
  const connected = await liveSession.connect({
    token: state.token,
    coursId: state.activeCoursId,
    voice: sensory.preferredVoiceURI || 'Sulafat',
    langue: state.lang,
    pageVisible: pdfViewer.currentPage || 1,
    onStatus: onLiveStatus,
    renderMathFn: renderMathInElementSafe,
    onPointPdf: args => aller_a({ page: Number(args?.page) || 1, extrait: args?.excerpt || '', force: true })
  }).catch(() => false);

  if (connected) {
    activeGeminiLive = liveSession;
    return;
  }

  await sensory.startContinuousSession({
    canvasEl: canvas,
    onStatusChange: onLiveStatus,
    onUtterance: async spokenText => {
      if (state.view !== 'etude') {
        state.view = 'etude';
        await renderApp();
      }
      const tutorMsg = await askNeuroCognitiveTutor(spokenText, true);
      if (tutorMsg) {
        sensory.speakNatural(tutorMsg.texte_reponse);
      } else {
        sensory.listenNextTurn();
      }
    }
  });
}

document.getElementById('btn-voice-ptt')?.addEventListener('click', () => {
  if (activeGeminiLive?.active) {
    activeGeminiLive.clearPlaybackQueue();
    setWiseMascotState('listening', 'Écoute');
    return;
  }
  sensory.interruptAndListen();
});
document.getElementById('btn-voice-mute')?.addEventListener('click', e => {
  const paused = sensory.togglePause();
  e.currentTarget.innerHTML = icon(paused ? 'play' : 'pause', 15);
});
document.getElementById('btn-voice-hangup')?.addEventListener('click', () => {
  if (activeGeminiLive) {
    activeGeminiLive.close();
    activeGeminiLive = null;
  }
  sensory.hangup();
  setWiseMascotState('idle', 'Repos');
  document.getElementById('voice-call-dock')?.classList.add('hidden');
});

// ================= SURLIGNAGE SUR LA COUCHE TEXTE DU PDF =================
let currentSelectionText = '';
document.addEventListener('mouseup', e => {
  const tb = document.getElementById('selection-toolbar');
  if (!tb || tb.contains(e.target)) return;
  const sel = window.getSelection();
  const txt = sel ? sel.toString().trim() : '';
  if (!e.target.closest?.('#reader-scroll-container') || txt.length < 6 || state.readerTab !== 'cours') {
    tb.classList.add('hidden');
    return;
  }
  currentSelectionText = txt.slice(0, 420);
  const rect = sel.getRangeAt(0).getBoundingClientRect();
  tb.style.top = `${Math.max(10, rect.top - 42)}px`;
  tb.style.left = `${Math.max(12, Math.min(window.innerWidth - 440, rect.left))}px`;
  tb.classList.remove('hidden');
});

document.getElementById('selection-toolbar')?.addEventListener('click', async e => {
  const btn = e.target.closest('[data-sel-action]');
  if (!btn || !currentSelectionText) return;
  const act = btn.dataset.selAction;
  document.getElementById('selection-toolbar').classList.add('hidden');
  window.getSelection()?.removeAllRanges();

  if (act === 'expliquer') {
    await askNeuroCognitiveTutor(`Explique ce passage du document : « ${currentSelectionText} »`, false);
  } else if (act === 'feynman') {
    state.activePrism = 'feynman_enfant';
    await askNeuroCognitiveTutor(`Explique ce passage simplement sans jargon : « ${currentSelectionText} »`, false);
  } else if (act === 'note') {
    if (state.activeCoursData) {
      const nRes = await api('/api/notes', {
        method: 'POST',
        body: JSON.stringify({
          cours_id: state.activeCoursData.cours.id,
          notion_id: state.activeNotionId || null,
          titre: `Extrait p.${pdfViewer.currentPage || 1} — ${currentSelectionText.slice(0, 42)}`,
          contenu: `${currentSelectionText}\n\n[Repère : Page ${pdfViewer.currentPage || 1}]`
        })
      });
      if (nRes.note) {
        state.activeCoursData.notes_perso = [nRes.note, ...(state.activeCoursData.notes_perso || [])];
      }
      sensory.playEarcon('success');
      showToast('Extrait enregistré dans Fiches & Dossiers -> Mes notes.');
    }
  } else if (act === 'fiche') {
    state.readerTab = 'visuel';
    renderStudyWorkspace();
  } else if (act === 'dossier') {
    state.readerTab = 'dossier';
    renderStudyWorkspace();
  } else if (act === 'exercice') {
    state.view = 'exercices';
    state.exoMode = 'progression';
    renderApp();
  }
});

// Modules Composition, Planning, Documents et Calibrage déplacés vers composition-studio.js & workspace-studios.js

// ================= MINUTEUR DE CONCENTRATION =================
function syncTimerUI() {
  const m = String(Math.floor(state.timerSeconds / 60)).padStart(2, '0');
  const s = String(state.timerSeconds % 60).padStart(2, '0');
  const el = document.getElementById('global-timer-display');
  if (el) el.textContent = `${m}:${s}`;
  const btn = document.getElementById('btn-timer-toggle');
  if (btn) btn.innerHTML = icon(state.timerRunning ? 'pause' : 'play', 13);
}

document.getElementById('btn-timer-toggle')?.addEventListener('click', () => {
  if (state.timerRunning) {
    clearInterval(state.timerInterval);
    state.timerRunning = false;
  } else {
    state.timerRunning = true;
    state.timerInterval = setInterval(async () => {
      state.timerSeconds -= 1;
      if (state.timerSeconds <= 0) {
        clearInterval(state.timerInterval);
        state.timerRunning = false;
        state.timerSeconds = 25 * 60;
        await api('/api/activite/minutes', { method: 'POST', body: JSON.stringify({ minutes: 25 }) });
        sensory.playEarcon('success');
        await refreshCoreData();
        showToast('Session de 25 minutes enregistrée.');
      }
      syncTimerUI();
    }, 1000);
  }
  syncTimerUI();
});
document.getElementById('btn-timer-reset')?.addEventListener('click', () => {
  clearInterval(state.timerInterval);
  state.timerRunning = false;
  state.timerSeconds = 25 * 60;
  syncTimerUI();
});

// ================= MODALE D'IMPORT PDF =================
let stagedPdf = null;
function openUploadModal() {
  const sel = document.getElementById('select-cours-dossier');
  if (sel) {
    sel.innerHTML = `<option value="auto" ${!state.activeDossierId ? 'selected' : ''}>${cleanText(t('import_subject_auto_opt'))}</option>`
      + state.bibliotheque.dossiers.map(d => `<option value="${d.id}" ${d.id === state.activeDossierId ? 'selected' : ''}>${cleanText(d.nom)}</option>`).join('');
  }
  document.getElementById('upload-progress-box')?.classList.add('hidden');
  document.getElementById('upload-modal')?.classList.remove('hidden');
}
function closeUploadModal() {
  document.getElementById('upload-modal')?.classList.add('hidden');
}

document.getElementById('btn-open-upload')?.addEventListener('click', openUploadModal);
document.getElementById('btn-close-upload')?.addEventListener('click', closeUploadModal);
document.getElementById('btn-cancel-upload')?.addEventListener('click', closeUploadModal);

document.getElementById('input-pdf-file')?.addEventListener('change', e => {
  const f = e.target.files?.[0];
  if (!f) return;
  stagedPdf = f;
  document.getElementById('dropzone-filename').textContent = `${f.name} (${(f.size / 1048576).toFixed(2)} Mo)`;
  const t = document.getElementById('input-cours-titre');
  if (!t.value) t.value = f.name.replace(/\.[^.]+$/, '');
});

document.getElementById('form-upload-cours')?.addEventListener('submit', async e => {
  e.preventDefault();
  if (!stagedPdf) return showToast('Sélectionne un fichier PDF.');
  const btn = document.getElementById('btn-submit-upload');
  const box = document.getElementById('upload-progress-box');
  const txt = document.getElementById('upload-step-text');
  const pctEl = document.getElementById('upload-step-pct');
  const bar = document.getElementById('upload-progress-bar');
  const setP = (p, l) => { box.classList.remove('hidden'); txt.textContent = l; pctEl.textContent = `${p}%`; bar.style.width = `${p}%`; };

  btn.disabled = true;
  try {
    setP(15, 'Lecture du document…');
    const { pages, pdfBase64, imageBase64, scannedImages, audioBase64, mimeType, type } = await extractFilePages(stagedPdf, setP);
    const titre = document.getElementById('input-cours-titre').value.trim();
    const rawDossierVal = document.getElementById('select-cours-dossier').value;
    const dossier_id = rawDossierVal === 'auto' ? 'auto' : Number(rawDossierVal);

    let res;
    if (type === 'audio' && audioBase64) {
      setP(60, 'Transcription et structuration IA du cours audio…');
      res = await api('/api/cours/importer-audio', {
        method: 'POST',
        body: JSON.stringify({ titre, dossier_id, audio_base64: audioBase64, mime_type: mimeType, langue: state.lang })
      });
    } else if (type === 'image' && imageBase64) {
      setP(55, 'Transcription Vision OCR de la photo de cours…');
      res = await api('/api/cours/ocr-image', {
        method: 'POST',
        body: JSON.stringify({ titre, dossier_id, image_base64: imageBase64, langue: state.lang })
      });
    } else {
      let workingPages = pages;
      const totalChars = (workingPages || []).reduce((s, p) => s + String(p.text || '').replace(/\s+/g, '').length, 0);
      const scanList = Array.isArray(scannedImages) && scannedImages.length ? scannedImages : (imageBase64 ? [{ page: 1, image_base64: imageBase64 }] : []);
      if (totalChars < 25 && scanList.length) {
        setP(58, `PDF scanné sans texte : préparation OCR sur ${scanList.length} page(s)…`);
        workingPages = workingPages.map(p => ({
          page: p.page,
          text: p.text || `Document scanné : ${titre} (Page ${p.page} — analyse Vision OCR en cours)`
        }));
      }
      setP(68, 'Analyse de la matière et des chapitres…');
      res = await api('/api/cours', {
        method: 'POST',
        body: JSON.stringify({ titre, dossier_id, type_fichier: type, pages_extraites: workingPages, pdf_base64: pdfBase64 })
      });
      if (totalChars < 25 && scanList.length && res?.cours_id) {
        for (let k = 0; k < scanList.length; k += 1) {
          const item = scanList[k];
          setP(72 + Math.round(((k + 1) / scanList.length) * 20), `Transcription Vision OCR page ${item.page}/${scanList.length}…`);
          await api(`/api/cours/${res.cours_id}/ocr-page`, {
            method: 'POST',
            body: JSON.stringify({ page: item.page, image_base64: item.image_base64, langue: state.lang })
          }).catch(() => {});
        }
      }
    }

    if (res.matiere_detectee && rawDossierVal === 'auto') {
      showToast(`Matière détectée automatiquement : ${res.matiere_detectee}`);
    }
    if (res.dossier_id) state.activeDossierId = res.dossier_id;
    if (!res.doublon && type !== 'image' && type !== 'audio') {
      for (let i = 0; i < 25; i++) {
        await new Promise(r => setTimeout(r, 700));
        const et = await api(`/api/cours/${res.cours_id}/etat`);
        setP(et.progression || 85, 'Préparation des fiches et cartes…');
        if (et.statut === 'pret') break;
      }
    }
    state.activeCoursId = res.cours_id;
    state.activeCoursData = null;
    stagedPdf = null;
    closeUploadModal();
    sensory.playEarcon('success');
    await refreshCoreData();
    state.view = 'etude';
    state.readerTab = 'cours';
    await renderApp();
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
  }
});

// ================= CONTRÔLES GLOBAUX =================
document.querySelectorAll('[data-nav]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.view = btn.dataset.nav;
    renderApp();
  });
});

function populateLanguagePickers() {
  const topSel = document.getElementById('topbar-lang-select');
  if (topSel) {
    topSel.innerHTML = SUPPORTED_LANGUAGES.map(
      l => `<option value="${escapeHtml(l.code)}" ${l.code === state.lang ? 'selected' : ''}>${cleanText(l.label)}</option>`
    ).join('');
  }
}

async function applyUILanguage(code, persistRemote = false) {
  state.lang = setActiveLanguage(code);
  const meta = applyDocumentLanguage(state.lang);
  sensory.setLanguage(meta.bcp47);

  populateLanguagePickers();
  const topSel = document.getElementById('topbar-lang-select');
  if (topSel) topSel.value = state.lang;

  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n;
    if (key) el.textContent = t(key, el.textContent);
  });

  const lblSlot = document.getElementById('lbl-sound-slot');
  if (lblSlot) lblSlot.textContent = sensory.soundEnabled ? t('sound_on') : t('sound_muted');
  applyTheme(document.documentElement.dataset.theme || 'light');

  if (persistRemote) {
    api('/api/utilisateur/langue', {
      method: 'POST',
      body: JSON.stringify({ langue: state.lang })
    }).catch(() => {});
  }
}

function applyTheme(themeName) {
  const normalized = themeName === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = normalized;
  localStorage.setItem('ap_theme', normalized);

  const sideThemeBtn = document.getElementById('btn-theme-toggle');
  if (sideThemeBtn) {
    sideThemeBtn.innerHTML = `<span data-icon="sunMoon">${icon('sunMoon', 15)}</span><span>${cleanText(normalized === 'dark' ? t('theme_day') : t('theme_night'))}</span>`;
  }
}

function toggleTheme() {
  const cur = document.documentElement.dataset.theme;
  applyTheme(cur === 'light' ? 'dark' : 'light');
}

document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleTheme);
document.getElementById('btn-mobile-theme')?.addEventListener('click', toggleTheme);
document.getElementById('btn-mobile-upload')?.addEventListener('click', openUploadModal);
document.getElementById('btn-open-cmdk')?.addEventListener('click', openCommandPalette);
document.getElementById('topbar-lang-select')?.addEventListener('change', async e => {
  await applyUILanguage(e.target.value, true);
  await renderApp();
});

document.getElementById('btn-sound-toggle')?.addEventListener('click', () => {
  sensory.soundEnabled = !sensory.soundEnabled;
  const icoSlot = document.getElementById('ico-sound-slot');
  const lblSlot = document.getElementById('lbl-sound-slot');
  if (icoSlot) icoSlot.innerHTML = icon(sensory.soundEnabled ? 'volume2' : 'volumeX', 15);
  if (lblSlot) lblSlot.textContent = sensory.soundEnabled ? t('sound_on') : t('sound_muted');
});

document.addEventListener('pointerdown', e => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const btn = e.target.closest('.btn-primary, .btn-accent, .btn-outline, .btn-sidebar-action, .citation-btn, .quick-btn, .send-sq-btn, .nav-item, .seg-item, .btn-listen-inline');
  if (!btn || btn.disabled) return;
  const rect = btn.getBoundingClientRect();
  const wave = document.createElement('span');
  wave.className = 'btn-ripple-wave';
  wave.style.left = `${(e.clientX || rect.left + rect.width / 2) - rect.left}px`;
  wave.style.top = `${(e.clientY || rect.top + rect.height / 2) - rect.top}px`;
  btn.appendChild(wave);
  wave.addEventListener('animationend', () => wave.remove(), { once: true });
  setTimeout(() => { if (wave.isConnected) wave.remove(); }, 500);
});

async function executeResetAllCourses() {
  await api('/api/espace/reinitialiser-cours', { method: 'POST' });
  state.activeCoursId = null;
  state.activeCoursData = null;
  state.activeDossierId = null;
  state.activeNotionId = null;
  state.visualSheetsCache = {};
  state.deepDossiersCache = {};
  state.exerciseLaddersCache = {};
  state.confirmResetAll = false;
  await refreshCoreData();
  setWiseMascotState('idle', 'Repos');
  showToast('Tous les cours ont été supprimés. Tu peux importer de nouveaux documents.');
  await renderApp();
}

function getOnboardingCtx() {
  return {
    state,
    api,
    escapeHtml,
    applyUILanguage,
    applyTheme,
    populateVoicePicker,
    syncTopbarCalibrationBadge,
    showToast,
    openUploadModal,
    refreshCoreData,
    renderApp
  };
}

sensory.setSpeechFetcher(({ text, voice, lang }) =>
  api('/api/voix/synthese', {
    method: 'POST',
    body: JSON.stringify({ texte: text, voix: voice, langue: lang })
  })
);
hydrateStaticIcons();
populateVoicePicker();
applyUILanguage(state.lang, false);
applyTheme(localStorage.getItem('ap_theme') || 'light');
initUiPolish();
initCommandPalette(getStudioCtxExtra());
renderApp().then(() => {
  openOnboardingWizard(getOnboardingCtx(), { force: false });
});
