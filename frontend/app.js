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
import { pdfViewer, loadPdfJsLib } from './pdf-viewer.js';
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
  quizFormat: 'mixte',
  quizHints: {},
  exerciseLaddersCache: {},
  unlockedEchelon: 1,
  exoDrafts: {},
  exoFeedback: {},
  brainSnapshot: null,
  bibQuery: '',
  confirmResetAll: false,
  userPrefs: loadUserOnboardingPrefs(),
  planningExams: [],
  selectedGradedId: null,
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

  syncTopbarCalibrationBadge();
}

document.getElementById('btn-topbar-palier')?.addEventListener('click', () => {
  state.view = 'cognitif';
  renderApp();
});

document.addEventListener('click', e => {
  if (e.target.closest('button')) sensory.playEarcon('tap');
});

// ================= EXTRACTION PDF / IMAGE OCR À L'IMPORT =================
async function fileToBase64NoHeader(file) {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return { buf, b64: btoa(binary) };
}

async function extractFilePages(file, onProgress) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (['mp3', 'wav', 'm4a', 'ogg', 'webm', 'aac'].includes(ext) || file.type?.startsWith('audio/')) {
    if (file.size > 18 * 1024 * 1024) {
      throw new Error('Fichier audio trop volumineux (limite 18 Mo).');
    }
    if (onProgress) onProgress(35, 'Préparation de la bande audio…');
    const { b64 } = await fileToBase64NoHeader(file);
    const mimeMap = { mp3: 'audio/mp3', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', webm: 'audio/webm', aac: 'audio/aac' };
    return { pages: [], audioBase64: b64, mimeType: file.type || mimeMap[ext] || 'audio/mp3', pdfBase64: null, type: 'audio' };
  }
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
    const { b64 } = await fileToBase64NoHeader(file);
    return { pages: [], imageBase64: b64, pdfBase64: null, type: 'image' };
  }
  if (ext === 'txt' || ext === 'md') {
    const txt = await file.text();
    const parts = txt.split(/\f|\n{4,}/).filter(Boolean);
    const pages = (parts.length ? parts : [txt]).slice(0, 200).map((t, idx) => ({ page: idx + 1, text: t }));
    return { pages, pdfBase64: null, type: ext };
  }

  const { buf, b64: pdfBase64 } = await fileToBase64NoHeader(file);

  const pdfjs = await loadPdfJsLib();
  if (pdfjs) {
    const pdf = await pdfjs.getDocument({ data: buf.slice(0) }).promise;
    const maxPages = Math.min(pdf.numPages, 200);
    const pages = [];
    for (let p = 1; p <= maxPages; p++) {
      if (onProgress) onProgress(Math.round(15 + (p / maxPages) * 45), `Lecture : page ${p} / ${maxPages}`);
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      let lastY = null;
      let pageText = '';
      for (const item of content.items) {
        const y = item.transform ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) pageText += '\n';
        else if (pageText && !pageText.endsWith(' ') && !pageText.endsWith('\n')) pageText += ' ';
        pageText += item.str || '';
        lastY = y;
      }
      pages.push({ page: p, text: pageText.trim() });
    }

    // Si PDF scanné sans couche texte, capture jusqu'à 5 pages pour OCR Vision automatique
    const totalChars = pages.reduce((s, x) => s + x.text.replace(/\s+/g, '').length, 0);
    const scannedImages = [];
    if (totalChars < 35 && pdf.numPages >= 1) {
      const scanCap = Math.min(5, pdf.numPages);
      for (let sp = 1; sp <= scanCap; sp += 1) {
        if (onProgress) onProgress(52 + Math.round((sp / scanCap) * 14), `PDF scanné : capture OCR page ${sp}/${scanCap}…`);
        const pObj = await pdf.getPage(sp);
        const vp = pObj.getViewport({ scale: 1.4 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        const ctx = canvas.getContext('2d');
        await pObj.render({ canvasContext: ctx, viewport: vp }).promise;
        const imgB64 = canvas.toDataURL('image/jpeg', 0.8).split(',')[1] || null;
        if (imgB64) scannedImages.push({ page: sp, image_base64: imgB64 });
      }
    }

    return {
      pages,
      pdfBase64,
      imageBase64: scannedImages[0]?.image_base64 || null,
      scannedImages,
      type: 'pdf'
    };
  }
  throw new Error('Module PDF indisponible, réessaie dans un instant.');
}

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

