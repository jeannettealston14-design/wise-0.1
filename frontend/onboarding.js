// Parcours de configuration guidé au premier lancement (5 étapes cliquables)
import { SUPPORTED_LANGUAGES } from './i18n.js';
import { AGE_BRACKETS, saveLearnerCalibration } from './cognitive-engine.js';
import { GEMINI_VOICE_PRESETS, sensory } from './voice-engine.js';
import { icon } from './icons.js';

const COUNTRY_SYSTEMS = [
  { id: 'Cameroun (MINESEC APC)', pays: 'Cameroun', systeme: 'MINESEC / OBC APC', title: 'Cameroun — MINESEC APC', desc: 'BEPC, Probatoire, Baccalauréat C/D/E/A/TI' },
  { id: 'Cameroun (GCE O/A-Level)', pays: 'Cameroun', systeme: 'GCE Board O/A-Level', title: 'Cameroun — GCE Anglophone', desc: 'Ordinary & Advanced Level Mock Papers' },
  { id: 'Cameroun (MINEDUB CEP)', pays: 'Cameroun', systeme: 'MINEDUB Primaire / CEP', title: 'Cameroun — Primaire / CEP', desc: 'Savoirs de base & situations d’intégration' },
  { id: 'Afrique francophone / France', pays: 'Afrique francophone', systeme: 'Bac / Brevet Francophone', title: 'Afrique francophone / France', desc: 'Sénégal, Côte d’Ivoire, Gabon, France, Maroc…' },
  { id: 'Université & Grandes Écoles', pays: 'Cameroun', systeme: 'Université LMD / Ingénieurs', title: 'Supérieur — Université LMD', desc: 'Licence, Master, Médecine, Écoles d’Ingénieurs' },
  { id: 'Concours & Autodidacte Intl', pays: 'International', systeme: 'Multi-Domaines & Concours', title: 'Concours & Toutes Disciplines', desc: 'Droit, Gestion, Informatique, IB / AP, Certification' }
];

const CYCLE_LEVELS = [
  { id: 'Primaire (CM1-CM2 / CEP)', tag: 'Éducation de base', ageDefault: '6_11', tier: 1 },
  { id: 'Collège (3e / BEPC)', tag: '1er cycle secondaire', ageDefault: '12_15', tier: 2 },
  { id: 'Lycée (Probatoire / Terminale Bac)', tag: '2nd cycle & examen d’État', ageDefault: '16_18', tier: 3 },
  { id: 'Université / Prépa / Grande École', tag: 'Supérieur LMD', ageDefault: '19_24', tier: 4 },
  { id: 'Formation Pro / Concours / Chercheur', tag: 'Expertise & transfert', ageDefault: '25_plus', tier: 5 }
];

const STUDY_GOALS = [
  { id: 'Reussir un examen officiel', title: 'Réussir un examen officiel', desc: 'BEPC, Probatoire, Bac, GCE, CEP ou Partiel LMD' },
  { id: 'Comprendre mes PDF en profondeur', title: 'Comprendre mes PDF en profondeur', desc: 'Étude côte-à-côte, schémas et explications visuelles' },
  { id: 'Maitriser exercices & compositions', title: 'Maîtriser exercices & compositions', desc: 'Échelle progressive du cours vers les annales' },
  { id: 'Memorisation active FSRS-6', title: 'Mémorisation longue durée (FSRS-6)', desc: 'Révisions espacées ciblées sans oubli' }
];

export function shouldAutoLaunchOnboarding() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('onboarding') === '1') return true;
  return localStorage.getItem('ap_onboarding_done') !== '1';
}

