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
  buildCognitiveAdaptationDirective,
  computeFsrsMetrics,
  buildLocalDeepCognitiveDossier,
  buildProgressiveExerciseLadder
} from './cognitive-engine.js';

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
  fichesMode: 'visuelles', // 'visuelles' | 'dossiers' | 'fsrs'
  visualSheetsCache: {},
  deepDossiersCache: {},
  // Studio Exercices & Quiz
  exoMode: 'progression', // 'progression' | 'quiz'
  exerciseLaddersCache: {},
  unlockedEchelon: 1,
  exoDrafts: {},
  exoFeedback: {},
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
  if (brandSlot) brandSlot.innerHTML = icon('brandLayers', 15);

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

// ================= EXTRACTION PDF À L'IMPORT =================
async function extractFilePages(file, onProgress) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'txt' || ext === 'md') {
    const txt = await file.text();
    const parts = txt.split(/\f|\n{4,}/).filter(Boolean);
    const pages = (parts.length ? parts : [txt]).slice(0, 200).map((t, idx) => ({ page: idx + 1, text: t }));
    return { pages, pdfBase64: null, type: ext };
  }

  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const pdfBase64 = btoa(binary);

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
    return { pages, pdfBase64, type: 'pdf' };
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
    <button type="button" class="seg-item" id="top-add-subject" title="Nouvelle matière">
      ${icon('plus', 13)}
    </button>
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

  container.querySelector('#top-add-subject')?.addEventListener('click', async () => {
    const nom = prompt('Nouvelle matière :');
    if (!nom?.trim()) return;
    const res = await api('/api/dossiers', { method: 'POST', body: JSON.stringify({ nom }) });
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

// ================= CIBLAGE VISUEL DIRECT SUR LE PDF (DÉFILEMENT FLUIDE + ENCADREMENT) =================
export async function aller_a({ notionId = null, page = null, extrait = '', force = false } = {}) {
  if (state.view !== 'etude') {
    state.view = 'etude';
    state.readerTab = 'cours';
    await renderApp();
  } else if (state.readerTab !== 'cours') {
    state.readerTab = 'cours';
    await renderStudyCenterTab();
  }

  if (state.pdfMountPromise) {
    await state.pdfMountPromise;
  }

  const scrolledRecently = Date.now() - state.lastUserScrollAt < 4500;
  if (scrolledRecently && !force) {
    const btn = document.getElementById('deferred-jump-btn');
    if (btn) {
      btn.innerHTML = `${icon('arrowDownRight', 14)} Afficher le passage cité (Page ${page || 1})`;
      btn.classList.remove('hidden');
      btn.onclick = () => {
        btn.classList.add('hidden');
        aller_a({ notionId, page, extrait, force: true });
      };
    }
    return;
  }

  let notionTitle = '';
  let resolvedPage = page;
  if (notionId && state.activeCoursData) {
    state.activeNotionId = Number(notionId);
    const n = state.activeCoursData.notions.find(x => x.id === state.activeNotionId);
    if (n) {
      notionTitle = n.titre;
      if (!resolvedPage) resolvedPage = n.page_debut;
    }
    document.querySelectorAll('.tree-btn').forEach(el => {
      el.classList.toggle('active', Number(el.dataset.notionId) === state.activeNotionId);
    });
  }

  await pdfViewer.focusAndFramePassage({
    page: resolvedPage || 1,
    extrait: stripKeyboardEmojis(extrait),
    notionTitle
  });
}

// ================= ROUTAGE PRINCIPAL =================
async function refreshCoreData() {
  if (!state.token) {
    state.token = await ensureLocalBearerToken();
  }
  const [sante, accueil, bib] = await Promise.all([
    api('/api/sante'),
    api('/api/accueil'),
    api('/api/bibliotheque')
  ]);
  if (!localStorage.getItem('ap_lang') && accueil?.utilisateur?.langue) {
    await applyUILanguage(accueil.utilisateur.langue, false);
  }
  state.sante = sante;
  state.accueil = accueil;
  state.bibliotheque = bib;

  if (!state.activeCoursId && bib.cours.length > 0) {
    const ready = bib.cours.filter(c => c.statut === 'pret');
    state.activeCoursId = (ready[ready.length - 1] || ready[0])?.id || 1;
  }

  renderSubjectBar();
  syncTopbarCalibrationBadge();
}

async function renderApp() {
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.nav === state.view);
  });

  const root = document.getElementById('view-root');
  if (!state.accueil) await refreshCoreData();

  if (state.view !== 'etude') {
    pdfViewer.destroy();
  }

  if (state.view === 'accueil') renderAccueil(root);
  else if (state.view === 'etude') await loadAndRenderStudy(root);
  else if (state.view === 'fiches') await renderFichesAndDossiersHub(root);
  else if (state.view === 'exercices') await renderExercisesAndQuizHub(root);
  else if (state.view === 'composition') await loadAndRenderComposition(root);
  else if (state.view === 'planning') renderEditablePlanning(root);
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
  const shortDays = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  const tierObj = COGNITIVE_TIERS.find(t => t.level === state.calibration.currentTier) || COGNITIVE_TIERS[1];
  const prenom = a.utilisateur?.prenom || 'Charles';
  const dateLabel = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const filteredPlan = state.activeDossierId
    ? a.plan_du_jour.filter(t => {
        const c = state.bibliotheque.cours.find(x => x.id === t.cours_id);
        return c?.dossier_id === state.activeDossierId;
      })
    : a.plan_du_jour;

  root.innerHTML = `
    <div class="page-wrap">
      <section class="hero-welcome-bar">
        <div>
          <h1 class="hero-greeting">Bonjour, ${cleanText(prenom)}</h1>
          <div class="hero-date-sub" style="text-transform:capitalize;">${escapeHtml(dateLabel)} • ${escapeHtml(tierObj.shortLabel)}</div>
        </div>
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <button type="button" class="btn-outline btn-sm" id="home-goto-fiches">${icon('layoutGrid', 13)} Fiches & Dossiers</button>
          <button type="button" class="btn-primary btn-sm" id="home-goto-study">${icon('bookOpen', 13)} Étudier le PDF</button>
        </div>
      </section>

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
            <div style="display:flex; gap:6px; margin-top:14px; flex-wrap:wrap;">
              <button type="button" class="btn-outline btn-xs" id="home-goto-exos">${icon('listChecks', 12)} Exercices progressifs</button>
              <button type="button" class="btn-outline btn-xs" id="home-goto-plan">${icon('calendar', 12)} Mon planning</button>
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

  root.querySelector('#home-goto-study')?.addEventListener('click', () => { state.view = 'etude'; renderApp(); });
  root.querySelector('#home-goto-fiches')?.addEventListener('click', () => { state.view = 'fiches'; renderApp(); });
  root.querySelector('#home-goto-exos')?.addEventListener('click', () => { state.view = 'exercices'; renderApp(); });
  root.querySelector('#home-goto-plan')?.addEventListener('click', () => { state.view = 'planning'; renderApp(); });
  root.querySelector('#home-cal-btn')?.addEventListener('click', () => { state.view = 'cognitif'; renderApp(); });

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
          <div class="pdf-floating-bar" id="pdf-floating-hud">
            <button type="button" class="pdf-bar-btn" id="pdf-prev-page" title="Page précédente">${icon('chevronLeft', 14)}</button>
            <span id="pdf-hud-page-label" style="padding:0 6px;">Page 1 / ${d.cours.nb_pages}</span>
            <button type="button" class="pdf-bar-btn" id="pdf-next-page" title="Page suivante">${icon('chevronRight', 14)}</button>
            <span class="pdf-bar-sep"></span>
            <button type="button" class="pdf-bar-btn" id="pdf-zoom-out" title="Réduire">${icon('minus', 13)}</button>
            <span id="pdf-hud-zoom-label" style="min-width:38px; text-align:center;">${Math.round(pdfViewer.zoom * 100)}%</span>
            <button type="button" class="pdf-bar-btn" id="pdf-zoom-in" title="Agrandir">${icon('plus', 13)}</button>
            <span class="pdf-bar-sep"></span>
            <button type="button" class="pdf-bar-btn" id="pdf-night-toggle" title="Adapter les pages blanches du PDF au Mode Nuit" style="width:auto; padding:0 7px; font-size:11px; gap:4px; display:inline-flex; align-items:center;">
              ${icon('sunMoon', 12)} <span>${state.pdfNightFilter ? t('pdf_light') : t('pdf_night')}</span>
            </button>
          </div>
        ` : ''}
      </section>

      <!-- VOLET DROIT : CONVERSATION ADAPTÉE À L'ÂGE ET AU PALIER COGNITIF -->
      <section class="pane-frame" id="tutor-chat-frame">
        <div class="pane-toolbar">
          <div style="display:flex; align-items:center; gap:6px;">
            ${icon('sparkles', 14)}
            <span style="font-weight:600; font-size:13px;">${cleanText(t('tutor_label'))} (${state.calibration.currentTier}/5)</span>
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
            <button type="button" class="citation-btn" data-cit-page="${c.page}" data-cit-notion="${c.notion_id || ''}" data-cit-extrait="${cleanText(c.extrait)}" data-cit-msg="tutor-msg-${m.id}">
              ${icon('crosshair', 12)} Cibler Page ${c.page}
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
  return cleanText(txt)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code style="background:var(--bg-panel); padding:1px 5px; border-radius:4px; border:1px solid var(--border);">$1</code>');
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
      }
    });
    await state.pdfMountPromise;
    state.pdfMountPromise = null;
    const lbl = document.getElementById('pdf-hud-page-label');
    if (lbl) lbl.textContent = `Page ${pdfViewer.currentPage} / ${pdfViewer.totalPages}`;
    return;
  }

  pdfViewer.destroy();

  if (state.readerTab === 'graphe') {
    state.readerTab = 'cours';
    await renderStudyCenterTab();
    return;
  }

  if (state.readerTab === 'visuel') {
    renderVisualChapterSheetTab(box, d);
    return;
  }

  if (state.readerTab === 'dossier') {
    renderDeepCognitiveDossierBox(box, d);
  }
}