async function renderApp() {
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.nav === state.view);
  });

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
  else if (state.view === 'composition') await loadAndRenderComposition(root);
  else if (state.view === 'planning') await renderEditablePlanning(root);
  else if (state.view === 'bibliotheque') renderBibliotheque(root);
  else if (state.view === 'cognitif') await renderCognitiveAndSettings(root);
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
  const prenom = a.utilisateur?.prenom || 'Charles';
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
            ${br ? ` • Préparation : ${br.readiness_score}%` : ''}
          </div>
        </div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          ${br?.open_errors_count ? `<button type="button" class="btn-outline btn-sm" id="home-goto-errors">${icon('alertTriangle', 13)} ${br.open_errors_count} erreur(s) à corriger</button>` : ''}
          <button type="button" class="btn-primary btn-sm" id="home-goto-study" data-goal-view="${escapeHtml(goalView)}">${icon('bookOpen', 13)} ${cleanText(goalLabel)}</button>
        </div>
      </section>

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
  renderMathInElementSafe(document.getElementById('chat-messages-box'));
  scrollChatBottom();
  await renderStudyCenterTab();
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

  return `
    <div class="chat-bubble tuteur" id="tutor-msg-${m.id}">
      <div class="bubble-meta-row">
        <span class="subtle-badge green">${provMap[m.provenance] || 'Document'}</span>
        <button type="button" class="btn-listen-inline" data-speak-msg="${m.id}" title="Écouter avec voix humaine IA">
          ${icon('volume2', 12)} <span>Écouter</span>
        </button>
      </div>
      <div style="white-space:pre-wrap;">${formatRichText(m.texte_reponse)}</div>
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
  const normalizedBoard = String(txt || '').replace(/\[TABLEAU_ECRAN\]/gi, '\n\n### Tableau visuel et formalisation\n');
  const raw = sanitizeLatexText(stripKeyboardEmojis(normalizedBoard));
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
  return html;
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
    badge.style.marginBottom = '6px';
    badge.innerHTML = '<span class="subtle-badge">Analyse en direct…</span>';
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

async function openContinuousVoiceCall() {
  const dock = document.getElementById('voice-call-dock');
  dock.classList.remove('hidden');
  populateVoicePicker();

  const canvas = document.getElementById('voice-wave-canvas');
  const titleEl = document.getElementById('voice-state-label');
  const subEl = document.getElementById('voice-live-transcript');

  await sensory.startContinuousSession({
    canvasEl: canvas,
    onStatusChange: (st, title, sub) => {
      if (titleEl && title) titleEl.textContent = stripKeyboardEmojis(title);
      if (subEl && sub) subEl.textContent = stripKeyboardEmojis(sub);
      const owlMode = st === 'listening' ? 'listening' : st === 'thinking' ? 'thinking' : st === 'speaking' ? 'speaking' : 'idle';
      setWiseMascotState(owlMode);
    },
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

document.getElementById('btn-voice-ptt')?.addEventListener('click', () => sensory.interruptAndListen());
document.getElementById('btn-voice-mute')?.addEventListener('click', e => {
  const paused = sensory.togglePause();
  e.currentTarget.innerHTML = icon(paused ? 'play' : 'pause', 15);
});
document.getElementById('btn-voice-hangup')?.addEventListener('click', () => {
  sensory.hangup();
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

// ================= 5. COMPOSITION CHRONOMÉTRÉE (1H À 4H) + ANNALES EN LIGNE + TABLEAU HUMAIN =================
async function loadAndRenderComposition(root) {
  const targetCourseId = state.activeCoursId || state.bibliotheque.cours[0]?.id || null;
  const [data, protRes, courseDetails] = await Promise.all([
    api('/api/compositions'),
    state.apcPrototypes ? Promise.resolve({ prototypes: state.apcPrototypes }) : api('/api/epreuves/prototypes').catch(() => ({ prototypes: [] })),
    targetCourseId ? api(`/api/cours/${targetCourseId}`).catch(() => null) : Promise.resolve(null)
  ]);
  state.compositionsData = data;
  state.apcPrototypes = protRes.prototypes || [];
  state.examNotionsList = Array.isArray(courseDetails?.notions) ? courseDetails.notions : [];
  state.serverClockOffsetMs = data.heure_serveur - Date.now();
  const ongoing = data.compositions.find(c => c.statut === 'en_cours' || c.statut === 'a_rendre');
  if (ongoing) state.activeComp = ongoing;
  renderCompositionStudio(root);
}

async function requestStepByStepCorrectionForExam(examId, root) {
  showToast('Construction du corrigé Tableau Humain étape par étape et schémas…');
  const res = await api(`/api/epreuves/${examId}/corrige-detaille`, {
    method: 'POST',
    body: JSON.stringify({ langue: state.lang })
  });
  state.activeBoardExamId = Number(examId);
  state.activeBoardCorrige = res.corrige;
  renderCompositionStudio(root);
  const boardEl = root.querySelector('#human-board-container');
  boardEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderCompositionStudio(root) {
  clearInterval(state.compInterval);
  const { epreuves, compositions } = state.compositionsData;
  const active = state.activeComp;
  const gradedList = compositions.filter(c => c.statut === 'corrigee');
  const shownGraded = (state.selectedGradedId && gradedList.find(c => c.id === state.selectedGradedId)) || gradedList[0] || null;

  if (active && (active.statut === 'en_cours' || active.statut === 'a_rendre')) {
    const savedLocal = localStorage.getItem(`wise_exam_draft_${active.id}`);
    const draftVal = state.examDrafts[active.id] ?? (savedLocal !== null ? savedLocal : (active.copie_texte ?? ''));
    const countWords = txt => (txt.trim() ? txt.trim().split(/\s+/).length : 0);
    const activeEpObj = epreuves.find(e => e.id === active.epreuve_id);

    root.innerHTML = `
      <div class="page-wrap">
        <div class="exam-bar">
          <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
            <div id="comp-clock" class="exam-clock">04:00:00</div>
            <span class="subtle-badge amber">Conditions d'examen</span>
            <span class="subtle-badge blue">${cleanText(active.titre_epreuve)}</span>
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            <span id="exam-word-count" class="subtle-badge">${countWords(draftVal)} mot(s)</span>
            <button type="button" class="btn-primary" id="btn-submit-exam-top">Remettre la copie</button>
          </div>
        </div>

        <div class="bento-grid-2">
          <div class="card">
            <div class="section-label">
              <span>Énoncé de l'épreuve</span>
              <div style="display:flex; gap:4px; align-items:center;">
                <button type="button" class="btn-outline btn-xs" id="exam-zoom-out">${icon('minus', 12)}</button>
                <span style="font-variant-numeric:tabular-nums;">${state.examZoom}%</span>
                <button type="button" class="btn-outline btn-xs" id="exam-zoom-in">${icon('plus', 12)}</button>
              </div>
            </div>
            ${activeEpObj?.schema_diagram ? renderScientificDiagramSvg(activeEpObj.schema_diagram) : ''}
            <div id="exam-enonce-body" style="font-size:${state.examZoom}%; line-height:1.75; white-space:pre-wrap;">${cleanText(sanitizeLatexText(active.enonce))}</div>
          </div>

          <div class="card">
            <div class="section-label">
              <span>Rédaction & remise de la copie</span>
              <span id="exam-draft-saved-lbl" class="subtle-badge">Brouillon auto-sauvé</span>
            </div>
            <textarea id="exam-live-answer" class="exam-answer-pad" rows="13" placeholder="Rédige clairement tes réponses exercice par exercice (données, formule, raisonnement, unités) ou joins une photo de ta feuille manuscrite…">${escapeHtml(draftVal)}</textarea>

            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
              <label class="btn-outline btn-sm" style="cursor:pointer;">
                ${icon('camera', 14)} Joindre un scan / photo manuscrite (OCR Vision)
                <input type="file" id="input-copy-photo" accept="image/*" capture="environment" style="display:none;" />
              </label>
              <span id="copy-photo-status" style="font-size:12px; color:var(--green);">${state.stagedCopyImage ? 'Image jointe (analyse Vision prête)' : ''}</span>
            </div>
          </div>
        </div>
      </div>
    `;

    renderMathInElementSafe(root.querySelector('#exam-enonce-body'));

    const answerTa = root.querySelector('#exam-live-answer');
    const wcBadge = root.querySelector('#exam-word-count');
    let draftTimer = null;
    answerTa?.addEventListener('input', () => {
      state.examDrafts[active.id] = answerTa.value;
      try { localStorage.setItem(`wise_exam_draft_${active.id}`, answerTa.value); } catch {}
      if (wcBadge) wcBadge.textContent = `${countWords(answerTa.value)} mot(s)`;
      clearTimeout(draftTimer);
      draftTimer = setTimeout(() => {
        api(`/api/compositions/${active.id}/brouillon`, {
          method: 'POST',
          body: JSON.stringify({ copie_texte: answerTa.value })
        }).catch(() => {});
      }, 900);
    });

    const tick = () => {
      const rem = Math.max(0, Math.floor((active.fin_prevue_ms - (Date.now() + state.serverClockOffsetMs)) / 1000));
      const h = String(Math.floor(rem / 3600)).padStart(2, '0');
      const m = String(Math.floor((rem % 3600) / 60)).padStart(2, '0');
      const s = String(rem % 60).padStart(2, '0');
      const el = document.getElementById('comp-clock');
      if (el) el.textContent = `${h}:${m}:${s}`;
    };
    tick();
    state.compInterval = setInterval(tick, 1000);

    root.querySelector('#exam-zoom-in')?.addEventListener('click', () => {
      state.examZoom = Math.min(135, state.examZoom + 10);
      const bodyEl = root.querySelector('#exam-enonce-body');
      if (bodyEl) bodyEl.style.fontSize = `${state.examZoom}%`;
    });
    root.querySelector('#exam-zoom-out')?.addEventListener('click', () => {
      state.examZoom = Math.max(80, state.examZoom - 10);
      const bodyEl = root.querySelector('#exam-enonce-body');
      if (bodyEl) bodyEl.style.fontSize = `${state.examZoom}%`;
    });
    root.querySelector('#input-copy-photo')?.addEventListener('change', e => {
      const f = e.target.files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        state.stagedCopyImage = reader.result;
        document.getElementById('copy-photo-status').textContent = `Joint : ${f.name} (sera lu par Gemini Vision)`;
      };
      reader.readAsDataURL(f);
    });

    root.querySelector('#btn-submit-exam-top')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const copie_texte = root.querySelector('#exam-live-answer').value.trim();
      if (copie_texte.length < 10 && !state.stagedCopyImage) {
        showToast('Rédige la copie ou joins une image avant la remise.');
        return;
      }
      btn.disabled = true;
      btn.textContent = state.stagedCopyImage ? 'Lecture Vision & Correction…' : 'Correction stricte…';

      let correction_navigateur = null;
      if (copie_texte.length >= 20 || state.stagedCopyImage) {
        try {
          const gem = await callGeminiFromBrowser({
            systemInstruction: `Évalue STRICTEMENT et honnêtement cette copie sur 20 selon le barème officiel ou 3 critères (Pertinence /8, Exactitude scientifique /8, Clarté & Unités /4). ${state.stagedCopyImage ? 'Lis d’abord la copie manuscrite sur la photo jointe.' : ''} Si la copie est du charabia clavier ou hors-sujet, mets 0/20. Utilise du LaTeX propre ($...$) sans emoji.\n${buildLanguageDirective(state.lang)}`,
            userPrompt: `SUJET :\n${active.enonce}\n\nCOPIE ÉCRITE :\n${copie_texte || '[Voir photo manuscrite jointe]'}`,
            imageBase64: state.stagedCopyImage || null,
            jsonSchema: {
              type: 'OBJECT',
              properties: {
                note_sur_20: { type: 'NUMBER' },
                transcription_extrait: { type: 'STRING' },
                bareme: { type: 'ARRAY', items: { type: 'STRING' } },
                points_forts: { type: 'ARRAY', items: { type: 'STRING' } },
                erreurs_types: { type: 'ARRAY', items: { type: 'STRING' } },
                conseils: { type: 'ARRAY', items: { type: 'STRING' } }
              },
              required: ['note_sur_20', 'bareme', 'points_forts', 'erreurs_types', 'conseils']
            }
          });
          correction_navigateur = gem.data;
        } catch {}
      }

      const graded = await api(`/api/compositions/${active.id}/rendre`, {
        method: 'POST',
        body: JSON.stringify({
          copie_texte: copie_texte || '',
          copie_image_dataurl: state.stagedCopyImage,
          correction_navigateur,
          langue: state.lang
        })
      });
      delete state.examDrafts[active.id];
      localStorage.removeItem(`wise_exam_draft_${active.id}`);
      state.activeComp = null;
      state.stagedCopyImage = null;
      state.selectedGradedId = graded.composition?.id || null;
      if (graded.composition?.corrige_detaille) {
        state.activeBoardCorrige = graded.composition.corrige_detaille;
        state.activeBoardExamId = graded.composition.epreuve_id;
      }
      sensory.playEarcon('success');
      await refreshCoreData();
      await loadAndRenderComposition(root);
    });
    return;
  }

  const protos = state.apcPrototypes || [];
  const prefProtoId = state.userPrefs?.protoId || '';
  const selectedProto = protos.find(p => p.id === prefProtoId) || protos[0] || null;
  const previewEp = state.generatedPreviewExam;
  const activeCourse = state.bibliotheque.cours.find(c => c.id === state.activeCoursId) || state.bibliotheque.cours[0] || null;
  const notionsList = state.examNotionsList || [];

  root.innerHTML = `
    <div class="page-wrap">
      <!-- 1. LANCER UNE COMPOSITION OU ENVOYER MON ÉPREUVE -->
      <section class="card" style="margin-bottom:18px;">
        <div class="section-label">
          <span>${icon('clock', 13)} ${cleanText(t('exam_realtime'))}</span>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <label class="btn-outline btn-xs" style="cursor:pointer;" title="PDF, Texte ou Photo d'épreuve papier">
              ${icon('uploadCloud', 12)} Envoyer mon épreuve (PDF / Photo)
              <input type="file" id="comp-import-pdf" accept=".pdf,.txt,.png,.jpg,.jpeg,.webp,image/*" style="display:none;" />
            </label>
            <button type="button" class="btn-outline btn-xs" id="btn-toggle-manual-exam">${icon('fileText', 12)} Coller texte / URL</button>
          </div>
        </div>

        ${state.showManualExamForm ? `
          <div id="manual-exam-panel" style="margin-bottom:14px; padding:12px 14px; border-radius:10px; background:var(--bg-muted); border:1px solid var(--border-strong);">
            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
              <input type="text" id="inp-manual-url" placeholder="Ou coller l'URL d'une annale en ligne (https://...)" style="flex:2; min-width:220px; padding:7px 10px; border-radius:8px; border:1px solid var(--border-strong); background:var(--bg-input); font-size:12.5px;" />
              <button type="button" class="btn-outline btn-sm" id="btn-import-exam-url">Importer l'URL</button>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
              <input type="text" id="inp-manual-titre" placeholder="Titre de ton épreuve (ex: Devoir Chimie L2)" style="flex:2; min-width:200px; padding:7px 10px; border-radius:8px; border:1px solid var(--border-strong); background:var(--bg-input); font-size:12.5px;" />
              <input type="text" id="inp-manual-matiere" placeholder="Matière" value="${cleanText(activeCourse?.matiere_detectee || 'Physique')}" style="flex:1; min-width:120px; padding:7px 10px; border-radius:8px; border:1px solid var(--border-strong); background:var(--bg-input); font-size:12.5px;" />
            </div>
            <textarea id="inp-manual-enonce" rows="4" placeholder="Colle ici l'énoncé complet de ton épreuve, TD ou concours..." style="width:100%; padding:9px 11px; border-radius:8px; border:1px solid var(--border-strong); background:var(--bg-input); font-size:13px; margin-bottom:8px;"></textarea>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn-primary btn-sm" id="btn-save-manual-explain">Enregistrer &amp; Corriger étape par étape</button>
              <button type="button" class="btn-outline btn-sm" id="btn-save-manual-compose">Enregistrer pour composer</button>
            </div>
          </div>
        ` : ''}

        <form id="form-launch-4h" style="display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap;">
          <label class="field" style="flex:2; min-width:220px;">
            <span>Épreuve disponible</span>
            <select id="sel-epreuve">
              ${epreuves.map(ep => `<option value="${ep.id}" ${previewEp?.id === ep.id ? 'selected' : ''}>${cleanText(ep.matiere)} — ${cleanText(ep.titre)}</option>`).join('')}
            </select>
          </label>
          <label class="field" style="flex:1; min-width:150px;">
            <span>Durée</span>
            <select id="sel-duree">
              <option value="240" selected>4 heures (04:00:00)</option>
              <option value="180">3 heures (03:00:00)</option>
              <option value="120">2 heures (02:00:00)</option>
              <option value="60">1 heure (01:00:00)</option>
              <option value="20">20 min (Contrôle rapide)</option>
            </select>
          </label>
          <button type="submit" class="btn-primary">${icon('play', 13)} ${cleanText(t('exam_start'))}</button>
          <button type="button" class="btn-accent" id="btn-explain-selected-exam">${icon('sparkles', 13)} Corriger &amp; Expliquer étape par étape</button>
        </form>

        <!-- 2. GÉNÉRATEUR NORMÉ MULTI-SYSTÈMES AVEC AUDIT DE CONFORMITÉ -->
        ${protos.length && state.bibliotheque.cours.length ? `
          <div style="margin-top:16px; padding-top:14px; border-top:1px solid var(--border);">
            <div style="font-size:12.5px; font-weight:600; color:var(--text-main); margin-bottom:8px;">
              ${icon('sparkles', 13)} Générateur d'Épreuves Conformes aux Programmes (APC, GCE, Université LMD, Domaines libres)
            </div>
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              <select id="sel-apc-proto" class="field" style="flex:2; min-width:240px; padding:7px 10px; border-radius:8px; background:var(--bg-input); border:1px solid var(--border-strong); font-size:12px;">
                ${protos.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === selectedProto?.id ? 'selected' : ''}>${cleanText(p.code_officiel)} — ${cleanText(p.titre)}</option>`).join('')}
              </select>
              <input type="text" id="inp-apc-niveau" placeholder="Classe / Filière (ex: Tle D, L2)" value="${cleanText(state.accueil?.utilisateur?.niveau || state.sante?.niveau || '')}" style="flex:1; min-width:130px; padding:7px 10px; border-radius:8px; background:var(--bg-input); border:1px solid var(--border-strong); font-size:12px;" />
              <select id="sel-apc-ciblage" style="flex:1; min-width:165px; padding:7px 10px; border-radius:8px; background:var(--bg-input); border:1px solid var(--border-strong); font-size:12px;">
                <option value="faibles">Cibler mes notions fragiles (Cerveau)</option>
                <option value="tout">Tout le cours (hors sommaire)</option>
                ${notionsList.length ? '<option value="chapitres">Chapitre spécifique</option>' : ''}
              </select>
              ${notionsList.length ? `
                <select id="sel-apc-chapter" class="hidden" style="flex:1; min-width:180px; padding:7px 10px; border-radius:8px; background:var(--bg-input); border:1px solid var(--border-strong); font-size:12px;">
                  ${notionsList.map(n => `<option value="${n.id}">${cleanText(n.titre)} (p.${n.page_debut})</option>`).join('')}
                </select>
              ` : ''}
              <button type="button" class="btn-accent btn-sm" id="btn-gen-apc-epreuve">${icon('sparkles', 13)} Générer &amp; Auditer 20/20</button>
            </div>
            <div id="apc-proto-preview" class="apc-proto-preview">
              ${selectedProto ? `
                <strong>${cleanText(selectedProto.ministere)}</strong> (${cleanText(selectedProto.cycle)} • ${selectedProto.duree_recommandee_min} min)
                <ul style="margin:5px 0 0; padding-left:18px; color:var(--text-muted);">
                  ${selectedProto.structure_officielle.map(s => `<li><strong>${cleanText(s.partie)}</strong> : ${cleanText(s.detail)}</li>`).join('')}
                </ul>
              ` : ''}
            </div>
          </div>
        ` : ''}
      </section>

      <!-- 3. RECHERCHE D'ÉPREUVES OFFICIELLES & ANNALES EN LIGNE -->
      <section class="card" style="margin-bottom:18px;">
        <div class="section-label">
          <span>${icon('compass', 13)} Trouver de vraies épreuves officielles &amp; corrigés professionnels en ligne (BEPC, Probatoire, Bac, LMD, GCE)</span>
        </div>
        <div style="display:flex; gap:8px; align-items:flex-end; flex-wrap:wrap;">
          <label class="field" style="flex:1; min-width:140px;">
            <span>Matière</span>
            <input type="text" id="inp-online-matiere" value="${cleanText(activeCourse?.matiere_detectee || 'Physique')}" />
          </label>
          <label class="field" style="flex:1; min-width:140px;">
            <span>Niveau / Examen</span>
            <input type="text" id="inp-online-niveau" value="Terminale C/D / Licence" />
          </label>
          <label class="field" style="flex:1.4; min-width:180px;">
            <span>Thème ou chapitre (optionnel)</span>
            <input type="text" id="inp-online-theme" placeholder="Ex: Force de Lorentz, Cinématique, Thermodynamique…" />
          </label>
          <button type="button" class="btn-outline" id="btn-search-online-exams">${icon('search', 13)} Chercher annales en ligne</button>
        </div>

        ${state.onlineExamResults.length ? `
          <div class="online-exam-grid">
            ${state.onlineExamResults.map((ex, idx) => `
              <div class="online-exam-card">
                <div>
                  <div style="display:flex; justify-content:space-between; gap:6px; align-items:center; flex-wrap:wrap; margin-bottom:4px;">
                    <span class="subtle-badge blue">${cleanText(ex.source_nom)}</span>
                    <span class="subtle-badge">${cleanText(ex.annee_session)}</span>
                  </div>
                  <strong style="font-size:13px; display:block; margin-bottom:4px;">${cleanText(ex.titre)}</strong>
                  <div style="font-size:12px; color:var(--text-muted); line-height:1.5;">${cleanText(ex.resume || ex.enonce_complet.slice(0, 150))}</div>
                  ${ex.corrige_pro_apercu ? `<div style="margin-top:6px; font-size:11.5px; color:var(--green);"><strong>Barème / Corrigé pro :</strong> ${cleanText(ex.corrige_pro_apercu)}</div>` : ''}
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:6px;">
                  ${ex.enonce_complet ? `<button type="button" class="btn-primary btn-xs" data-online-compose="${idx}">Composer</button>` : ''}
                  ${ex.enonce_complet ? `<button type="button" class="btn-accent btn-xs" data-online-explain="${idx}">Corriger étape par étape</button>` : ''}
                  ${ex.lien_source ? `<a href="${escapeHtml(ex.lien_source)}" target="_blank" rel="noopener" class="btn-outline btn-xs">Ouvrir source</a>` : ''}
                </div>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </section>

      <!-- 4. APERÇU DE L'ÉPREUVE GÉNÉRÉE OU IMPORTÉE (AVEC AUDIT + KATEX + SCHÉMA) -->
      ${previewEp ? `
        <section class="card tone-blue" style="margin-bottom:18px; border-color:var(--accent-border);">
          <div class="section-label" style="flex-wrap:wrap; gap:8px;">
            <span style="color:var(--accent);">${icon('sparkles', 13)} Épreuve prête : ${cleanText(previewEp.titre)}</span>
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              ${previewEp.audit_conformite ? `
                <span class="${previewEp.audit_conformite.conforme ? 'audit-badge-ok' : 'audit-badge-warn'}">
                  ${previewEp.audit_conformite.conforme ? 'Conforme' : 'À vérifier'} • ${previewEp.audit_conformite.score_conformite}% • ${previewEp.audit_conformite.total_points_detecte}/20 pts
                </span>
              ` : ''}
              <button type="button" class="btn-accent btn-sm" id="btn-explain-generated-now">${icon('sparkles', 13)} Corriger étape par étape</button>
              <button type="button" class="btn-primary btn-sm" id="btn-start-generated-now">${icon('play', 13)} Démarrer cette composition</button>
            </div>
          </div>
          ${previewEp.audit_conformite ? `
            <details style="margin-bottom:10px; font-size:12px;">
              <summary style="cursor:pointer; color:var(--text-muted);">Voir le rapport d'audit de conformité automatique (${previewEp.excluded_toc_pages?.length || 0} page(s) de sommaire exclue(s))</summary>
              <ul style="margin:6px 0 0; padding-left:18px;">
                ${(previewEp.audit_conformite.verifications || []).map(v => `<li><strong>${v.ok ? '[OK]' : '[ALERTE]'} ${cleanText(v.label)}</strong> : ${cleanText(v.detail)}</li>`).join('')}
              </ul>
            </details>
          ` : ''}
          ${previewEp.schema_diagram ? renderScientificDiagramSvg(previewEp.schema_diagram) : ''}
          <div id="generated-exam-preview-body" class="exam-preview-sheet">${cleanText(sanitizeLatexText(previewEp.enonce))}</div>
        </section>
      ` : ''}

      <!-- 5. TABLEAU HUMAIN EXHAUSTIF ÉTAPE PAR ÉTAPE -->
      <div id="human-board-container">
        ${state.activeBoardCorrige ? renderHumanCorrectionBoard(state.activeBoardCorrige) : ''}
      </div>

      ${gradedList.length > 1 ? `
        <div class="toolbar-segments" style="margin:18px 0 12px; flex-wrap:wrap;">
          ${gradedList.slice(0, 6).map(g => `
            <button type="button" class="seg-item ${shownGraded?.id === g.id ? 'active' : ''}" data-pick-graded="${g.id}">
              ${cleanText(String(g.titre_epreuve || 'Copie').slice(0, 26))} • ${Number(g.correction?.note_sur_20 ?? 0)}/20
            </button>
          `).join('')}
        </div>
      ` : ''}

      ${shownGraded ? renderGradedSplitView(shownGraded) : ''}
    </div>
  `;

  // Application KaTeX immédiate sur l'aperçu, le Tableau Humain et le compte-rendu (corrige les équations brutes !)
  renderMathInElementSafe(root.querySelector('#generated-exam-preview-body'));
  renderMathInElementSafe(root.querySelector('#graded-split-root'));
  if (state.activeBoardCorrige) {
    hydrateCorrectionBoard(root.querySelector('#human-board-container'), renderMathInElementSafe);
  }

  root.querySelectorAll('[data-pick-graded]').forEach(b => {
    b.addEventListener('click', () => {
      state.selectedGradedId = Number(b.dataset.pickGraded);
      renderCompositionStudio(root);
    });
  });

  const protoSel = root.querySelector('#sel-apc-proto');
  const protoPreviewBox = root.querySelector('#apc-proto-preview');
  protoSel?.addEventListener('change', () => {
    const chosen = protos.find(p => p.id === protoSel.value);
    if (!chosen || !protoPreviewBox) return;
    protoPreviewBox.innerHTML = `
      <strong>${cleanText(chosen.ministere)}</strong> (${cleanText(chosen.cycle)} • ${chosen.duree_recommandee_min} min)
      <ul style="margin:5px 0 0; padding-left:18px; color:var(--text-muted);">
        ${chosen.structure_officielle.map(s => `<li><strong>${cleanText(s.partie)}</strong> : ${cleanText(s.detail)}</li>`).join('')}
      </ul>
    `;
  });

  const ciblageSel = root.querySelector('#sel-apc-ciblage');
  const chapSel = root.querySelector('#sel-apc-chapter');
  ciblageSel?.addEventListener('change', () => {
    if (chapSel) chapSel.classList.toggle('hidden', ciblageSel.value !== 'chapitres');
  });

  root.querySelector('#btn-toggle-manual-exam')?.addEventListener('click', () => {
    state.showManualExamForm = !state.showManualExamForm;
    renderCompositionStudio(root);
  });

  root.querySelector('#btn-import-exam-url')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    const urlVal = root.querySelector('#inp-manual-url')?.value?.trim();
    if (!urlVal) return showToast('Colle une URL https:// complète.');
    btn.disabled = true;
    btn.textContent = 'Importation…';
    try {
      const imp = await api('/api/epreuves/importer-url', {
        method: 'POST',
        body: JSON.stringify({ url: urlVal, matiere: root.querySelector('#inp-manual-matiere')?.value || 'Annale en ligne' })
      });
      state.generatedPreviewExam = imp.epreuve;
      state.showManualExamForm = false;
      showToast('Annale importée avec succès.');
      await loadAndRenderComposition(root);
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Importer l'URL";
    }
  });

  const saveManualExam = async (explainImmediately = false) => {
    const enonceVal = root.querySelector('#inp-manual-enonce')?.value?.trim();
    const titreVal = root.querySelector('#inp-manual-titre')?.value?.trim() || 'Épreuve envoyée par l’élève';
    const matiereVal = root.querySelector('#inp-manual-matiere')?.value?.trim() || 'Épreuve libre';
    if (!enonceVal || enonceVal.length < 20) return showToast('Colle l’énoncé complet de ton épreuve.');
    const imp = await api('/api/epreuves', {
      method: 'POST',
      body: JSON.stringify({ titre: titreVal, matiere: matiereVal, enonce: enonceVal })
    });
    state.generatedPreviewExam = imp.epreuve;
    state.showManualExamForm = false;
    await loadAndRenderComposition(root);
    if (explainImmediately && imp.epreuve?.id) {
      await requestStepByStepCorrectionForExam(imp.epreuve.id, root);
    }
  };
  root.querySelector('#btn-save-manual-explain')?.addEventListener('click', () => saveManualExam(true));
  root.querySelector('#btn-save-manual-compose')?.addEventListener('click', () => saveManualExam(false));

  root.querySelector('#btn-explain-selected-exam')?.addEventListener('click', async e => {
    const selId = Number(root.querySelector('#sel-epreuve')?.value);
    if (!selId) return showToast('Sélectionne ou envoie d’abord une épreuve.');
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Résolution au tableau…';
    try {
      await requestStepByStepCorrectionForExam(selId, root);
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelector('#btn-explain-generated-now')?.addEventListener('click', async e => {
    if (!previewEp?.id) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Résolution au tableau…';
    try {
      await requestStepByStepCorrectionForExam(previewEp.id, root);
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelector('#btn-view-graded-board')?.addEventListener('click', async e => {
    if (!shownGraded?.epreuve_id) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      if (shownGraded.corrige_detaille) {
        state.activeBoardExamId = shownGraded.epreuve_id;
        state.activeBoardCorrige = shownGraded.corrige_detaille;
        renderCompositionStudio(root);
        root.querySelector('#human-board-container')?.scrollIntoView({ behavior: 'smooth' });
      } else {
        await requestStepByStepCorrectionForExam(shownGraded.epreuve_id, root);
      }
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelector('#btn-start-generated-now')?.addEventListener('click', async () => {
    if (!previewEp) return;
    const res = await api('/api/compositions/demarrer', {
      method: 'POST',
      body: JSON.stringify({ epreuve_id: previewEp.id, duree_minutes: previewEp.duree_recommandee_min || 120 })
    });
    state.generatedPreviewExam = null;
    state.activeComp = res.composition;
    await loadAndRenderComposition(root);
  });

  root.querySelector('#form-launch-4h')?.addEventListener('submit', async e => {
    e.preventDefault();
    const epreuve_id = Number(root.querySelector('#sel-epreuve').value);
    const duree_minutes = Number(root.querySelector('#sel-duree').value);
    const res = await api('/api/compositions/demarrer', { method: 'POST', body: JSON.stringify({ epreuve_id, duree_minutes }) });
    state.generatedPreviewExam = null;
    state.activeComp = res.composition;
    await loadAndRenderComposition(root);
  });

  root.querySelector('#btn-gen-apc-epreuve')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    const protoId = root.querySelector('#sel-apc-proto')?.value || 'proto_minesec_apc_sciences';
    const modeCiblage = root.querySelector('#sel-apc-ciblage')?.value || 'faibles';
    const chVal = root.querySelector('#sel-apc-chapter')?.value;
    const classeNiveau = root.querySelector('#inp-apc-niveau')?.value?.trim() || '';
    const targetCoursId = state.activeCoursId || state.bibliotheque.cours[0]?.id;
    if (!targetCoursId) return showToast('Importe d’abord un document de cours.');
    btn.disabled = true;
    btn.textContent = 'Génération & Audit 20/20…';
    try {
      const genRes = await api('/api/epreuves/generer-apc', {
        method: 'POST',
        body: JSON.stringify({
          cours_id: targetCoursId,
          prototype_id: protoId,
          mode_ciblage: modeCiblage,
          notion_ids: modeCiblage === 'chapitres' && chVal ? [Number(chVal)] : [],
          classe_niveau: classeNiveau,
          langue: state.lang
        })
      });
      state.generatedPreviewExam = genRes.epreuve || null;
      sensory.playEarcon('success');
      showToast(`Épreuve prête (${genRes.audit?.score_conformite ?? 100}% conforme) : démarrer ou corriger étape par étape.`);
      await loadAndRenderComposition(root);
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelector('#btn-search-online-exams')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Recherche en ligne…';
    try {
      const res = await api('/api/epreuves/rechercher-en-ligne', {
        method: 'POST',
        body: JSON.stringify({
          matiere: root.querySelector('#inp-online-matiere')?.value || 'Physique',
          niveau: root.querySelector('#inp-online-niveau')?.value || 'Terminale',
          theme: root.querySelector('#inp-online-theme')?.value || '',
          langue: state.lang
        })
      });
      state.onlineExamResults = res.epreuves_en_ligne || [];
      renderCompositionStudio(root);
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelectorAll('[data-online-compose], [data-online-explain]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.onlineCompose ?? btn.dataset.onlineExplain);
      const item = state.onlineExamResults[idx];
      if (!item?.enonce_complet) return;
      const explainOnly = btn.hasAttribute('data-online-explain');
      const imp = await api('/api/epreuves', {
        method: 'POST',
        body: JSON.stringify({
          titre: `${item.titre} (${item.source_nom})`,
          matiere: item.niveau || 'Annale officielle',
          enonce: item.enonce_complet
        })
      });
      if (explainOnly) {
        await loadAndRenderComposition(root);
        await requestStepByStepCorrectionForExam(imp.epreuve.id, root);
      } else {
        const res = await api('/api/compositions/demarrer', {
          method: 'POST',
          body: JSON.stringify({ epreuve_id: imp.epreuve.id, duree_minutes: item.duree_minutes || 120 })
        });
        state.activeComp = res.composition;
        await loadAndRenderComposition(root);
      }
    });
  });

  root.querySelector('#comp-import-pdf')?.addEventListener('change', async e => {
    const f = e.target.files?.[0];
    if (!f) return;
    const isImg = /\.(png|jpe?g|webp)$/i.test(f.name) || f.type.startsWith('image/');
    try {
      let imp;
      if (isImg) {
        showToast('Lecture OCR Vision de ta photo d’épreuve…');
        const { imageBase64 } = await extractFilePages(f);
        imp = await api('/api/epreuves/importer-photo', {
          method: 'POST',
          body: JSON.stringify({
            titre: f.name.replace(/\.[^.]+$/, ''),
            matiere: 'Épreuve photo élève',
            image_base64: imageBase64,
            langue: state.lang
          })
        });
      } else {
        showToast('Lecture du sujet PDF…');
        const { pages } = await extractFilePages(f);
        imp = await api('/api/epreuves', {
          method: 'POST',
          body: JSON.stringify({
            titre: f.name.replace(/\.[^.]+$/, ''),
            matiere: 'Épreuve importée',
            enonce: pages.map(p => `[Page ${p.page}]\n${p.text}`).join('\n\n')
          })
        });
      }
      state.generatedPreviewExam = imp.epreuve || null;
      await loadAndRenderComposition(root);
      showToast('Épreuve ajoutée : tu peux composer dessus ou lancer le Corrigé étape par étape.');
    } catch (err) {
      showToast(err.message);
    }
  });

  root.querySelector('#btn-debrief-tutor')?.addEventListener('click', () => {
    if (!shownGraded) return;
    state.view = 'etude';
    renderApp().then(() => {
      askNeuroCognitiveTutor(`Analysons ma copie (${shownGraded.correction?.note_sur_20}/20) sur « ${shownGraded.titre_epreuve} » étape par étape.`, false);
    });
  });
}

function renderGradedSplitView(comp) {
  const c = comp.correction || {};
  const noteVal = Number(c.note_sur_20 ?? 0);
  const noteTone = noteVal >= 12 ? 'green' : noteVal >= 8 ? 'blue' : 'amber';
  return `
    <div id="graded-split-root" class="bento-grid-2">
      <section class="card">
        <div class="section-label">
          <span>Compte rendu de correction</span>
          <span class="subtle-badge ${noteTone}">${noteVal} / 20</span>
        </div>
        <div style="font-weight:600; margin-bottom:10px;">${cleanText(comp.titre_epreuve)}</div>

        ${(c.bareme || []).map(b => {
          const m = String(b).match(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/);
          const pct = m && Number(m[2]) > 0
            ? Math.min(100, Math.max(0, Math.round((Number(m[1].replace(',', '.')) / Number(m[2].replace(',', '.'))) * 100)))
            : Math.round((noteVal / 20) * 100);
          return `
            <div style="margin-bottom:10px;">
              <div style="font-size:12.5px; margin-bottom:4px; line-height:1.5;">${cleanText(sanitizeLatexText(b))}</div>
              <div class="prog-bar"><div class="prog-fill blue" style="width:${Math.max(2, pct)}%"></div></div>
            </div>
          `;
        }).join('')}

        <div style="font-size:12px; font-weight:600; margin:12px 0 6px;">Points maîtrisés</div>
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          ${(c.points_forts || []).map(pf => `<span class="subtle-badge green">${cleanText(sanitizeLatexText(pf))}</span>`).join('')}
        </div>

        <div style="font-size:12px; font-weight:600; margin:12px 0 6px;">Critères / Axes à corriger</div>
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          ${(c.erreurs_types || []).map(er => `<span class="subtle-badge amber">${cleanText(sanitizeLatexText(er))}</span>`).join('')}
        </div>

        <ol style="margin:12px 0 14px; padding-left:18px; font-size:13px; line-height:1.65;">
          ${(c.conseils || []).map(cs => `<li>${cleanText(sanitizeLatexText(cs))}</li>`).join('')}
        </ol>

        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn-accent btn-sm" id="btn-view-graded-board">${icon('sparkles', 13)} Voir le Corrigé Tableau Humain complet</button>
          <button type="button" class="btn-outline btn-sm" id="btn-debrief-tutor">Reprendre les erreurs avec le tuteur</button>
        </div>
      </section>

      <section class="card">
        <div class="section-label"><span>Copie remise</span></div>
        ${comp.copie_image_dataurl ? `<img src="${comp.copie_image_dataurl}" alt="Copie" style="width:100%; border-radius:8px; margin-bottom:10px;" />` : ''}
        ${c.transcription_extrait ? `<div style="font-size:12.5px; padding:8px 10px; border-radius:6px; background:var(--bg-muted); margin-bottom:10px; line-height:1.55;"><strong>Lecture Vision :</strong> ${cleanText(sanitizeLatexText(c.transcription_extrait))}</div>` : ''}
        <div class="copy-sheet">
          <div style="white-space:pre-wrap;">${cleanText(sanitizeLatexText(comp.copie_texte))}</div>
        </div>
      </section>
    </div>
  `;
}

// ================= 6. PLANNING HEBDOMADAIRE PERSISTANT, EXAMENS & AUTO-PLANIFICATEUR FSRS-6 =================
async function renderEditablePlanning(root) {
  const days = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
  const allTimes = [...new Set([...state.scheduleHours, ...state.schedule.map(s => s.time)])].sort();
  const subjects = state.bibliotheque.dossiers.length
    ? state.bibliotheque.dossiers.map(d => d.nom)
    : ['Physique', 'Mathématiques'];
  const mechanisms = [
    'Étude PDF',
    'Fiche visuelle',
    'Dossier cognitif',
    'Exercices progressifs',
    'Cartes FSRS',
    'Quiz diagnostique',
    'Composition'
  ];

  const syncScheduleRemote = async () => {
    saveCustomSchedule(state.schedule);
    await api('/api/planning', {
      method: 'POST',
      body: JSON.stringify({ slots: state.schedule })
    }).catch(() => {});
  };

  const todayMs = Date.now();
  const exams = state.planningExams || [];

  root.innerHTML = `
    <div class="page-wrap">
      <div class="bento-grid-2" style="margin-bottom:16px;">
        <section class="card">
          <div class="section-label">
            <span>${icon('calendar', 13)} Construire mon planning de la semaine</span>
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn-accent btn-xs" id="btn-auto-fsrs-plan">${icon('sparkles', 12)} Auto-planifier FSRS</button>
              <button type="button" class="btn-outline btn-xs" id="plan-clear-all">Vider</button>
            </div>
          </div>
          <form id="form-add-slot" style="display:flex; gap:8px; align-items:flex-end; flex-wrap:wrap;">
            <label class="field" style="min-width:95px;">
              <span>Jour</span>
              <select id="plan-day">
                ${days.map(d => `<option value="${d}">${d}</option>`).join('')}
              </select>
            </label>
            <label class="field" style="min-width:95px;">
              <span>Horaire</span>
              <input id="plan-time" type="time" value="16:00" required />
            </label>
            <label class="field" style="flex:1; min-width:130px;">
              <span>Matière ou objectif</span>
              <input id="plan-subj" type="text" list="plan-subj-list" value="${cleanText(subjects[0] || 'Physique')}" placeholder="Ex : Physique Chapitre 3" required />
              <datalist id="plan-subj-list">
                ${subjects.map(s => `<option value="${cleanText(s)}"></option>`).join('')}
              </datalist>
            </label>
            <label class="field" style="flex:1; min-width:145px;">
              <span>Mécanisme cognitif</span>
              <select id="plan-mech">
                ${mechanisms.map(m => `<option value="${m}">${m}</option>`).join('')}
              </select>
            </label>
            <button type="submit" class="btn-primary btn-sm">${icon('plus', 13)} Ajouter</button>
          </form>
        </section>

        <section class="card">
          <div class="section-label">
            <span>${icon('clock', 13)} Échéances d'examens & Compte à rebours (${exams.length})</span>
          </div>
          <form id="form-add-exam" style="display:flex; gap:8px; align-items:flex-end; flex-wrap:wrap;">
            <label class="field" style="flex:1; min-width:120px;">
              <span>Matière</span>
              <input id="ex-matiere-inp" type="text" value="${cleanText(subjects[0] || 'Physique')}" required />
            </label>
            <label class="field" style="min-width:135px;">
              <span>Date examen</span>
              <input id="ex-date-inp" type="date" required />
            </label>
            <button type="submit" class="btn-outline btn-sm">${icon('plus', 12)} Échéance</button>
          </form>
          <div>
            ${exams.length === 0
              ? `<div style="font-size:12px; color:var(--text-muted); margin-top:10px;">Aucune échéance configurée — ajoute une date pour prioriser tes créneaux.</div>`
              : exams.map(ex => {
                  const diffDays = Math.ceil((new Date(`${ex.date_examen}T12:00:00Z`).getTime() - todayMs) / 86400000);
                  const badgeTxt = diffDays > 0 ? `J-${diffDays}` : diffDays === 0 ? "Aujourd'hui" : 'Passé';
                  return `
                    <div class="exam-countdown-row">
                      <div>
                        <strong>${cleanText(ex.matiere)}</strong>
                        <span style="font-size:11.5px; color:var(--text-muted); margin-left:6px;">${escapeHtml(ex.date_examen)}</span>
                      </div>
                      <div style="display:flex; gap:6px; align-items:center;">
                        <span class="subtle-badge ${diffDays <= 7 && diffDays >= 0 ? 'amber' : 'blue'}">${badgeTxt}</span>
                        <button type="button" class="icon-btn-sm" data-del-exam="${ex.id}" title="Supprimer">${icon('x', 11)}</button>
                      </div>
                    </div>
                  `;
                }).join('')
            }
          </div>
        </section>
      </div>

      <section class="card">
        <div class="section-label">
          <span>Grille interactive (clique sur + pour ajouter ou sur une séance pour l'ouvrir)</span>
          <span class="subtle-badge">${state.schedule.filter(s => s.done).length} / ${state.schedule.length} effectuées</span>
        </div>

        <div class="week-grid">
          <div></div>
          ${days.map(d => `<div style="text-align:center; font-weight:600; font-size:11.5px; color:var(--text-muted);">${d}</div>`).join('')}

          ${allTimes.map(time => `
            <div style="font-size:11px; color:var(--text-muted); padding-top:14px; font-variant-numeric:tabular-nums;">${escapeHtml(time)}</div>
            ${days.map(day => {
              const slot = state.schedule.find(s => s.day === day && s.time === time);
              if (!slot) {
                return `
                  <button type="button" class="cal-slot empty-slot" data-empty-day="${day}" data-empty-time="${escapeHtml(time)}" title="Ajouter un créneau ${day} ${escapeHtml(time)}">
                    ${icon('plus', 12)}
                  </button>
                `;
              }
              return `
                <div class="cal-slot ${slot.done ? 'done-slot' : 'active-slot'}">
                  <div data-open-slot="${slot.id}">
                    <div style="font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${cleanText(slot.subject)}</div>
                    <div style="font-size:10.5px; color:var(--text-muted);">${cleanText(slot.mechanism)}</div>
                  </div>
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px;">
                    <button type="button" class="icon-btn-sm" data-toggle-done="${slot.id}" title="Marquer fait / à faire" style="width:18px; height:18px;">
                      ${icon('checkCircle', 12)}
                    </button>
                    <button type="button" class="icon-btn-sm" data-del-slot="${slot.id}" title="Retirer" style="width:18px; height:18px;">
                      ${icon('x', 11)}
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          `).join('')}
        </div>
      </section>
    </div>
  `;

  root.querySelector('#btn-auto-fsrs-plan')?.addEventListener('click', async () => {
    const res = await api('/api/planning/auto-fsrs', { method: 'POST', body: JSON.stringify({ budget_minutes: 90 }) });
    state.schedule = res.slots || [];
    saveCustomSchedule(state.schedule);
    sensory.playEarcon('success');
    showToast('Planning généré selon vos cartes FSRS dues, erreurs actives et examens.');
    await renderEditablePlanning(root);
  });

  root.querySelector('#form-add-exam')?.addEventListener('submit', async e => {
    e.preventDefault();
    const matiere = root.querySelector('#ex-matiere-inp').value.trim();
    const date_examen = root.querySelector('#ex-date-inp').value;
    if (!matiere || !date_examen) return;
    const res = await api('/api/examens', { method: 'POST', body: JSON.stringify({ matiere, date_examen }) });
    if (res.examen) state.planningExams = [...(state.planningExams || []), res.examen];
    sensory.playEarcon('success');
    showToast(`Examen ajouté : ${matiere} (${date_examen}).`);
    await renderEditablePlanning(root);
  });

  root.querySelectorAll('[data-del-exam]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.delExam);
      await api(`/api/examens/${id}`, { method: 'DELETE' });
      state.planningExams = (state.planningExams || []).filter(x => x.id !== id);
      await renderEditablePlanning(root);
    });
  });

  root.querySelector('#form-add-slot')?.addEventListener('submit', async e => {
    e.preventDefault();
    const day = root.querySelector('#plan-day').value;
    const time = root.querySelector('#plan-time').value || '16:00';
    const subject = root.querySelector('#plan-subj').value.trim();
    const mechanism = root.querySelector('#plan-mech').value;
    if (!subject) return;

    state.schedule = state.schedule.filter(s => !(s.day === day && s.time === time));
    state.schedule.push({ id: `s_${Date.now()}`, day, time, subject, mechanism, done: false });
    await syncScheduleRemote();
    await renderEditablePlanning(root);
    showToast(`Créneau ajouté (${day} à ${time}).`);
  });

  root.querySelectorAll('[data-empty-day]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const day = btn.dataset.emptyDay;
      const time = btn.dataset.emptyTime;
      const subj = root.querySelector('#plan-subj').value.trim() || subjects[0] || 'Révision';
      const mech = root.querySelector('#plan-mech').value;
      state.schedule.push({ id: `s_${Date.now()}`, day, time, subject: subj, mechanism: mech, done: false });
      await syncScheduleRemote();
      await renderEditablePlanning(root);
    });
  });

  root.querySelectorAll('[data-toggle-done]').forEach(btn => {
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      const s = state.schedule.find(x => x.id === btn.dataset.toggleDone);
      if (s) {
        s.done = !s.done;
        await syncScheduleRemote();
        await renderEditablePlanning(root);
      }
    });
  });

  root.querySelectorAll('[data-del-slot]').forEach(btn => {
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      state.schedule = state.schedule.filter(x => x.id !== btn.dataset.delSlot);
      await syncScheduleRemote();
      await renderEditablePlanning(root);
    });
  });

  root.querySelectorAll('[data-open-slot]').forEach(el => {
    el.addEventListener('click', () => {
      const s = state.schedule.find(x => x.id === el.dataset.openSlot);
      if (!s) return;
      if (s.cours_id) state.activeCoursId = Number(s.cours_id);
      if (s.notion_id) state.activeNotionId = Number(s.notion_id);
      if (s.mechanism === 'Fiche visuelle') { state.view = 'fiches'; state.fichesMode = 'visuelles'; }
      else if (s.mechanism === 'Dossier cognitif') { state.view = 'fiches'; state.fichesMode = 'dossiers'; }
      else if (s.mechanism === 'Cartes FSRS') { state.view = 'fiches'; state.fichesMode = 'fsrs'; }
      else if (s.mechanism === 'Exercices progressifs') { state.view = 'exercices'; state.exoMode = 'progression'; }
      else if (s.mechanism === 'Quiz diagnostique') { state.view = 'exercices'; state.exoMode = 'quiz'; }
      else if (s.mechanism === 'Composition') { state.view = 'composition'; }
      else { state.view = 'etude'; state.readerTab = 'cours'; }
      renderApp();
    });
  });

  root.querySelector('#plan-clear-all')?.addEventListener('click', async () => {
    state.schedule = [];
    await syncScheduleRemote();
    await renderEditablePlanning(root);
  });
}

// ================= 7. DOCUMENTS PDF & IMAGES OCR =================
function renderBibliotheque(root) {
  const { dossiers, cours } = state.bibliotheque;
  const qNorm = String(state.bibQuery || '').toLowerCase().trim();
  const baseCours = state.activeDossierId ? cours.filter(c => c.dossier_id === state.activeDossierId) : cours;
  const shownCours = qNorm
    ? baseCours.filter(c => c.titre.toLowerCase().includes(qNorm) || (c.matiere_detectee || '').toLowerCase().includes(qNorm))
    : baseCours;

  root.innerHTML = `
    <div class="page-wrap">
      <div class="bento-grid-2">
        <section class="card">
          <div class="section-label">
            <span>${icon('library', 13)} Documents indexés (${shownCours.length})</span>
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
              <input type="search" id="bib-filter-inp" value="${escapeHtml(state.bibQuery || '')}" placeholder="Filtrer…" style="padding:4px 9px; border-radius:7px; border:1px solid var(--border-strong); background:var(--bg-input); font-size:12px;" />
              ${cours.length ? `<button type="button" id="btn-reset-all-courses" class="btn-outline btn-xs" style="color:var(--red,#dc2626); border-color:var(--red-border,#dc2626);" title="Supprimer tous les cours pour repartir à zéro">${icon('x', 11)} Tout réinitialiser</button>` : ''}
            </div>
          </div>
          ${state.confirmResetAll && cours.length ? `
            <div class="danger-confirm-bar">
              <span><strong>Confirmer ?</strong> Supprimer définitivement les ${cours.length} cours, fiches et quiz associés pour repartir sur de nouveaux documents.</span>
              <div style="display:flex; gap:6px;">
                <button type="button" id="btn-cancel-reset-all" class="btn-outline btn-xs">Annuler</button>
                <button type="button" id="btn-confirm-reset-all" class="btn-primary btn-xs" style="background:var(--red,#dc2626); border-color:var(--red,#dc2626);">Confirmer la suppression des ${cours.length} cours</button>
              </div>
            </div>
          ` : ''}
          ${shownCours.length === 0
            ? `<div style="font-size:13px; color:var(--text-muted); padding:10px 0;">Aucun document correspondant.</div>`
            : shownCours.map(c => {
                const d = dossiers.find(x => x.id === c.dossier_id);
                return `
                  <div class="list-row">
                    <div style="display:flex; align-items:flex-start; gap:10px; min-width:0;">
                      <span style="color:var(--text-muted); margin-top:2px;">${icon('fileText', 16)}</span>
                      <div style="min-width:0;">
                        <div style="font-weight:500;">${cleanText(c.titre)}</div>
                        <div style="font-size:11.5px; color:var(--text-muted);">
                          ${cleanText(d?.nom || 'Cours')} • ${c.nb_pages} page(s) • ${c.nb_notions} chapitre(s) • ${c.maitrise_pct || 0}%
                        </div>
                      </div>
                    </div>
                    <div style="display:flex; gap:6px; flex-shrink:0;">
                      <button type="button" class="btn-outline btn-sm" data-bib-fiches="${c.id}">Fiches</button>
                      <button type="button" class="btn-primary btn-sm" data-bib-open="${c.id}">Étudier</button>
                      <button type="button" class="btn-outline btn-xs" data-bib-del="${c.id}" title="Supprimer">${icon('x', 11)}</button>
                    </div>
                  </div>
                `;
              }).join('')
          }
        </section>

        <section class="card" style="display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center; border-style:dashed; cursor:pointer;" id="bib-big-drop">
          <div style="color:var(--text-muted); margin-bottom:8px;">${icon('uploadCloud', 28)}</div>
          <div style="font-weight:600; margin-bottom:4px;">Ajouter un PDF ou une photo de cours</div>
          <div style="font-size:12.5px; color:var(--text-muted); max-width:340px; margin-bottom:14px;">Manuels PDF (natifs ou scannés OCR Vision), photos de tableau/cahier ou texte jusqu'à 200 pages.</div>
          <button type="button" class="btn-primary btn-sm">Choisir un fichier ou photo</button>
        </section>
      </div>
    </div>
  `;

  root.querySelector('#bib-filter-inp')?.addEventListener('input', e => {
    state.bibQuery = e.target.value;
    renderBibliotheque(root);
    const inp = root.querySelector('#bib-filter-inp');
    if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  });
  root.querySelector('#bib-big-drop')?.addEventListener('click', openUploadModal);
  root.querySelectorAll('[data-bib-open]').forEach(b => b.addEventListener('click', () => {
    state.activeCoursId = Number(b.dataset.bibOpen);
    state.activeCoursData = null;
    state.readerTab = 'cours';
    state.view = 'etude';
    renderApp();
  }));
  root.querySelectorAll('[data-bib-fiches]').forEach(b => b.addEventListener('click', () => {
    state.activeCoursId = Number(b.dataset.bibFiches);
    state.activeCoursData = null;
    state.view = 'fiches';
    renderApp();
  }));
  root.querySelector('#btn-reset-all-courses')?.addEventListener('click', () => {
    state.confirmResetAll = true;
    renderBibliotheque(root);
  });
  root.querySelector('#btn-cancel-reset-all')?.addEventListener('click', () => {
    state.confirmResetAll = false;
    renderBibliotheque(root);
  });
  root.querySelector('#btn-confirm-reset-all')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    await executeResetAllCourses();
  });

  root.querySelectorAll('[data-bib-del]').forEach(b => b.addEventListener('click', async () => {
    const id = Number(b.dataset.bibDel);
    await api(`/api/cours/${id}`, { method: 'DELETE' });
    if (state.activeCoursId === id) {
      state.activeCoursId = null;
      state.activeCoursData = null;
    }
    await refreshCoreData();
    renderBibliotheque(root);
    showToast('Document retiré de la bibliothèque.');
  }));
}

// ================= 8. CALIBRAGE ÂGE / PALIER COGNITIF (1->5), PROTOCOLES SCIENTIFIQUES & CLÉ GEMINI =================
async function renderCognitiveAndSettings(root) {
  const sante = await api('/api/sante');

  root.innerHTML = `
    <div class="page-wrap">
      <!-- Calibrage temps réel Âge & Palier de raisonnement -->
      <section class="card" style="margin-bottom:16px;">
        <div class="section-label">
          <span>${icon('sliders', 13)} Calibrage cognitif individuel (adaptation temps réel des explications & exercices)</span>
        </div>

        <div class="form-row-2" style="margin-bottom:14px;">
          <label class="field">
            <span>Tranche d'âge (adapte le vocabulaire et la taille des blocs en mémoire de travail)</span>
            <select id="cal-age-sel">
              ${AGE_BRACKETS.map(a => `<option value="${a.id}" ${a.id === state.calibration.ageId ? 'selected' : ''}>${escapeHtml(a.label)} — ${escapeHtml(a.vocab)}</option>`).join('')}
            </select>
          </label>
          <label class="field">
            <span>Palier cible d'élévation cognitive</span>
            <select id="cal-target-sel">
              ${COGNITIVE_TIERS.filter(t => t.level >= 2).map(t => `<option value="${t.level}" ${t.level === state.calibration.targetTier ? 'selected' : ''}>Objectif : ${escapeHtml(t.shortLabel)}</option>`).join('')}
            </select>
          </label>
        </div>

        <div style="font-size:12px; color:var(--text-muted); margin-bottom:8px;">Point de départ / Palier actuel (cliquer pour ajuster ; évolue automatiquement lors de la réussite des exercices progressifs) :</div>
        <div class="tier-stepper">
          ${COGNITIVE_TIERS.map(t => `
            <button type="button" class="tier-card ${state.calibration.currentTier === t.level ? 'active' : ''}" data-set-tier="${t.level}">
              <div style="font-weight:600; margin-bottom:3px;">Palier ${t.level}</div>
              <div style="font-size:11px; color:var(--text-muted); line-height:1.35;">${escapeHtml(t.title)}</div>
            </button>
          `).join('')}
        </div>
      </section>

      <section class="card" style="margin-bottom:16px;">
        <div class="section-label"><span>${icon('sparkles', 13)} Évolution cognitive en 4 phases fluides (interaction humaniste)</span></div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:10px;">
          ${COGNITIVE_PHASES.map(ph => `
            <div class="phase-detail-card">
              <div style="font-weight:600; font-size:13px; color:var(--accent); margin-bottom:4px;">${escapeHtml(ph.title)}</div>
              <div style="font-size:12px; color:var(--text-muted); line-height:1.5;">${escapeHtml(ph.desc)}</div>
            </div>
          `).join('')}
        </div>
      </section>

      <section class="card" style="margin-bottom:16px;">
        <div class="section-label"><span>${icon('globe', 13)} ${cleanText(t('profile_lang_title'))}</span></div>
        <div style="font-size:12.5px; color:var(--text-muted); margin-bottom:10px;">${cleanText(t('profile_lang_hint'))}</div>
        <label class="field" style="max-width:340px;">
          <span>${cleanText(t('lang_label'))}</span>
          <select id="prof-lang-sel">
            ${SUPPORTED_LANGUAGES.map(l => `<option value="${escapeHtml(l.code)}" ${l.code === state.lang ? 'selected' : ''}>${cleanText(l.label)}</option>`).join('')}
          </select>
        </label>
      </section>

      <div class="bento-grid-2">
        <section class="card">
          <div class="section-label"><span>${icon('shieldCheck', 13)} Mécanismes scientifiques & thèses intégrés</span></div>
          ${PROVEN_RESEARCH_PROTOCOLS.map(p => `
            <div class="list-row" style="align-items:flex-start; flex-direction:column; gap:3px;">
              <div style="font-weight:600; font-size:12.5px;">${cleanText(p.mechanism)}</div>
              <div style="font-size:11px; color:var(--accent);">${cleanText(p.institution)}</div>
              <div style="font-size:12px; color:var(--text-muted);">${cleanText(p.evidence)}</div>
            </div>
          `).join('')}
        </section>

        <section class="card">
          <div class="section-label"><span>${icon('sliders', 13)} Cerveau Central WISE & Cache Cloud</span></div>
          <p style="font-size:12.5px; color:var(--text-muted); line-height:1.6; margin:0 0 12px;">
            Tes réglages d’âge, de palier (1 à 5) et de langue pilotent en direct le tuteur, les fiches et les épreuves. Tous les modules alimentent le Cerveau Central.
          </p>
          ${state.brainSnapshot ? `
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:8px; margin-bottom:14px;">
              <div class="formula-item">
                <div style="font-size:11px; color:var(--text-muted);">Préparation</div>
                <div style="font-size:16px; font-weight:700;">${state.brainSnapshot.readiness_score}%</div>
              </div>
              <div class="formula-item">
                <div style="font-size:11px; color:var(--text-muted);">Erreurs actives</div>
                <div style="font-size:16px; font-weight:700;">${state.brainSnapshot.open_errors_count}</div>
              </div>
              <div class="formula-item">
                <div style="font-size:11px; color:var(--text-muted);">Cache sémantique</div>
                <div style="font-size:16px; font-weight:700;">${state.brainSnapshot.cache_stats?.entries || 0} • ${state.brainSnapshot.cache_stats?.hit_rate_pct || 0}%</div>
              </div>
            </div>
          ` : ''}
          <details class="dev-accordion">
            <summary>Paramètres avancés (Développeur • Moteur IA local)</summary>
            <div style="font-size:12px; color:var(--text-muted); margin:10px 0;">
              Moteur actif : <strong>${cleanText(sante.type_cle)}</strong> • Modèle par défaut : <code>${cleanText(sante.modele_ia)}</code>
            </div>
            <form id="form-key-update" style="display:flex; flex-direction:column; gap:10px;">
              <label class="field">
                <span>Clé API (.env local — optionnelle si déjà configurée)</span>
                <input id="inp-new-key" type="password" placeholder="AIzaSy... ou AQ.Ab8..." />
              </label>
              <label class="field">
                <span>Modèle IA préféré</span>
                <input id="inp-new-model" type="text" value="${escapeHtml(sante.modele_ia)}" />
              </label>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button type="submit" class="btn-outline btn-sm">${icon('key', 13)} Enregistrer et vérifier</button>
                <button type="button" id="btn-reopen-onboarding" class="btn-outline btn-sm">${icon('sliders', 13)} Relancer l’assistant d’accueil (5 étapes)</button>
                <button type="button" id="btn-prof-reset-courses" class="btn-outline btn-sm" style="color:var(--red,#dc2626);">${icon('x', 13)} Réinitialiser mes cours</button>
              </div>
              <div id="key-test-feedback" style="font-size:12px;"></div>
            </form>
          </details>
        </section>
      </div>
    </div>
  `;

  root.querySelector('#cal-age-sel')?.addEventListener('change', e => {
    state.calibration.ageId = e.target.value;
    saveLearnerCalibration(state.calibration);
    syncTopbarCalibrationBadge();
    showToast('Calibrage d’âge mis à jour.');
  });

  root.querySelector('#cal-target-sel')?.addEventListener('change', e => {
    state.calibration.targetTier = Number(e.target.value);
    saveLearnerCalibration(state.calibration);
    syncTopbarCalibrationBadge();
    showToast(`Objectif fixé au Palier ${state.calibration.targetTier}.`);
  });

  root.querySelector('#prof-lang-sel')?.addEventListener('change', async e => {
    await applyUILanguage(e.target.value, true);
    renderApp();
    showToast(`${t('lang_label')} : ${getLanguageMeta(state.lang).label}`);
  });

  root.querySelectorAll('[data-set-tier]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.calibration.currentTier = Number(btn.dataset.setTier);
      if (state.calibration.targetTier < state.calibration.currentTier) {
        state.calibration.targetTier = Math.min(5, state.calibration.currentTier + 1);
      }
      saveLearnerCalibration(state.calibration);
      syncTopbarCalibrationBadge();
      renderCognitiveAndSettings(root);
      showToast(`Palier actif réglé sur ${state.calibration.currentTier}.`);
    });
  });

  root.querySelector('#btn-reopen-onboarding')?.addEventListener('click', () => {
    openOnboardingWizard(getOnboardingCtx(), { force: true });
  });
  root.querySelector('#btn-prof-reset-courses')?.addEventListener('click', () => {
    state.confirmResetAll = true;
    state.view = 'bibliotheque';
    renderApp();
  });

  root.querySelector('#form-key-update')?.addEventListener('submit', async e => {
    e.preventDefault();
    const api_key = root.querySelector('#inp-new-key').value.trim();
    const modele_ia = root.querySelector('#inp-new-model').value.trim();
    const fb = root.querySelector('#key-test-feedback');
    fb.textContent = 'Vérification auprès de Gemini…';
    const payload = { modele_ia, tester: false };
    if (api_key) payload.api_key = api_key;
    await api('/api/config/cle', { method: 'POST', body: JSON.stringify(payload) });
    clearCachedKeyConfig();
    try {
      const live = await callGeminiFromBrowser({
        systemInstruction: `Réponds en une courte phrase sobre.\n${buildLanguageDirective(state.lang)}`,
        userPrompt: 'Confirme la connexion.'
      });
      fb.style.color = 'var(--green)';
      fb.textContent = `Connecté (${live.modele}, ${live.duree_ms} ms) : ${stripKeyboardEmojis(live.rawText)}`;
      sensory.playEarcon('success');
    } catch (err) {
      fb.style.color = 'var(--amber)';
      fb.textContent = `Réponse : ${err.message}`;
    }
    await refreshCoreData();
  });
}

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
renderApp().then(() => {
  openOnboardingWizard(getOnboardingCtx(), { force: false });
});