export function openOnboardingWizard(ctx, { force = false } = {}) {
  if (!force && !shouldAutoLaunchOnboarding()) return;
  const host = document.getElementById('onboarding-modal');
  if (!host) return;

  const { state, api, escapeHtml, applyUILanguage, applyTheme, populateVoicePicker, syncTopbarCalibrationBadge, showToast, openUploadModal, renderApp } = ctx;
  const userObj = state.accueil?.utilisateur || {};

  const draft = {
    step: 1,
    langue: state.lang || 'fr',
    voix: sensory.preferredVoiceURI || GEMINI_VOICE_PRESETS[0]?.id || 'gemini:Sulafat',
    systemIdx: 0,
    niveau: userObj.niveau || 'Terminale',
    objectif: STUDY_GOALS[0].id,
    ageId: state.calibration?.ageId || '16_18',
    tier: Number(state.calibration?.currentTier) || 3,
    prenom: userObj.prenom || 'Charles',
    theme: document.documentElement.dataset.theme || 'light',
    openUploadAfter: false
  };

  // Pré-sélectionne l'item système le plus proche du profil existant
  const matchedSysIdx = COUNTRY_SYSTEMS.findIndex(s =>
    String(userObj.pays || '').toLowerCase().includes(s.pays.toLowerCase())
  );
  if (matchedSysIdx >= 0) draft.systemIdx = matchedSysIdx;

  host.classList.remove('hidden');

  const closeWizard = (markDone = true) => {
    host.classList.add('hidden');
    host.innerHTML = '';
    if (markDone) localStorage.setItem('ap_onboarding_done', '1');
    const url = new URL(window.location.href);
    if (url.searchParams.has('onboarding')) {
      url.searchParams.delete('onboarding');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  };

  const renderStep = () => {
    const stepLabels = ['Langue & Voix', 'Système scolaire', 'Cycle & Objectif', 'Calibrage cognitif', 'Profil & Démarrage'];
    const dots = stepLabels.map((lbl, idx) => {
      const n = idx + 1;
      const cls = n === draft.step ? 'active' : (n < draft.step ? 'done' : '');
      return `<div class="onboard-step-pill ${cls}"><span>${n}</span><small>${escapeHtml(lbl)}</small></div>`;
    }).join('');

    let bodyHtml = '';
    if (draft.step === 1) {
      bodyHtml = `
        <h2 class="onboard-title">Bienvenue dans WISE</h2>
        <p class="onboard-sub">Choisis ta langue d’interface et la voix humaine de ton mentor avant d’ouvrir l’espace d’étude.</p>
        <div class="onboard-label">Langue principale</div>
        <div class="onboard-choice-grid cols-3">
          ${SUPPORTED_LANGUAGES.filter(l => l.code !== 'auto').map(l => `
            <button type="button" class="onboard-choice-card ${draft.langue === l.code ? 'selected' : ''}" data-pick-lang="${escapeHtml(l.code)}">
              <strong>${escapeHtml(l.label)}</strong>
              <span>Interface, fiches & tuteur</span>
            </button>
          `).join('')}
        </div>
        <div class="onboard-label" style="margin-top:14px;">Voix neuronale Gemini</div>
        <div class="onboard-choice-grid cols-2">
          ${GEMINI_VOICE_PRESETS.slice(0, 4).map(v => `
            <button type="button" class="onboard-choice-card ${draft.voix === v.id ? 'selected' : ''}" data-pick-voice="${escapeHtml(v.id)}">
              <strong>${escapeHtml(v.label)}</strong>
              <span>Synthèse vocale naturelle</span>
            </button>
          `).join('')}
        </div>
      `;
    } else if (draft.step === 2) {
      bodyHtml = `
        <h2 class="onboard-title">Programme & Référentiel</h2>
        <p class="onboard-sub">WISE aligne tes fiches de révision, les annales web et les épreuves sur le système exact de ton examen.</p>
        <div class="onboard-choice-grid cols-2">
          ${COUNTRY_SYSTEMS.map((s, idx) => `
            <button type="button" class="onboard-choice-card ${draft.systemIdx === idx ? 'selected' : ''}" data-pick-sys="${idx}">
              <strong>${escapeHtml(s.title)}</strong>
              <span>${escapeHtml(s.desc)}</span>
            </button>
          `).join('')}
        </div>
      `;
    } else if (draft.step === 3) {
      bodyHtml = `
        <h2 class="onboard-title">Cycle d’étude & Priorité</h2>
        <p class="onboard-sub">Sélectionne ton niveau actuel et ce que tu veux accomplir en premier.</p>
        <div class="onboard-label">Classe / Cycle</div>
        <div class="onboard-choice-grid cols-2">
          ${CYCLE_LEVELS.map(c => `
            <button type="button" class="onboard-choice-card ${draft.niveau === c.id ? 'selected' : ''}" data-pick-cycle="${escapeHtml(c.id)}" data-pick-age="${escapeHtml(c.ageDefault)}" data-pick-tier="${c.tier}">
              <strong>${escapeHtml(c.id)}</strong>
              <span>${escapeHtml(c.tag)}</span>
            </button>
          `).join('')}
        </div>
        <div class="onboard-label" style="margin-top:14px;">Objectif principal</div>
        <div class="onboard-choice-grid cols-2">
          ${STUDY_GOALS.map(g => `
            <button type="button" class="onboard-choice-card ${draft.objectif === g.id ? 'selected' : ''}" data-pick-goal="${escapeHtml(g.id)}">
              <strong>${escapeHtml(g.title)}</strong>
              <span>${escapeHtml(g.desc)}</span>
            </button>
          `).join('')}
        </div>
      `;
    } else if (draft.step === 4) {
      bodyHtml = `
        <h2 class="onboard-title">Calibrage cognitif initial</h2>
        <p class="onboard-sub">Adapte la densité des explications, l’autonomie des indices et la rigueur scientifique à ton profil.</p>
        <div class="onboard-choice-grid cols-2">
          ${AGE_BRACKETS.map(a => `
            <button type="button" class="onboard-choice-card ${draft.ageId === a.id ? 'selected' : ''}" data-pick-age-bracket="${escapeHtml(a.id)}">
              <strong>${escapeHtml(a.label)}</strong>
              <span>${escapeHtml(a.vocab)}</span>
            </button>
          `).join('')}
        </div>
      `;
    } else {
      const chosenSys = COUNTRY_SYSTEMS[draft.systemIdx] || COUNTRY_SYSTEMS[0];
      bodyHtml = `
        <h2 class="onboard-title">Dernière étape avant de démarrer</h2>
        <p class="onboard-sub">Vérifie ton prénom et l’apparence de ton espace, puis lance ta première session.</p>
        <div class="form-row-2" style="margin-bottom:12px;">
          <label class="field">
            <span>Ton prénom</span>
            <input id="onboard-prenom-inp" type="text" value="${escapeHtml(draft.prenom)}" placeholder="Ex : Charles" />
          </label>
          <div class="field">
            <span>Apparence visuelle</span>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn-outline btn-sm ${draft.theme === 'light' ? 'btn-primary' : ''}" data-pick-theme="light">Clair (Papier)</button>
              <button type="button" class="btn-outline btn-sm ${draft.theme === 'dark' ? 'btn-primary' : ''}" data-pick-theme="dark">Sombre (Studio)</button>
            </div>
          </div>
        </div>
        <div class="onboard-summary-box">
          <div><strong>Référentiel :</strong> ${escapeHtml(chosenSys.title)} (${escapeHtml(draft.niveau)})</div>
          <div><strong>Objectif :</strong> ${escapeHtml(draft.objectif)}</div>
        </div>
        <div class="onboard-choice-grid cols-2" style="margin-top:12px;">
          <button type="button" class="onboard-choice-card ${!draft.openUploadAfter ? 'selected' : ''}" data-pick-start="workspace">
            <strong>Entrer dans l’espace d’étude</strong>
            <span>Accéder au suivi, PDF, fiches et épreuves</span>
          </button>
          <button type="button" class="onboard-choice-card ${draft.openUploadAfter ? 'selected' : ''}" data-pick-start="upload">
            <strong>Importer un cours juste après</strong>
            <span>Ouvrir la fenêtre PDF / Audio / Photo OCR</span>
          </button>
        </div>
      `;
    }

    host.innerHTML = `
      <div class="modal-card onboarding-card">
        <div class="onboard-top-bar">
          <div class="onboard-brand">${icon('brain', 16)} <span>Configuration WISE</span></div>
          <button type="button" id="onboard-skip-btn" class="btn-outline btn-xs">Passer</button>
        </div>
        <div class="onboard-steps-strip">${dots}</div>
        <div class="onboard-body">${bodyHtml}</div>
        <div class="modal-actions" style="margin-top:16px; justify-content:space-between;">
          <button type="button" id="onboard-prev-btn" class="btn-outline" ${draft.step === 1 ? 'disabled' : ''}>Retour</button>
          <div style="font-size:12px; color:var(--text-muted);">Étape ${draft.step} / 5</div>
          <button type="button" id="onboard-next-btn" class="btn-primary">${draft.step < 5 ? 'Continuer' : 'Démarrer WISE'}</button>
        </div>
      </div>
    `;

    host.querySelectorAll('[data-pick-lang]').forEach(el => {
      el.addEventListener('click', async () => {
        draft.langue = el.dataset.pickLang;
        await applyUILanguage(draft.langue, false);
        renderStep();
      });
    });

    host.querySelectorAll('[data-pick-voice]').forEach(el => {
      el.addEventListener('click', () => {
        draft.voix = el.dataset.pickVoice;
        sensory.preferredVoiceURI = draft.voix;
        localStorage.setItem('ap_voice_uri', draft.voix);
        populateVoicePicker?.();
        renderStep();
      });
    });

    host.querySelectorAll('[data-pick-sys]').forEach(el => {
      el.addEventListener('click', () => {
        draft.systemIdx = Number(el.dataset.pickSys);
        renderStep();
      });
    });

    host.querySelectorAll('[data-pick-cycle]').forEach(el => {
      el.addEventListener('click', () => {
        draft.niveau = el.dataset.pickCycle;
        if (el.dataset.pickAge) draft.ageId = el.dataset.pickAge;
        if (el.dataset.pickTier) draft.tier = Number(el.dataset.pickTier);
        renderStep();
      });
    });

    host.querySelectorAll('[data-pick-goal]').forEach(el => {
      el.addEventListener('click', () => {
        draft.objectif = el.dataset.pickGoal;
        renderStep();
      });
    });

    host.querySelectorAll('[data-pick-age-bracket]').forEach(el => {
      el.addEventListener('click', () => {
        draft.ageId = el.dataset.pickAgeBracket;
        const mapTier = { '6_11': 1, '12_15': 2, '16_18': 3, '19_24': 4, '25_plus': 5 };
        draft.tier = mapTier[draft.ageId] || 3;
        renderStep();
      });
    });

    host.querySelectorAll('[data-pick-theme]').forEach(el => {
      el.addEventListener('click', () => {
        draft.theme = el.dataset.pickTheme;
        applyTheme(draft.theme);
        renderStep();
      });
    });

    host.querySelectorAll('[data-pick-start]').forEach(el => {
      el.addEventListener('click', () => {
        draft.openUploadAfter = el.dataset.pickStart === 'upload';
        renderStep();
      });
    });

    host.querySelector('#onboard-prenom-inp')?.addEventListener('input', e => {
      draft.prenom = e.target.value;
    });

    host.querySelector('#onboard-skip-btn')?.addEventListener('click', () => closeWizard(true));
    host.querySelector('#onboard-prev-btn')?.addEventListener('click', () => {
      if (draft.step > 1) {
        draft.step -= 1;
        renderStep();
      }
    });

    host.querySelector('#onboard-next-btn')?.addEventListener('click', async () => {
      if (draft.step < 5) {
        draft.step += 1;
        renderStep();
        return;
      }
      const chosenSys = COUNTRY_SYSTEMS[draft.systemIdx] || COUNTRY_SYSTEMS[0];
      state.calibration.ageId = draft.ageId;
      state.calibration.currentTier = draft.tier;
      state.calibration.targetTier = Math.min(5, draft.tier + 1);
      saveLearnerCalibration(state.calibration);
      syncTopbarCalibrationBadge?.();

      try {
        await api('/api/utilisateur/profil', {
          method: 'POST',
          body: JSON.stringify({
            prenom: String(draft.prenom || '').trim() || 'Charles',
            pays: chosenSys.pays,
            systeme_educatif: chosenSys.systeme,
            niveau: draft.niveau,
            objectif: draft.objectif,
            langue: draft.langue,
            onboarded: true
          })
        });
      } catch {}

      await applyUILanguage(draft.langue, true);
      closeWizard(true);
      sensory.playEarcon('success');
      showToast('Profil configuré avec succès.');
      await renderApp();
      if (draft.openUploadAfter) openUploadModal?.();
    });
  };

  renderStep();
}