// ================= 3. STUDIO DÉDIÉ : FICHES VISUELLES, GROSSES FICHES COGNITIVES & CARTES FSRS =================
async function renderFichesAndDossiersHub(root) {
  const d = await ensureActiveCourseLoaded();
  if (!d) {
    root.innerHTML = `<div class="page-wrap"><div class="card" style="text-align:center; padding:40px;"><button type="button" class="btn-primary" id="f-up">${icon('plus', 14)} Importer un PDF</button></div></div>`;
    root.querySelector('#f-up')?.addEventListener('click', openUploadModal);
    return;
  }
  const allReady = state.bibliotheque.cours.filter(c => c.statut === 'pret');

  root.innerHTML = `
    <div class="page-wrap">
      <div class="card" style="margin-bottom:14px; padding:12px 16px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          ${icon('bookOpen', 15)}
          <select id="fiches-course-sel" class="course-select-clean">
            ${allReady.map(c => `<option value="${c.id}" ${c.id === d.cours.id ? 'selected' : ''}>${cleanText(c.titre)}</option>`).join('')}
          </select>
          <select id="fiches-notion-sel" class="field" style="padding:5px 10px; border-radius:6px; background:var(--bg-muted); border:1px solid var(--border); font-size:12.5px;">
            ${d.notions.map((n, i) => `<option value="${n.id}" ${n.id === state.activeNotionId ? 'selected' : ''}>Chapitre ${i + 1} — ${cleanText(n.titre)} (p. ${n.page_debut})</option>`).join('')}
          </select>
        </div>

        <div class="toolbar-segments">
          <button type="button" class="seg-item ${state.fichesMode === 'visuelles' ? 'active' : ''}" data-fmode="visuelles">${icon('layoutGrid', 13)} Fiches visuelles</button>
          <button type="button" class="seg-item ${state.fichesMode === 'dossiers' ? 'active' : ''}" data-fmode="dossiers">${icon('brain', 13)} Dossiers cognitifs approfondis</button>
          <button type="button" class="seg-item ${state.fichesMode === 'fsrs' ? 'active' : ''}" data-fmode="fsrs">${icon('layers', 13)} Cartes FSRS (${d.cartes_count})</button>
        </div>
      </div>

      <div id="fiches-hub-stage"></div>
    </div>
  `;

  root.querySelector('#fiches-course-sel')?.addEventListener('change', async e => {
    state.activeCoursId = Number(e.target.value);
    state.activeCoursData = null;
    state.activeNotionId = null;
    await renderFichesAndDossiersHub(root);
  });

  root.querySelector('#fiches-notion-sel')?.addEventListener('change', e => {
    state.activeNotionId = Number(e.target.value);
    renderFichesHubStage(root.querySelector('#fiches-hub-stage'), d);
  });

  root.querySelectorAll('[data-fmode]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.fichesMode = btn.dataset.fmode;
      renderFichesAndDossiersHub(root);
    });
  });

  renderFichesHubStage(root.querySelector('#fiches-hub-stage'), d);
}

function renderFichesHubStage(stageEl, d) {
  if (!stageEl) return;
  if (state.fichesMode === 'visuelles') {
    renderVisualChapterSheetTab(stageEl, d, true);
  } else if (state.fichesMode === 'dossiers') {
    renderDeepCognitiveDossierBox(stageEl, d, true);
  } else {
    renderFlashcardsCenter(stageEl, d);
  }
}

// ---------- A) FICHES VISUELLES PAR LEÇON / CHAPITRE ----------
async function renderVisualChapterSheetTab(box, d, hideSelector = false) {
  const activeNotion = d.notions.find(n => n.id === state.activeNotionId) || d.notions[0];
  const cacheKey = `${d.cours.id}_${activeNotion?.id || 'all'}_t${state.calibration.currentTier}`;
  const sheet = state.visualSheetsCache[cacheKey];

  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:12px;">
      ${hideSelector ? `
        <div style="display:flex; gap:6px; align-items:center;">
          <span class="subtle-badge blue">Double encodage (Paivio & Mayer)</span>
          <button type="button" class="btn-outline btn-xs" id="vs-open-pdf">${icon('crosshair', 12)} Voir Page ${activeNotion?.page_debut || 1} dans le PDF</button>
        </div>
      ` : `
        <select id="vs-select-notion" class="field" style="padding:6px 10px; border-radius:6px; background:var(--bg-input); border:1px solid var(--border-strong); flex:1;">
          ${d.notions.map(n => `<option value="${n.id}" ${n.id === activeNotion?.id ? 'selected' : ''}>${cleanText(n.titre)} (p. ${n.page_debut})</option>`).join('')}
        </select>
      `}
      <div style="display:flex; gap:6px;">
        <button type="button" class="btn-primary btn-sm" id="btn-build-visual-sheet">${icon('sparkles', 13)} Générer via Gemini</button>
        <button type="button" class="btn-outline btn-sm" id="btn-print-sheet">${icon('printer', 13)} Imprimer</button>
      </div>
    </div>
    <div id="visual-sheet-stage">
      ${sheet ? renderVisualSheetHtml(sheet) : buildInstantVisualSheetPreview(d, activeNotion)}
    </div>
  `;

  box.querySelector('#btn-print-sheet')?.addEventListener('click', () => window.print());
  box.querySelector('#vs-open-pdf')?.addEventListener('click', () => {
    aller_a({ notionId: activeNotion?.id, page: activeNotion?.page_debut || 1, extrait: activeNotion?.titre || '', force: true });
  });

  const mmdBox = box.querySelector('#vs-mermaid-box');
  if (sheet?.mermaid_code) renderMermaidInBox(mmdBox, sheet.mermaid_code);
  else if (mmdBox?.dataset?.mmd) renderMermaidInBox(mmdBox, mmdBox.dataset.mmd);
  renderMathInElementSafe(box.querySelector('#visual-sheet-stage'));

  box.querySelector('#vs-select-notion')?.addEventListener('change', e => {
    state.activeNotionId = Number(e.target.value);
    renderVisualChapterSheetTab(box, d, hideSelector);
  });

  box.querySelector('#btn-build-visual-sheet')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Génération…';
    try {
      const nObj = d.notions.find(n => n.id === state.activeNotionId) || d.notions[0];
      const pagesSlice = d.cours.pages
        .filter(p => p.page >= (nObj?.page_debut || 1) && p.page <= Math.min((nObj?.page_debut || 1) + 4, d.cours.nb_pages))
        .map(p => `[Page ${p.page}]\n${p.text}`)
        .join('\n\n')
        .slice(0, 18000);

      const gemRes = await callGeminiFromBrowser({
        systemInstruction: `Synthétise cette leçon en une Fiche Visuelle à double encodage (Paivio & Mayer), sans aucun emoji.\n${buildCognitiveAdaptationDirective(state.calibration)}\n${buildLanguageDirective(state.lang)}`,
        userPrompt: `Chapitre : ${nObj?.titre || d.cours.titre}\nContenu PDF :\n${pagesSlice}`,
        jsonSchema: {
          type: 'OBJECT',
          properties: {
            titre: { type: 'STRING' },
            image_mentale: { type: 'STRING' },
            analogie_express: { type: 'STRING' },
            formules_cles: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: { expression: { type: 'STRING' }, sens_physique: { type: 'STRING' } },
                required: ['expression', 'sens_physique']
              }
            },
            vrai_vs_faux: {
              type: 'OBJECT',
              properties: { a_retenir: { type: 'STRING' }, piege_a_eviter: { type: 'STRING' } },
              required: ['a_retenir', 'piege_a_eviter']
            },
            etapes_methode: { type: 'ARRAY', items: { type: 'STRING' } },
            mermaid_code: { type: 'STRING' },
            defi_flash: { type: 'STRING' }
          },
          required: ['titre', 'image_mentale', 'analogie_express', 'formules_cles', 'vrai_vs_faux', 'etapes_methode', 'defi_flash']
        }
      });

      state.visualSheetsCache[cacheKey] = gemRes.data;
      sensory.playEarcon('success');
      renderVisualChapterSheetTab(box, d, hideSelector);
      showToast('Fiche visuelle générée.');
    } catch {
      showToast('Fiche structurée directement depuis le chapitre.');
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${icon('sparkles', 13)} Générer via Gemini`;
    }
  });
}

function buildInstantVisualSheetPreview(d, notion) {
  const startP = notion?.page_debut || 1;
  const endP = Math.min(d.cours.nb_pages, notion?.page_fin || startP + 4);
  const pages = d.cours.pages.filter(p => p.page >= startP && p.page <= endP);
  const lines = pages
    .flatMap(p =>
      String(p.text || '')
        .split(/\n+/)
        .map(l => ({ page: p.page, text: l.trim().replace(/^Ñ\s*/, '') }))
    )
    .filter(x => x.text.length > 18 && !/^(table des matières|sommaire|\d+\s+chapitre)/i.test(x.text));

  const extractedFormulas = Array.isArray(notion?.formules) ? notion.formules.slice(0, 4) : [];
  const extractedDefs = Array.isArray(notion?.definitions) ? notion.definitions.slice(0, 3) : [];
  const extractedLessons = Array.isArray(notion?.lecons) ? notion.lecons.slice(0, 4) : [];

  const matchedFormulaLines = lines
    .filter(x => /[=∑Δ²∧]|cos|sin|loi|théorème/i.test(x.text))
    .slice(0, 4)
    .map(x => ({ expression: x.text.slice(0, 105), sens_physique: `Page ${x.page} — relation clé extraite du chapitre.` }));

  const formulaEntries = [
    ...extractedFormulas.map(f => ({ expression: String(f).slice(0, 105), sens_physique: `Pages ${startP}–${endP} — relation structurante du cours.` })),
    ...matchedFormulaLines
  ].slice(0, 4);

  const safeTitle = String(notion?.titre || d.cours.titre).replace(/["[\]()]/g, '').slice(0, 34);
  const flowLabels = extractedLessons.length >= 2
    ? extractedLessons.map((l, idx) => `${idx + 1}. ${String(l.titre || l).slice(0, 26)}`)
    : [`1. Cadre (p.${startP})`, `2. ${safeTitle}`, '3. Relations & Preuves', '4. Cas pratique'];

  const mmd = `flowchart LR\n  ${flowLabels.map((lbl, i) => `N${i}["${lbl.replace(/"/g, '')}"]`).join(' --> ')}`;

  return renderVisualSheetHtml({
    titre: notion?.titre || d.cours.titre,
    image_mentale: notion?.resume || extractedDefs[0] || lines.slice(0, 2).map(x => x.text).join(' — '),
    analogie_express: extractedDefs[0]
      ? `À partir du texte (p. ${startP}) : ${extractedDefs[0]}`
      : `Relier chaque notion de « ${notion?.titre || d.cours.titre} » à sa cause et à ses conditions d'application (pages ${startP} à ${endP}).`,
    formules_cles: formulaEntries.length
      ? formulaEntries
      : lines.slice(0, 3).map(x => ({ expression: x.text.slice(0, 105), sens_physique: `Repère clé (Page ${x.page})` })),
    vrai_vs_faux: {
      a_retenir: extractedDefs[1] || extractedDefs[0] || lines[0]?.text || `Maîtriser le mécanisme central de « ${notion?.titre || d.cours.titre} » (p. ${startP}).`,
      piege_a_eviter: 'Appliquer un résultat hors de ses hypothèses de validité ou confondre signe, unité et sens de variation.'
    },
    etapes_methode: extractedLessons.length >= 2
      ? extractedLessons.slice(0, 4).map(l => `${l.titre || l}${l.page ? ` (Page ${l.page})` : ''}`)
      : [
          `1. Poser le cadre et les données exactes du passage (Page ${startP}).`,
          `2. Relier la notion aux lois clés du chapitre sans sauter d’étape.`,
          `3. Vérifier la cohérence du résultat, le signe et les unités.`
        ],
    mermaid_code: mmd,
    defi_flash: `Restituer de mémoire les points directeurs de « ${notion?.titre || d.cours.titre} » (pages ${startP}–${endP}) puis cliquer sur « Générer via Gemini » pour une synthèse complète.`
  });
}

function renderVisualSheetHtml(s) {
  return `
    <div class="sheet-grid">
      <div class="sheet-cell full tone-blue">
        <div class="section-label"><span class="tone-lbl-blue">${icon('lightbulb', 13)} Modèle mental de la leçon</span></div>
        <div style="font-weight:600; font-size:15.5px; margin-bottom:6px;">${cleanText(s.titre)}</div>
        <p style="margin:0; font-size:13.5px; line-height:1.6;">${cleanText(s.image_mentale)}</p>
        <div class="sheet-tip-box">
          <strong>Repère intuitif :</strong> ${cleanText(s.analogie_express)}
        </div>
      </div>

      <div class="sheet-cell full tone-teal">
        <div class="section-label"><span class="tone-lbl-teal">${icon('functionSquare', 13)} Éléments clés & Relations décodées</span></div>
        <div class="formula-grid">
          ${(s.formules_cles || []).map(f => `
            <div class="formula-item">
              <div style="font-weight:600; margin-bottom:3px;">${cleanText(f.expression)}</div>
              <div style="font-size:11.5px; color:var(--text-muted);">${cleanText(f.sens_physique)}</div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="sheet-cell tone-green">
        <div class="section-label"><span class="tone-lbl-green">${icon('checkCircle', 13)} Invariant à maîtriser</span></div>
        <p style="margin:0; font-size:13px; line-height:1.58;">${cleanText(s.vrai_vs_faux?.a_retenir || '')}</p>
      </div>

      <div class="sheet-cell tone-amber">
        <div class="section-label"><span class="tone-lbl-amber">${icon('alertTriangle', 13)} Biais & erreur fréquente</span></div>
        <p style="margin:0; font-size:13px; line-height:1.58;">${cleanText(s.vrai_vs_faux?.piege_a_eviter || '')}</p>
      </div>

      <div class="sheet-cell full tone-slate">
        <div class="section-label"><span>${icon('gitBranch', 13)} Architecture visuelle du chapitre</span></div>
        <div id="vs-mermaid-box" data-mmd="${escapeHtml(s.mermaid_code || '')}" style="padding:6px; overflow-x:auto;"></div>
      </div>

      <div class="sheet-cell full tone-green">
        <div class="section-label"><span class="tone-lbl-green">${icon('listChecks', 13)} Protocole opératoire</span></div>
        <ol class="method-step-list">
          ${(s.etapes_methode || []).map(et => `<li>${cleanText(et)}</li>`).join('')}
        </ol>
        <div class="sheet-recall-banner">
          <strong>Rappel actif :</strong> ${cleanText(s.defi_flash || '')}
        </div>
      </div>
    </div>
  `;
}

// ---------- B) DOSSIERS COGNITIFS APPROFONDIS ("GROSSES FICHES COGNITIVES" : FEUERSTEIN + HEUER ACH + SWELLER + OXFORD) ----------
function renderDeepCognitiveDossierBox(box, d, inHub = false) {
  const activeNotion = d.notions.find(n => n.id === state.activeNotionId) || d.notions[0];
  const cacheKey = `${d.cours.id}_${activeNotion?.id || 'all'}_p${state.calibration.currentTier}`;
  const dossier = state.deepDossiersCache[cacheKey] || buildLocalDeepCognitiveDossier(d, activeNotion, state.calibration);

  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
      <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
        <span class="subtle-badge blue">${cleanText(dossier.calibrage)}</span>
        <span class="subtle-badge">${cleanText(dossier.plage_pages)}</span>
        ${inHub ? `<button type="button" class="btn-outline btn-xs" id="dc-jump-pdf">${icon('crosshair', 12)} Cibler dans le PDF</button>` : ''}
      </div>
      <div style="display:flex; gap:6px;">
        <button type="button" class="btn-primary btn-sm" id="btn-gen-deep-dossier">${icon('sparkles', 13)} Approfondir via Gemini</button>
        <button type="button" class="btn-outline btn-sm" id="btn-print-dossier">${icon('printer', 13)} Imprimer le dossier</button>
      </div>
    </div>

    <div class="sheet-grid">
      <div class="sheet-cell full tone-blue">
        <div class="section-label"><span class="tone-lbl-blue">${icon('brain', 13)} 1. Ancrage & Médiation Structurelle (Feuerstein MLE)</span></div>
        <div style="font-weight:600; font-size:15.5px; margin-bottom:6px;">${cleanText(dossier.titre)}</div>
        <p style="margin:0; font-size:13.5px; line-height:1.6;">${cleanText(dossier.ancrage_concret)}</p>
      </div>

      <div class="sheet-cell full tone-slate">
        <div class="section-label"><span>${icon('gitBranch', 13)} 2. Chaîne Déductive Complète (Origine & Structure de la Loi)</span></div>
        <ol class="method-step-list">
          ${(dossier.chaine_deductive || []).map(step => `<li>${cleanText(step)}</li>`).join('')}
        </ol>
      </div>

      <div class="sheet-cell full tone-teal">
        <div class="section-label"><span class="tone-lbl-teal">${icon('functionSquare', 13)} 3. Lois Fondamentales & Contrôle des Postulats</span></div>
        <div class="formula-grid">
          ${(dossier.relations_fondamentales || []).map(r => `
            <div class="formula-item">
              <div style="font-weight:600; margin-bottom:4px;">${cleanText(r.formule)}</div>
              <div style="font-size:11.5px; color:var(--text-muted);">${cleanText(r.condition_validite)}</div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="sheet-cell full tone-amber">
        <div class="section-label"><span class="tone-lbl-amber">${icon('shieldCheck', 13)} 4. Analyse des Hypothèses Concurrentes (Protocole Analytique Heuer ACH)</span></div>
        <div class="sheet-grid">
          ${(dossier.analyse_heuer_ach || []).map(item => `
            <div class="formula-item">
              <div style="font-size:12px; font-weight:600; color:var(--amber); margin-bottom:4px;">Piste biaisée : ${cleanText(item.hypothese_erronee)}</div>
              <div style="font-size:12px; color:var(--text-main);">Réfutation : ${cleanText(item.refutation_factuelle)}</div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="sheet-cell full tone-green">
        <div class="section-label"><span class="tone-lbl-green">${icon('layers', 13)} 5. Séquence à Estompage Progressif (Sweller & Kalyuga Worked-Example Fading)</span></div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:8px;">
          <div class="formula-item">
            <div style="font-weight:600; font-size:12px; margin-bottom:4px;">Étape A • Guidage complet</div>
            <div style="font-size:12px; color:var(--text-muted);">${cleanText(dossier.estompage_sweller?.niveau_1_guide)}</div>
          </div>
          <div class="formula-item">
            <div style="font-weight:600; font-size:12px; margin-bottom:4px;">Étape B • Complétion partielle</div>
            <div style="font-size:12px; color:var(--text-muted);">${cleanText(dossier.estompage_sweller?.niveau_2_completion)}</div>
          </div>
          <div class="formula-item">
            <div style="font-weight:600; font-size:12px; margin-bottom:4px;">Étape C • Transfert abstrait</div>
            <div style="font-size:12px; color:var(--text-muted);">${cleanText(dossier.estompage_sweller?.niveau_3_transfert)}</div>
          </div>
        </div>
      </div>

      <div class="sheet-cell full tone-blue">
        <div class="section-label"><span class="tone-lbl-blue">${icon('graduationCap', 13)} 6. Défense Socratique Orale (Méthode Tutorial d'Oxford)</span></div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
          <p style="margin:0; font-size:13px; flex:1;">${cleanText(dossier.defense_oxford)}</p>
          <button type="button" class="btn-accent btn-sm" id="dc-defend-voice">${icon('waveform', 13)} Défendre à l'oral</button>
        </div>
      </div>
    </div>
  `;

  box.querySelector('#btn-print-dossier')?.addEventListener('click', () => window.print());
  box.querySelector('#dc-jump-pdf')?.addEventListener('click', () => {
    aller_a({ notionId: activeNotion?.id, page: activeNotion?.page_debut || 1, extrait: activeNotion?.titre || '', force: true });
  });
  box.querySelector('#dc-defend-voice')?.addEventListener('click', openContinuousVoiceCall);

  box.querySelector('#btn-gen-deep-dossier')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Analyse cognitive…';
    try {
      const startP = activeNotion?.page_debut || 1;
      const pagesSlice = d.cours.pages
        .filter(p => p.page >= startP && p.page <= Math.min(startP + 5, d.cours.nb_pages))
        .map(p => `[Page ${p.page}]\n${p.text}`)
        .join('\n\n')
        .slice(0, 20000);

      const gem = await callGeminiFromBrowser({
        systemInstruction: `Construis un Dossier Cognitif Approfondi de niveau avancé, sans aucun emoji, combinant Feuerstein (médiation), Richards Heuer (ACH hypothèses concurrentes), Sweller (estompage en 3 niveaux) et Oxford (défense socratique).\n${buildCognitiveAdaptationDirective(state.calibration)}\n${buildLanguageDirective(state.lang)}`,
        userPrompt: `Chapitre : ${activeNotion?.titre || d.cours.titre}\nExtraits PDF :\n${pagesSlice}`,
        jsonSchema: {
          type: 'OBJECT',
          properties: {
            titre: { type: 'STRING' },
            ancrage_concret: { type: 'STRING' },
            chaine_deductive: { type: 'ARRAY', items: { type: 'STRING' } },
            relations_fondamentales: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: { formule: { type: 'STRING' }, condition_validite: { type: 'STRING' } },
                required: ['formule', 'condition_validite']
              }
            },
            analyse_heuer_ach: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: { hypothese_erronee: { type: 'STRING' }, refutation_factuelle: { type: 'STRING' } },
                required: ['hypothese_erronee', 'refutation_factuelle']
              }
            },
            estompage_sweller: {
              type: 'OBJECT',
              properties: {
                niveau_1_guide: { type: 'STRING' },
                niveau_2_completion: { type: 'STRING' },
                niveau_3_transfert: { type: 'STRING' }
              },
              required: ['niveau_1_guide', 'niveau_2_completion', 'niveau_3_transfert']
            },
            defense_oxford: { type: 'STRING' }
          },
          required: ['titre', 'ancrage_concret', 'chaine_deductive', 'relations_fondamentales', 'analyse_heuer_ach', 'estompage_sweller', 'defense_oxford']
        }
      });

      state.deepDossiersCache[cacheKey] = {
        ...dossier,
        ...gem.data
      };
      sensory.playEarcon('success');
      renderDeepCognitiveDossierBox(box, d, inHub);
      showToast('Dossier cognitif approfondi généré.');
    } catch {
      showToast('Dossier cognitif structuré à partir des pages du cours.');
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${icon('sparkles', 13)} Approfondir via Gemini`;
    }
  });
}

async function renderMermaidInBox(el, code) {
  if (!el || !code) return;
  const cleaned = String(code).replace(/```mermaid|```/g, '').trim();
  const labels = [...cleaned.matchAll(/"([^"]{2,65})"/g)].map(m => m[1]);
  const nodes = (labels.length
    ? labels
    : cleaned.split(/\n+/).map(l => l.replace(/^flowchart\s+\w+|^mindmap/i, '').trim()).filter(Boolean)
  ).slice(0, 5);

  if (nodes.length >= 2) {
    const boxW = 158;
    const gap = 30;
    const h = 72;
    const padX = 8;
    const totalW = padX * 2 + nodes.length * boxW + (nodes.length - 1) * gap;
    const tones = [
      { fill: 'rgba(68, 129, 181, 0.14)', stroke: '#4481b5' },
      { fill: 'rgba(52, 135, 148, 0.14)', stroke: '#348794' },
      { fill: 'rgba(58, 139, 104, 0.14)', stroke: '#3a8b68' },
      { fill: 'rgba(184, 121, 46, 0.14)', stroke: '#b8792e' },
      { fill: 'rgba(68, 129, 181, 0.14)', stroke: '#4481b5' }
    ];

    const wrapLines = txt => {
      const words = String(txt).split(/\s+/);
      const out = [];
      let cur = '';
      for (const w of words) {
        if (cur && (cur.length + w.length + 1 > 21)) {
          out.push(cur);
          cur = w;
          if (out.length >= 2) break;
        } else {
          cur = cur ? `${cur} ${w}` : w;
        }
      }
      if (cur && out.length < 2) out.push(cur);
      return out.length ? out : [txt.slice(0, 21)];
    };

    el.innerHTML = `
      <svg viewBox="0 0 ${totalW} ${h}" style="width:100%; min-width:${Math.min(540, totalW)}px; height:auto; display:block;" role="img" aria-label="Schéma visuel de la leçon">
        <defs>
          <marker id="diag-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
            <path d="M0,0.5 L6.5,3.5 L0,6.5 z" fill="#4481b5" />
          </marker>
        </defs>
        ${nodes.map((lbl, idx) => {
          const x = padX + idx * (boxW + gap);
          const t = tones[idx % tones.length];
          const lines = wrapLines(stripKeyboardEmojis(lbl));
          const arrowSvg = idx < nodes.length - 1
            ? `<line x1="${x + boxW + 2}" y1="${h / 2}" x2="${x + boxW + gap - 4}" y2="${h / 2}" stroke="#4481b5" stroke-width="1.8" marker-end="url(#diag-arrow)" />`
            : '';
          return `
            <g>
              <rect x="${x}" y="8" width="${boxW}" height="${h - 16}" rx="10" fill="${t.fill}" stroke="${t.stroke}" stroke-opacity="0.5" stroke-width="1.3" />
              <text x="${x + boxW / 2}" y="${lines.length > 1 ? 31 : 40}" text-anchor="middle" font-size="11.5" font-weight="600" fill="currentColor">
                ${lines.map((ln, li) => `<tspan x="${x + boxW / 2}" dy="${li === 0 ? 0 : 14}">${escapeHtml(ln)}</tspan>`).join('')}
              </text>
            </g>
            ${arrowSvg}
          `;
        }).join('')}
      </svg>
    `;
    return;
  }
  el.innerHTML = `<pre style="font-size:12px; color:var(--text-muted); margin:0;">${escapeHtml(cleaned)}</pre>`;
}

// ================= 4. STUDIO EXERCICES À ÉLÉVATION PROGRESSIVE (PALIER 1 -> 5) & QUIZ =================
async function renderExercisesAndQuizHub(root) {
  const d = await ensureActiveCourseLoaded();
  if (!d) {
    root.innerHTML = `<div class="page-wrap"><div class="card" style="text-align:center; padding:40px;"><button type="button" class="btn-primary" id="ex-up">${icon('plus', 14)} Importer un PDF</button></div></div>`;
    root.querySelector('#ex-up')?.addEventListener('click', openUploadModal);
    return;
  }
  const allReady = state.bibliotheque.cours.filter(c => c.statut === 'pret');

  root.innerHTML = `
    <div class="page-wrap">
      <div class="card" style="margin-bottom:14px; padding:12px 16px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          ${icon('listChecks', 15)}
          <select id="exo-course-sel" class="course-select-clean">
            ${allReady.map(c => `<option value="${c.id}" ${c.id === d.cours.id ? 'selected' : ''}>${cleanText(c.titre)}</option>`).join('')}
          </select>
          <select id="exo-notion-sel" class="field" style="padding:5px 10px; border-radius:6px; background:var(--bg-muted); border:1px solid var(--border); font-size:12.5px;">
            ${d.notions.map((n, i) => `<option value="${n.id}" ${n.id === state.activeNotionId ? 'selected' : ''}>Chapitre ${i + 1} — ${cleanText(n.titre)} (p. ${n.page_debut})</option>`).join('')}
          </select>
        </div>

        <div class="toolbar-segments">
          <button type="button" class="seg-item ${state.exoMode === 'progression' ? 'active' : ''}" data-emode="progression">${icon('activity', 13)} Élévation progressive (Palier ${state.calibration.currentTier} → ${state.calibration.targetTier})</button>
          <button type="button" class="seg-item ${state.exoMode === 'quiz' ? 'active' : ''}" data-emode="quiz">${icon('checkCircle', 13)} Quiz diagnostique (/20)</button>
        </div>
      </div>

      <div id="exo-hub-stage"></div>
    </div>
  `;

  root.querySelector('#exo-course-sel')?.addEventListener('change', async e => {
    state.activeCoursId = Number(e.target.value);
    state.activeCoursData = null;
    state.activeNotionId = null;
    await renderExercisesAndQuizHub(root);
  });

  root.querySelector('#exo-notion-sel')?.addEventListener('change', e => {
    state.activeNotionId = Number(e.target.value);
    renderExoStage(root.querySelector('#exo-hub-stage'), d);
  });

  root.querySelectorAll('[data-emode]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.exoMode = btn.dataset.emode;
      renderExercisesAndQuizHub(root);
    });
  });

  renderExoStage(root.querySelector('#exo-hub-stage'), d);
}

function renderExoStage(stageEl, d) {
  if (!stageEl) return;
  if (state.exoMode === 'quiz') {
    renderQuizCenter(stageEl, d);
    return;
  }

  const activeNotion = d.notions.find(n => n.id === state.activeNotionId) || d.notions[0];
  const ladderKey = `${d.cours.id}_${activeNotion?.id || 0}_p${state.calibration.currentTier}`;
  const ladder = state.exerciseLaddersCache[ladderKey] || buildProgressiveExerciseLadder(d, activeNotion, state.calibration);

  stageEl.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
      <div style="font-size:12.5px; color:var(--text-muted);">
        Progression guidée Feuerstein & DARPA 4-Sigma : valide chaque échelon pour élever progressivement la complexité jusqu'au Palier 5.
      </div>
      <button type="button" class="btn-outline btn-sm" id="btn-gen-custom-ladder">${icon('sparkles', 13)} Générer 3 nouveaux échelons via Gemini</button>
    </div>

    <div style="display:flex; flex-direction:column; gap:12px;">
      ${ladder.map(ex => {
        const key = `${ladderKey}_e${ex.echelon}`;
        const fb = state.exoFeedback[key];
        return `
          <section class="card">
            <div class="section-label">
              <span>Échelon ${ex.echelon} / 3 • ${cleanText(ex.type)} (Palier ${ex.palier_cible})</span>
              <button type="button" class="btn-outline btn-xs" data-exo-pdf="${ex.page_source}">${icon('crosshair', 12)} Page ${ex.page_source}</button>
            </div>
            <p style="font-weight:500; font-size:13.5px; margin:0 0 10px;">${cleanText(ex.enonce)}</p>
            <div style="padding:7px 10px; border-radius:6px; background:var(--bg-muted); font-size:12px; color:var(--text-muted); margin-bottom:10px;">
              <strong>Médiation cognitive :</strong> ${cleanText(ex.indice_mediation)}
            </div>
            <textarea class="exo-ans-input" data-exo-key="${key}" rows="3" placeholder="Rédige ton raisonnement étape par étape…" style="width:100%; padding:8px 10px; border-radius:6px; background:var(--bg-input); border:1px solid var(--border-strong); margin-bottom:8px;">${escapeHtml(state.exoDrafts[key] || '')}</textarea>
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              <button type="button" class="btn-primary btn-sm" data-eval-echelon="${ex.echelon}" data-exo-key="${key}">${icon('checkCircle', 13)} Évaluer mon raisonnement</button>
              <button type="button" class="btn-outline btn-sm" data-show-sol="${key}">Voir le corrigé structuré</button>
            </div>
            ${fb ? `
              <div style="margin-top:10px; padding:10px 12px; border-radius:6px; background:${fb.ok ? 'var(--green-soft)' : 'var(--bg-muted)'}; border:1px solid var(--border); font-size:12.5px; white-space:pre-wrap;">${cleanText(fb.text)}</div>
            ` : ''}
          </section>
        `;
      }).join('')}
    </div>
  `;

  stageEl.querySelectorAll('[data-exo-pdf]').forEach(b => {
    b.addEventListener('click', () => aller_a({ page: Number(b.dataset.exoPdf), notionId: activeNotion?.id, force: true }));
  });

  stageEl.querySelectorAll('.exo-ans-input').forEach(ta => {
    ta.addEventListener('input', () => { state.exoDrafts[ta.dataset.exoKey] = ta.value; });
  });

  stageEl.querySelectorAll('[data-show-sol]').forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.showSol;
      const ex = ladder[idx];
      state.exoFeedback[k] = { ok: false, text: `Corrigé méthodique :\n${ex.solution_detaillee}` };
      renderExoStage(stageEl, d);
    });
  });

  stageEl.querySelectorAll('[data-eval-echelon]').forEach((btn, idx) => {
    btn.addEventListener('click', async () => {
      const k = btn.dataset.exoKey;
      const ex = ladder[idx];
      const draft = (state.exoDrafts[k] || '').trim();
      if (draft.length < 8) {
        showToast('Écris au moins quelques mots de raisonnement avant de valider.');
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Diagnostic…';
      try {
        const gem = await callGeminiFromBrowser({
          systemInstruction: `Évalue la démarche de l'apprenant avec bienveillance et exigence (protocole DARPA 4-Sigma & Feuerstein), sans aucun emoji.\n${buildCognitiveAdaptationDirective(state.calibration)}\n${buildLanguageDirective(state.lang)}`,
          userPrompt: `Énoncé : ${ex.enonce}\nCritère : ${ex.critere_reussite}\nRéponse de l'apprenant : ${draft}`,
          jsonSchema: {
            type: 'OBJECT',
            properties: {
              valide: { type: 'BOOLEAN' },
              diagnostic: { type: 'STRING' },
              prochaine_etape: { type: 'STRING' }
            },
            required: ['valide', 'diagnostic', 'prochaine_etape']
          }
        });
        state.exoFeedback[k] = {
          ok: gem.data.valide,
          text: `${gem.data.diagnostic}\nConseil d'élévation : ${gem.data.prochaine_etape}`
        };
      } catch {
        state.exoFeedback[k] = {
          ok: true,
          text: `Démarche analysée selon le critère : ${ex.critere_reussite}\nCorrigé de référence :\n${ex.solution_detaillee}`
        };
      }

      if (ex.echelon === 3 && state.calibration.currentTier < state.calibration.targetTier) {
        state.calibration.currentTier = Math.min(5, state.calibration.currentTier + 1);
        state.calibration.completedSteps += 1;
        saveLearnerCalibration(state.calibration);
        syncTopbarCalibrationBadge();
        showToast(`Progression cognitive : passage au Palier ${state.calibration.currentTier} débloqué.`);
      }
      sensory.playEarcon('success');
      renderExoStage(stageEl, d);
    });
  });

  stageEl.querySelector('#btn-gen-custom-ladder')?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Création…';
    try {
      const startP = activeNotion?.page_debut || 1;
      const slice = d.cours.pages.filter(p => p.page >= startP && p.page <= startP + 3).map(p => p.text).join('\n').slice(0, 14000);
      const gem = await callGeminiFromBrowser({
        systemInstruction: `Crée exactement 3 exercices progressifs (Échelon 1 accessible à tout QI de départ, Échelon 2 intermédiaire à estompage, Échelon 3 haute abstraction) ancrés sur cet extrait, sans aucun emoji.\n${buildCognitiveAdaptationDirective(state.calibration)}\n${buildLanguageDirective(state.lang)}`,
        userPrompt: `Chapitre : ${activeNotion?.titre || d.cours.titre} (Page ${startP})\nContenu :\n${slice}`,
        jsonSchema: {
          type: 'OBJECT',
          properties: {
            exercices: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  echelon: { type: 'INTEGER' },
                  palier_cible: { type: 'INTEGER' },
                  type: { type: 'STRING' },
                  enonce: { type: 'STRING' },
                  indice_mediation: { type: 'STRING' },
                  critere_reussite: { type: 'STRING' },
                  solution_detaillee: { type: 'STRING' }
                },
                required: ['echelon', 'palier_cible', 'type', 'enonce', 'indice_mediation', 'critere_reussite', 'solution_detaillee']
              }
            }
          },
          required: ['exercices']
        }
      });
      if (gem.data.exercices?.length) {
        state.exerciseLaddersCache[ladderKey] = gem.data.exercices.map(x => ({ ...x, page_source: startP }));
        renderExoStage(stageEl, d);
        showToast('Nouvelle échelle progressive générée.');
      }
    } catch {
      showToast('Échelle calibrée sur le chapitre actif.');
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${icon('sparkles', 13)} Générer 3 nouveaux échelons via Gemini`;
    }
  });
}

// ---------- INTERACTION TUTEUR STREAMING SSE + SYNCHRONISATION DIRECTE SUR LE PDF ----------
async function askNeuroCognitiveTutor(texte, modeVocal = false) {
  const d = state.activeCoursData;
  if (!d) return null;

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
            liveTextEl.textContent = stripKeyboardEmojis(streamedBuffer);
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
  if (!finalPayload?.message_tuteur) return null;

  d.messages.push(finalPayload.message_eleve, finalPayload.message_tuteur);
  const tutorMsg = finalPayload.message_tuteur;

  if (box) {
    box.insertAdjacentHTML('beforeend', renderBubble(tutorMsg));
    const newEl = document.getElementById(`tutor-msg-${tutorMsg.id}`);
    renderMathInElementSafe(newEl);
    scrollChatBottom();
  }

  const cit = tutorMsg.citations?.[0];
  const targetPage = cit?.page || pdfViewer.currentPage || activeNotion?.page_debut || 1;
  syncCognitivePhaseStrip(d.messages);

  setTimeout(() => {
    aller_a({
      page: targetPage,
      notionId: cit?.notion_id || tutorMsg.notion_principale || activeNotion?.id,
      extrait: cit?.extrait || activeNotion?.titre || '',
      force: true
    });
  }, 120);

  return tutorMsg;
}

function scrollChatBottom() {
  const b = document.getElementById('chat-messages-box');
  if (b) b.scrollTop = b.scrollHeight;
}

// ---------- CARTES MÉMOIRE FSRS (DSR) & QUIZ ----------
async function renderFlashcardsCenter(box, d) {
  if (!state.flashcards.length || state.flashcards[0]?.cours_id !== d.cours.id) {
    const res = await api(`/api/cours/${d.cours.id}/cartes`);
    state.flashcards = res.cartes_seance || [];
    state.fcIndex = 0;
    state.fcFlipped = false;
  }
  const card = state.flashcards[state.fcIndex];
  const fsrs = card ? computeFsrsMetrics(card) : null;

  box.innerHTML = `
    <div style="max-width:640px; margin:0 auto;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
        <div style="display:flex; gap:6px; align-items:center;">
          <span style="font-weight:600; font-size:13px;">Carte ${state.flashcards.length ? state.fcIndex + 1 : 0} / ${state.flashcards.length}</span>
          ${fsrs ? `<span class="subtle-badge">FSRS • D:${fsrs.difficulty} • S:${fsrs.stability}j • R:${fsrs.retrievability}%</span>` : ''}
        </div>
        <button type="button" class="btn-outline btn-sm" id="fc-gen-ai">${icon('plus', 13)} Générer 10 cartes</button>
      </div>
      ${!card
        ? `<div class="card"><div style="color:var(--text-muted);">Aucune carte en attente pour cette séance.</div></div>`
        : `
          <div class="flashcard-box" id="fc-card-click">
            <span class="subtle-badge blue" style="margin-bottom:12px;">${state.fcFlipped ? 'Réponse' : 'Rappel actif'} • Page ${card.page_source || 1}</span>
            <div style="font-size:16px; font-weight:${state.fcFlipped ? '400' : '600'}; line-height:1.6;">
              ${cleanText(state.fcFlipped ? card.verso : card.recto)}
            </div>
          </div>
          ${state.fcFlipped
            ? `<div class="rating-grid">
                <button type="button" class="btn-danger" data-rate="a_revoir">Oublié (10m)</button>
                <button type="button" class="btn-outline" data-rate="difficile">Difficile (1j)</button>
                <button type="button" class="btn-outline" data-rate="bien">Consolidé (3j+)</button>
                <button type="button" class="btn-primary" data-rate="facile">Stable (7j+)</button>
              </div>`
            : `<div style="text-align:center; margin-top:12px;"><button type="button" class="btn-primary" id="fc-flip-btn">Vérifier la réponse</button></div>`
          }
        `
      }
    </div>
  `;

  box.querySelector('#fc-card-click')?.addEventListener('click', () => { state.fcFlipped = !state.fcFlipped; renderFlashcardsCenter(box, d); });
  box.querySelector('#fc-flip-btn')?.addEventListener('click', () => { state.fcFlipped = true; renderFlashcardsCenter(box, d); });
  renderMathInElementSafe(box);
  box.querySelector('#fc-gen-ai')?.addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    await api(`/api/cours/${d.cours.id}/cartes`, { method: 'POST', body: JSON.stringify({ notion_id: state.activeNotionId }) });
    const res = await api(`/api/cours/${d.cours.id}/cartes`);
    state.flashcards = res.cartes_seance || [];
    state.fcIndex = 0;
    state.fcFlipped = false;
    renderFlashcardsCenter(box, d);
    showToast('Nouvelles cartes FSRS créées.');
  });
  box.querySelectorAll('[data-rate]').forEach(btn => {
    btn.addEventListener('click', async () => {
      await api('/api/cartes/revision', { method: 'POST', body: JSON.stringify({ carte_id: card.id, choix: btn.dataset.rate, duree_minutes: 1 }) });
      if (btn.dataset.rate === 'a_revoir') state.flashcards.push(card);
      state.fcIndex = (state.fcIndex + 1) % Math.max(1, state.flashcards.length);
      state.fcFlipped = false;
      sensory.playEarcon('success');
      renderFlashcardsCenter(box, d);
    });
  });
}

function renderQuizCenter(box, d) {
  const qz = state.currentQuiz;
  const sub = state.quizSubmitted;

  box.innerHTML = `
    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:14px;">
      <select id="qz-scope" class="field" style="padding:6px 10px; border-radius:6px; background:var(--bg-input); border:1px solid var(--border-strong);">
        <option value="">Document entier</option>
        ${d.notions.map(n => `<option value="${n.id}" ${n.id === state.activeNotionId ? 'selected' : ''}>${cleanText(n.titre)}</option>`).join('')}
      </select>
      <select id="qz-nb" class="field" style="padding:6px 10px; border-radius:6px; background:var(--bg-input); border:1px solid var(--border-strong);">
        <option value="5">5 questions</option>
        <option value="10">10 questions</option>
      </select>
      <button type="button" class="btn-primary btn-sm" id="qz-start-btn">${icon('play', 13)} Démarrer le quiz</button>
    </div>
    ${!qz
      ? `<div class="card"><div style="color:var(--text-muted); font-size:13px;">L'évaluation par rappel actif (Roediger & Karpicke) mesure ta compréhension réelle et met à jour ta maîtrise chapitre par chapitre.</div></div>`
      : `
        ${sub ? `<div class="card" style="margin-bottom:12px;"><div style="font-weight:600; font-size:15px;">Score : ${sub.tentative.score_sur_20} / 20</div><div style="color:var(--text-muted); font-size:12.5px; margin-top:4px;">${cleanText(sub.recommandations.join(' • ') || 'Évaluation enregistrée.')}</div></div>` : ''}
        ${qz.questions.map((q, i) => {
          const chosen = state.quizAnswers[q.id];
          const reveal = Boolean(sub) || Boolean(chosen);
          return `
            <div class="card" style="margin-bottom:10px;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                <span class="subtle-badge">Question ${i + 1} • Page ${q.page_source}</span>
                <button type="button" class="btn-outline btn-xs" data-qz-jump="${q.page_source}">${icon('crosshair', 12)} Voir dans le PDF</button>
              </div>
              <p style="font-weight:500; margin:0 0 10px;">${cleanText(q.enonce)}</p>
              ${q.choix.map(ch => {
                let cls = chosen === ch ? 'selected' : '';
                if (reveal) {
                  if (ch === q.bonne_reponse) cls = 'correct';
                  else if (chosen === ch) cls = 'wrong';
                }
                return `<button type="button" class="quiz-choice ${cls}" data-qid="${q.id}" data-ch="${escapeHtml(ch)}" ${sub ? 'disabled' : ''}>${cleanText(ch)}</button>`;
              }).join('')}
              ${reveal ? `<div style="font-size:12px; color:var(--text-muted); margin-top:6px;">${cleanText(q.explication)}</div>` : ''}
            </div>
          `;
        }).join('')}
        ${!sub ? `<button type="button" class="btn-primary" id="qz-finish-btn">Valider mes réponses</button>` : ''}
      `
    }
  `;

  box.querySelector('#qz-start-btn')?.addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    const notion_id = box.querySelector('#qz-scope').value || null;
    const nb_questions = Number(box.querySelector('#qz-nb').value);
    const res = await api('/api/quiz/generer', { method: 'POST', body: JSON.stringify({ cours_id: d.cours.id, notion_id, nb_questions, mode: 'entrainement', langue: state.lang }) });
    state.currentQuiz = res.quiz;
    state.quizAnswers = {};
    state.quizSubmitted = null;
    state.quizStartMs = Date.now();
    renderQuizCenter(box, d);
  });
  box.querySelectorAll('.quiz-choice').forEach(b => b.addEventListener('click', () => {
    state.quizAnswers[b.dataset.qid] = b.dataset.ch;
    renderQuizCenter(box, d);
  }));
  box.querySelectorAll('[data-qz-jump]').forEach(b => b.addEventListener('click', () => aller_a({ page: Number(b.dataset.qzJump), force: true })));
  box.querySelector('#qz-finish-btn')?.addEventListener('click', async () => {
    const duree_s = Math.round((Date.now() - state.quizStartMs) / 1000);
    state.quizSubmitted = await api('/api/quiz/soumettre', { method: 'POST', body: JSON.stringify({ quiz_id: state.currentQuiz.id, reponses: state.quizAnswers, duree_s }) });
    sensory.playEarcon('success');
    await refreshCoreData();
    renderQuizCenter(box, d);
  });
  renderMathInElementSafe(box);
}

function bindStudyEvents(root) {
  const reader = root.querySelector('#reader-scroll-container');
  reader?.addEventListener('wheel', () => { state.lastUserScrollAt = Date.now(); }, { passive: true });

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
        sensory.speakStandalone(msgObj.texte_reponse, {
          onFinished: () => {
            if (speakingMsgId === msgId) speakingMsgId = null;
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
    onStatusChange: (_st, title, sub) => {
      if (titleEl && title) titleEl.textContent = stripKeyboardEmojis(title);
      if (subEl && sub) subEl.textContent = stripKeyboardEmojis(sub);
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

// ================= 5. COMPOSITION CHRONOMÉTRÉE (1H À 4H) =================
async function loadAndRenderComposition(root) {
  const [data, protRes] = await Promise.all([
    api('/api/compositions'),
    state.apcPrototypes ? Promise.resolve({ prototypes: state.apcPrototypes }) : api('/api/epreuves/prototypes').catch(() => ({ prototypes: [] }))
  ]);
  state.compositionsData = data;
  state.apcPrototypes = protRes.prototypes || [];
  state.serverClockOffsetMs = data.heure_serveur - Date.now();
  const ongoing = data.compositions.find(c => c.statut === 'en_cours' || c.statut === 'a_rendre');
  if (ongoing) state.activeComp = ongoing;
  renderCompositionStudio(root);
}

function renderCompositionStudio(root) {
  clearInterval(state.compInterval);
  const { epreuves, compositions } = state.compositionsData;
  const active = state.activeComp;
  const lastGraded = compositions.find(c => c.statut === 'corrigee');

  if (active && (active.statut === 'en_cours' || active.statut === 'a_rendre')) {
    const draftVal = state.examDrafts[active.id] ?? active.copie_texte ?? '';
    const countWords = txt => (txt.trim() ? txt.trim().split(/\s+/).length : 0);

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
            <div id="exam-enonce-body" style="font-size:${state.examZoom}%; line-height:1.72; white-space:pre-wrap;">${cleanText(active.enonce)}</div>
          </div>

          <div class="card">
            <div class="section-label">
              <span>Rédaction & remise de la copie</span>
              <span class="subtle-badge">Barème strict sur 20</span>
            </div>
            <textarea id="exam-live-answer" class="exam-answer-pad" rows="13" placeholder="Rédige clairement tes réponses exercice par exercice (données, formule, raisonnement, unités) ou joins une photo de ta feuille manuscrite…">${escapeHtml(draftVal)}</textarea>

            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
              <label class="btn-outline btn-sm" style="cursor:pointer;">
                ${icon('camera', 14)} Joindre un scan / photo
                <input type="file" id="input-copy-photo" accept="image/*" capture="environment" style="display:none;" />
              </label>
              <span id="copy-photo-status" style="font-size:12px; color:var(--green);">${state.stagedCopyImage ? 'Image jointe' : ''}</span>
            </div>
          </div>
        </div>
      </div>
    `;

    renderMathInElementSafe(root.querySelector('#exam-enonce-body'));

    const answerTa = root.querySelector('#exam-live-answer');
    const wcBadge = root.querySelector('#exam-word-count');
    answerTa?.addEventListener('input', () => {
      state.examDrafts[active.id] = answerTa.value;
      if (wcBadge) wcBadge.textContent = `${countWords(answerTa.value)} mot(s)`;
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
        document.getElementById('copy-photo-status').textContent = `Joint : ${f.name}`;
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
      btn.textContent = 'Correction stricte…';

      let correction_navigateur = null;
      try {
        const gem = await callGeminiFromBrowser({
          systemInstruction: `Évalue STRICTEMENT et honnêtement cette copie sur 20 selon 3 critères (Pertinence /8, Exactitude scientifique /8, Clarté & Unités /4). Si la copie contient du charabia clavier ou est hors-sujet, mets 0/20 avec explication claire. Zéro emoji.\n${buildLanguageDirective(state.lang)}`,
          userPrompt: `SUJET :\n${active.enonce}\n\nCOPIE :\n${copie_texte || '[Copie manuscrite jointe]'}`,
          jsonSchema: {
            type: 'OBJECT',
            properties: {
              note_sur_20: { type: 'NUMBER' },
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

      await api(`/api/compositions/${active.id}/rendre`, {
        method: 'POST',
        body: JSON.stringify({
          copie_texte: copie_texte || 'Copie manuscrite remise pour correction.',
          copie_image_dataurl: state.stagedCopyImage,
          correction_navigateur,
          langue: state.lang
        })
      });
      delete state.examDrafts[active.id];
      state.activeComp = null;
      state.stagedCopyImage = null;
      sensory.playEarcon('success');
      await loadAndRenderComposition(root);
    });
    return;
  }

  const protos = state.apcPrototypes || [];
  const selectedProto = protos[0] || null;
  const previewEp = state.generatedPreviewExam;

  root.innerHTML = `
    <div class="page-wrap">
      <section class="card" style="margin-bottom:18px;">
        <div class="section-label">
          <span>${icon('clock', 13)} ${cleanText(t('exam_realtime'))}</span>
          <label class="btn-outline btn-xs" style="cursor:pointer;">
            ${icon('uploadCloud', 12)} ${cleanText(t('exam_import_pdf'))}
            <input type="file" id="comp-import-pdf" accept=".pdf,.txt" style="display:none;" />
          </label>
        </div>
        <form id="form-launch-4h" style="display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap;">
          <label class="field" style="flex:2; min-width:220px;">
            <span>Épreuve disponible</span>
            <select id="sel-epreuve">
              ${epreuves.map(ep => `<option value="${ep.id}" ${previewEp?.id === ep.id ? 'selected' : ''}>${cleanText(ep.matiere)} — ${cleanText(ep.titre)}</option>`).join('')}
            </select>
          </label>
          <label class="field" style="flex:1; min-width:160px;">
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
        </form>
        ${protos.length && state.bibliotheque.cours.length ? `
          <div style="margin-top:14px; padding-top:14px; border-top:1px solid var(--border);">
            <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
              <span style="font-size:12px; font-weight:500; color:var(--text-main);">${cleanText(t('exam_apc_gen_label'))}</span>
              <select id="sel-apc-proto" class="field" style="flex:1; min-width:240px; padding:6px 10px; border-radius:8px; background:var(--bg-input); border:1px solid var(--border-strong); font-size:12px;">
                ${protos.map(p => `<option value="${escapeHtml(p.id)}">${cleanText(p.code_officiel)} — ${cleanText(p.titre)}</option>`).join('')}
              </select>
              <button type="button" class="btn-accent btn-sm" id="btn-gen-apc-epreuve">${icon('sparkles', 13)} ${cleanText(t('exam_apc_gen_btn'))}</button>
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

      ${previewEp ? `
        <section class="card tone-blue" style="margin-bottom:18px; border-color:var(--accent-border);">
          <div class="section-label">
            <span style="color:var(--accent);">${icon('sparkles', 13)} Épreuve générée prête à composer : ${cleanText(previewEp.titre)}</span>
            <button type="button" class="btn-primary btn-sm" id="btn-start-generated-now">${icon('play', 13)} Démarrer cette composition</button>
          </div>
          <div style="max-height:240px; overflow-y:auto; font-size:13px; line-height:1.62; white-space:pre-wrap; padding:10px 12px; border-radius:8px; background:var(--bg-panel); border:1px solid var(--border);">${cleanText(previewEp.enonce)}</div>
        </section>
      ` : ''}

      ${lastGraded ? renderGradedSplitView(lastGraded) : ''}
    </div>
  `;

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
    const protoId = root.querySelector('#sel-apc-proto')?.value || 'proto_minesec_sequence_apc';
    const targetCoursId = state.activeCoursId || state.bibliotheque.cours[0]?.id;
    if (!targetCoursId) return showToast('Importe d’abord un document de cours.');
    btn.disabled = true;
    btn.textContent = 'Génération épreuve…';
    try {
      const genRes = await api('/api/epreuves/generer-apc', {
        method: 'POST',
        body: JSON.stringify({ cours_id: targetCoursId, prototype_id: protoId, langue: state.lang })
      });
      state.generatedPreviewExam = genRes.epreuve || null;
      sensory.playEarcon('success');
      showToast('Épreuve prête : vérifie l’aperçu ci-dessous puis clique sur Démarrer.');
      await loadAndRenderComposition(root);
    } catch (err) {
      showToast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelector('#comp-import-pdf')?.addEventListener('change', async e => {
    const f = e.target.files?.[0];
    if (!f) return;
    showToast('Lecture du sujet PDF…');
    const { pages } = await extractFilePages(f);
    const imp = await api('/api/epreuves', {
      method: 'POST',
      body: JSON.stringify({
        titre: f.name.replace(/\.[^.]+$/, ''),
        matiere: 'Cours importé',
        enonce: pages.map(p => `[Page ${p.page}]\n${p.text}`).join('\n\n')
      })
    });
    state.generatedPreviewExam = imp.epreuve || null;
    await loadAndRenderComposition(root);
    showToast('Sujet ajouté et affiché en aperçu.');
  });

  root.querySelector('#btn-debrief-tutor')?.addEventListener('click', () => {
    state.view = 'etude';
    renderApp().then(() => {
      askNeuroCognitiveTutor(`Analysons ma dernière copie (${lastGraded.correction?.note_sur_20}/20) sur « ${lastGraded.titre_epreuve} » étape par étape.`, false);
    });
  });
}

function renderGradedSplitView(comp) {
  const c = comp.correction || {};
  const noteVal = Number(c.note_sur_20 ?? 0);
  const noteTone = noteVal >= 12 ? 'green' : noteVal >= 8 ? 'blue' : 'amber';
  return `
    <div class="bento-grid-2">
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
              <div style="font-size:12px; margin-bottom:4px;">${cleanText(b)}</div>
              <div class="prog-bar"><div class="prog-fill blue" style="width:${Math.max(2, pct)}%"></div></div>
            </div>
          `;
        }).join('')}

        <div style="font-size:12px; font-weight:600; margin:12px 0 6px;">Points maîtrisés</div>
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          ${(c.points_forts || []).map(pf => `<span class="subtle-badge green">${cleanText(pf)}</span>`).join('')}
        </div>

        <div style="font-size:12px; font-weight:600; margin:12px 0 6px;">Critères / Axes à corriger</div>
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          ${(c.erreurs_types || []).map(er => `<span class="subtle-badge amber">${cleanText(er)}</span>`).join('')}
        </div>

        <ol style="margin:12px 0 14px; padding-left:18px; font-size:12.5px; line-height:1.6;">
          ${(c.conseils || []).map(cs => `<li>${cleanText(cs)}</li>`).join('')}
        </ol>

        <button type="button" class="btn-outline btn-sm" id="btn-debrief-tutor">Reprendre les erreurs avec le tuteur</button>
      </section>

      <section class="card">
        <div class="section-label"><span>Copie remise</span></div>
        ${comp.copie_image_dataurl ? `<img src="${comp.copie_image_dataurl}" alt="Copie" style="width:100%; border-radius:8px; margin-bottom:10px;" />` : ''}
        <div class="copy-sheet">
          <div style="white-space:pre-wrap;">${cleanText(comp.copie_texte)}</div>
        </div>
      </section>
    </div>
  `;
}

// ================= 6. PLANNING HEBDOMADAIRE 100% CRÉÉ ET PERSONNALISABLE PAR L'APPRENANT =================
function renderEditablePlanning(root) {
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

  root.innerHTML = `
    <div class="page-wrap">
      <!-- Barre de création directe par l'apprenant -->
      <section class="card" style="margin-bottom:16px;">
        <div class="section-label">
          <span>${icon('calendar', 13)} Construire mon planning de la semaine</span>
          <button type="button" class="btn-outline btn-xs" id="plan-clear-all">Vider la grille</button>
        </div>
        <form id="form-add-slot" style="display:flex; gap:8px; align-items:flex-end; flex-wrap:wrap;">
          <label class="field" style="min-width:105px;">
            <span>Jour</span>
            <select id="plan-day">
              ${days.map(d => `<option value="${d}">${d}</option>`).join('')}
            </select>
          </label>
          <label class="field" style="min-width:105px;">
            <span>Horaire</span>
            <input id="plan-time" type="time" value="16:00" required />
          </label>
          <label class="field" style="flex:1; min-width:150px;">
            <span>Matière ou objectif</span>
            <input id="plan-subj" type="text" list="plan-subj-list" value="${cleanText(subjects[0] || 'Physique')}" placeholder="Ex : Physique Chapitre 3" required />
            <datalist id="plan-subj-list">
              ${subjects.map(s => `<option value="${cleanText(s)}"></option>`).join('')}
            </datalist>
          </label>
          <label class="field" style="flex:1; min-width:165px;">
            <span>Mécanisme cognitif</span>
            <select id="plan-mech">
              ${mechanisms.map(m => `<option value="${m}">${m}</option>`).join('')}
            </select>
          </label>
          <button type="submit" class="btn-primary">${icon('plus', 13)} Ajouter au planning</button>
        </form>
      </section>

      <!-- Grille interactive 7 jours : cliquer sur + pour ajouter, cliquer sur un créneau pour lancer / valider / supprimer -->
      <section class="card">
        <div class="section-label">
          <span>Grille interactive (clique sur une case vide pour ajouter ou sur une séance pour l'ouvrir)</span>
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

  root.querySelector('#form-add-slot')?.addEventListener('submit', e => {
    e.preventDefault();
    const day = root.querySelector('#plan-day').value;
    const time = root.querySelector('#plan-time').value || '16:00';
    const subject = root.querySelector('#plan-subj').value.trim();
    const mechanism = root.querySelector('#plan-mech').value;
    if (!subject) return;

    state.schedule = state.schedule.filter(s => !(s.day === day && s.time === time));
    state.schedule.push({ id: `s_${Date.now()}`, day, time, subject, mechanism, done: false });
    saveCustomSchedule(state.schedule);
    renderEditablePlanning(root);
    showToast(`Créneau ajouté (${day} à ${time}).`);
  });

  root.querySelectorAll('[data-empty-day]').forEach(btn => {
    btn.addEventListener('click', () => {
      const day = btn.dataset.emptyDay;
      const time = btn.dataset.emptyTime;
      const daySel = root.querySelector('#plan-day');
      const timeInp = root.querySelector('#plan-time');
      if (daySel) daySel.value = day;
      if (timeInp) timeInp.value = time;
      const subj = root.querySelector('#plan-subj').value.trim() || subjects[0] || 'Révision';
      const mech = root.querySelector('#plan-mech').value;
      state.schedule.push({ id: `s_${Date.now()}`, day, time, subject: subj, mechanism: mech, done: false });
      saveCustomSchedule(state.schedule);
      renderEditablePlanning(root);
    });
  });

  root.querySelectorAll('[data-toggle-done]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const s = state.schedule.find(x => x.id === btn.dataset.toggleDone);
      if (s) {
        s.done = !s.done;
        saveCustomSchedule(state.schedule);
        renderEditablePlanning(root);
      }
    });
  });

  root.querySelectorAll('[data-del-slot]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      state.schedule = state.schedule.filter(x => x.id !== btn.dataset.delSlot);
      saveCustomSchedule(state.schedule);
      renderEditablePlanning(root);
    });
  });

  root.querySelectorAll('[data-open-slot]').forEach(el => {
    el.addEventListener('click', () => {
      const s = state.schedule.find(x => x.id === el.dataset.openSlot);
      if (!s) return;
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

  root.querySelector('#plan-clear-all')?.addEventListener('click', () => {
    state.schedule = [];
    saveCustomSchedule(state.schedule);
    renderEditablePlanning(root);
  });
}

// ================= 7. DOCUMENTS PDF =================
function renderBibliotheque(root) {
  const { dossiers, cours } = state.bibliotheque;
  const shownCours = state.activeDossierId ? cours.filter(c => c.dossier_id === state.activeDossierId) : cours;

  root.innerHTML = `
    <div class="page-wrap">
      <div class="bento-grid-2">
        <section class="card">
          <div class="section-label"><span>${icon('library', 13)} Documents indexés (${shownCours.length})</span></div>
          ${shownCours.map(c => {
            const d = dossiers.find(x => x.id === c.dossier_id);
            return `
              <div class="list-row">
                <div style="display:flex; align-items:flex-start; gap:10px; min-width:0;">
                  <span style="color:var(--text-muted); margin-top:2px;">${icon('fileText', 16)}</span>
                  <div style="min-width:0;">
                    <div style="font-weight:500;">${cleanText(c.titre)}</div>
                    <div style="font-size:11.5px; color:var(--text-muted);">
                      ${cleanText(d?.nom || 'Cours')} • ${c.nb_pages} pages • ${c.nb_notions} chapitres
                    </div>
                  </div>
                </div>
                <div style="display:flex; gap:6px; flex-shrink:0;">
                  <button type="button" class="btn-outline btn-sm" data-bib-fiches="${c.id}">Fiches</button>
                  <button type="button" class="btn-primary btn-sm" data-bib-open="${c.id}">Étudier</button>
                </div>
              </div>
            `;
          }).join('')}
        </section>

        <section class="card" style="display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center; border-style:dashed; cursor:pointer;" id="bib-big-drop">
          <div style="color:var(--text-muted); margin-bottom:8px;">${icon('uploadCloud', 28)}</div>
          <div style="font-weight:600; margin-bottom:4px;">Ajouter un document PDF</div>
          <div style="font-size:12.5px; color:var(--text-muted); max-width:320px; margin-bottom:14px;">Manuels, polycopiés ou sujets jusqu'à 200 pages avec rendu visuel direct, dossiers cognitifs et exercices progressifs.</div>
          <button type="button" class="btn-primary btn-sm">Choisir un fichier</button>
        </section>
      </div>
    </div>
  `;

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
          <div class="section-label"><span>${icon('sliders', 13)} Ce que règle ton profil personnel WISE</span></div>
          <p style="font-size:12.5px; color:var(--text-muted); line-height:1.6; margin:0 0 12px;">
            Tes réglages d’âge, de palier (1 à 5) et de langue ajustent en temps réel le niveau de langage du tuteur, la profondeur des fiches et la complexité des exercices générés à partir de tes documents.
          </p>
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
              <div>
                <button type="submit" class="btn-outline btn-sm">${icon('key', 13)} Enregistrer et vérifier</button>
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
    const { pages, pdfBase64, type } = await extractFilePages(stagedPdf, setP);
    setP(65, 'Analyse de la matière et des chapitres…');
    const titre = document.getElementById('input-cours-titre').value.trim();
    const rawDossierVal = document.getElementById('select-cours-dossier').value;
    const dossier_id = rawDossierVal === 'auto' ? 'auto' : Number(rawDossierVal);
    const res = await api('/api/cours', { method: 'POST', body: JSON.stringify({ titre, dossier_id, type_fichier: type, pages_extraites: pages, pdf_base64: pdfBase64 }) });
    if (res.matiere_detectee && rawDossierVal === 'auto') {
      showToast(`Matière détectée automatiquement : ${res.matiere_detectee}`);
    }
    if (res.dossier_id) state.activeDossierId = res.dossier_id;
    if (!res.doublon) {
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

  const topThemeBtn = document.getElementById('btn-topbar-theme');
  if (topThemeBtn) {
    topThemeBtn.innerHTML = `${icon('sunMoon', 13)} <span>${cleanText(normalized === 'dark' ? t('theme_night_active') : t('theme_day'))}</span>`;
  }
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
document.getElementById('btn-topbar-theme')?.addEventListener('click', toggleTheme);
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
renderApp();
