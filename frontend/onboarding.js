// Parcours de configuration guidé plein écran au premier lancement (5 étapes cliquables à impact réel)
import { SUPPORTED_LANGUAGES } from './i18n.js';
import { AGE_BRACKETS, saveLearnerCalibration } from './cognitive-engine.js';
import { GEMINI_VOICE_PRESETS, sensory } from './voice-engine.js';
import { icon } from './icons.js';
import { renderWiseOwlSvg, setWiseMascotState } from './wise-mascot.js';

export const COUNTRY_SYSTEMS = [
  { id: 'Cameroun (MINESEC APC)', pays: 'Cameroun', systeme: 'MINESEC / OBC APC', protoId: 'proto_minesec_apc_sciences', title: 'Cameroun — MINESEC APC', desc: 'BEPC, Probatoire, Baccalauréat C/D/E/A/TI' },
  { id: 'Cameroun (GCE O/A-Level)', pays: 'Cameroun', systeme: 'GCE Board O/A-Level', protoId: 'proto_gce_olevel_alevel', title: 'Cameroun — GCE Anglophone', desc: 'Ordinary & Advanced Level Mock Papers' },
  { id: 'Cameroun (MINEDUB CEP)', pays: 'Cameroun', systeme: 'MINEDUB Primaire / CEP', protoId: 'proto_minedub_cep_apc', title: 'Cameroun — Primaire / CEP', desc: 'Savoirs de base & situations d’intégration' },
  { id: 'Afrique francophone / France', pays: 'Afrique francophone', systeme: 'Bac / Brevet Francophone', protoId: 'proto_minesec_apc_sciences', title: 'Afrique francophone / France', desc: 'Sénégal, Côte d’Ivoire, Gabon, France, Maroc…' },
  { id: 'Université & Grandes Écoles', pays: 'Cameroun', systeme: 'Université LMD / Ingénieurs', protoId: 'proto_univ_lmd_partiel', title: 'Supérieur — Université LMD', desc: 'Licence, Master, Médecine, Écoles d’Ingénieurs' },
  { id: 'Concours & Autodidacte Intl', pays: 'International', systeme: 'Multi-Domaines & Concours', protoId: 'proto_domaine_libre_pro', title: 'Concours & Toutes Disciplines', desc: 'Droit, Gestion, Informatique, IB / AP, Certification' }
];

const CYCLE_LEVELS = [
  { id: 'Primaire (CM1-CM2 / CEP)', tag: 'Éducation de base', ageDefault: 'primaire_8_11', tier: 1 },
  { id: 'Collège (3e / BEPC)', tag: '1er cycle secondaire', ageDefault: 'college_12_14', tier: 2 },
  { id: 'Lycée (Probatoire / Terminale Bac)', tag: '2nd cycle & examen d’État', ageDefault: 'lycee_15_18', tier: 3 },
  { id: 'Université / Prépa / Grande École', tag: 'Supérieur LMD', ageDefault: 'superieur_adulte', tier: 4 },
  { id: 'Formation Pro / Concours / Chercheur', tag: 'Expertise & transfert', ageDefault: 'superieur_adulte', tier: 5 }
];

export const STUDY_GOALS = [
  { id: 'Reussir un examen officiel', title: 'Réussir un examen officiel', desc: 'Pré-configure les épreuves officielles et fiches d’annales', landingView: 'composition', ctaLabel: 'Composer une épreuve officielle' },
  { id: 'Comprendre mes PDF en profondeur', title: 'Comprendre mes PDF en profondeur', desc: 'Ouvre en priorité l’étude côte-à-côte PDF + tuteur visuel', landingView: 'etude', ctaLabel: 'Étudier le PDF en profondeur' },
  { id: 'Maitriser exercices & compositions', title: 'Maîtriser exercices & quiz', desc: 'Active l’entraînement graduel du cours vers les problèmes', landingView: 'exercices', ctaLabel: 'Lancer mes exercices graduels' },
  { id: 'Memorisation active FSRS-6', title: 'Mémorisation longue durée', desc: 'Priorise les fiches synthétiques et la révision espacée', landingView: 'fiches', ctaLabel: 'Ouvrir mes fiches & révisions' }
];

export function loadUserOnboardingPrefs() {
  try {
    const raw = localStorage.getItem('ap_user_prefs');
    if (raw) return JSON.parse(raw);
  } catch {}
  return {
    systeme: 'MINESEC / OBC APC',
    protoId: 'proto_minesec_apc_sciences',
    objectif: STUDY_GOALS[0].id,
    landingView: 'etude',
    ctaLabel: 'Étudier le PDF'
  };
}

export function shouldAutoLaunchOnboarding() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('onboarding') === '1') return true;
  return localStorage.getItem('ap_onboarding_done') !== '1';
}

export function openOnboardingWizard(ctx, { force = false } = {}) {
  if (!force && !shouldAutoLaunchOnboarding()) return;
  const host = document.getElementById('onboarding-modal');
  if (!host) return;

  const { state, api, escapeHtml, applyUILanguage, applyTheme, populateVoicePicker, syncTopbarCalibrationBadge, showToast, openUploadModal, refreshCoreData, renderApp } = ctx;
  const userObj = state.accueil?.utilisateur || {};
  const savedPrefs = loadUserOnboardingPrefs();

  const draft = {
    step: 1,
    langue: state.lang || 'fr',
    voix: sensory.preferredVoiceURI || GEMINI_VOICE_PRESETS[0]?.id || 'gemini:Sulafat',
    systemIdx: 0,
    niveau: userObj.niveau || 'Lycée (Probatoire / Terminale Bac)',
    objectif: userObj.objectif || savedPrefs.objectif || STUDY_GOALS[0].id,
    ageId: state.calibration?.ageId || 'lycee_15_18',
    tier: Number(state.calibration?.currentTier) || 3,
    prenom: userObj.prenom || 'Apprenant',
    theme: document.documentElement.dataset.theme || 'dark',
    openUploadAfter: false
  };

  const matchedSysIdx = COUNTRY_SYSTEMS.findIndex(s =>
    (userObj.systeme_educatif && s.systeme === userObj.systeme_educatif)
    || String(userObj.pays || '').toLowerCase().includes(s.pays.toLowerCase())
  );
  if (matchedSysIdx >= 0) draft.systemIdx = matchedSysIdx;

  host.classList.remove('hidden');
  let previewingVoiceId = null;

  const voiceSampleText = lang => ({
    en: 'Hello, I am WISE, your study companion. Here is a quick preview of my voice.',
    es: 'Hola, soy WISE, tu compañero de estudio. Así suena mi voz.',
    de: 'Hallo, ich bin WISE, dein Lernbegleiter. So klingt meine Stimme.',
    pt: 'Olá, eu sou WISE, seu parceiro de estudos. Esta é a minha voz.',
    ar: 'مرحباً، أنا وايز، رفيقك في الدراسة. هذا نموذج لصوتي.'
  }[lang] || 'Bonjour, je suis WISE, ton compagnon d’étude. Voici un aperçu de ma voix.');

  const closeWizard = (markDone = true) => {
    sensory.stopCurrentAudio();
    previewingVoiceId = null;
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
    const owlState = draft.step === 5 ? 'bravo' : (draft.step === 1 ? 'listening' : 'guiding');
    const dots = stepLabels.map((lbl, idx) => {
      const n = idx + 1;
      const cls = n === draft.step ? 'active' : (n < draft.step ? 'done' : '');
      return `<div class="onboard-step-pill ${cls}"><span>${n}</span><small>${escapeHtml(lbl)}</small></div>`;
    }).join('');

    let bodyHtml = '';
    if (draft.step === 1) {
      bodyHtml = `
        <h2 class="onboard-title">Bienvenue dans WISE</h2>
        <p class="onboard-sub">Chaque choix configure directement ton interface, tes épreuves officielles, ton tuteur et ta page d’entrée.</p>
        <div class="onboard-label">Langue principale (applique immédiatement à l’interface & au tuteur)</div>
        <div class="onboard-choice-grid cols-3">
          ${SUPPORTED_LANGUAGES.filter(l => l.code !== 'auto').map(l => `
            <button type="button" class="onboard-choice-card ${draft.langue === l.code ? 'selected' : ''}" data-pick-lang="${escapeHtml(l.code)}">
              <strong>${escapeHtml(l.label)}</strong>
              <span>Interface, fiches & tuteur</span>
            </button>
          `).join('')}
        </div>
        <div class="onboard-label" style="margin-top:14px;">Voix neuronale Gemini (clique « Écouter » pour tester avant de choisir)</div>
        <div class="onboard-choice-grid cols-2">
          ${GEMINI_VOICE_PRESETS.slice(0, 4).map(v => `
            <div role="button" tabindex="0" class="onboard-choice-card ${draft.voix === v.id ? 'selected' : ''}" data-pick-voice="${escapeHtml(v.id)}">
              <div style="display:flex; width:100%; align-items:center; justify-content:space-between; gap:8px;">
                <strong>${escapeHtml(v.label)}</strong>
                <button type="button" class="voice-preview-chip ${previewingVoiceId === v.id ? 'playing' : ''}" data-preview-voice="${escapeHtml(v.id)}">${previewingVoiceId === v.id ? 'Stop' : 'Écouter'}</button>
              </div>
              <span>Voix active en appel vocal</span>
            </div>
          `).join('')}
        </div>
      `;
    } else if (draft.step === 2) {
      bodyHtml = `
        <h2 class="onboard-title">Programme & Référentiel</h2>
        <p class="onboard-sub">Définit le format d’épreuve pré-sélectionné en Composition et les annales web consultées pour tes fiches.</p>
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
        <p class="onboard-sub">Adapte le niveau des épreuves et l’onglet prioritaire affiché dans ton espace WISE.</p>
        <div class="onboard-label">Classe / Cycle</div>
        <div class="onboard-choice-grid cols-2">
          ${CYCLE_LEVELS.map(c => `
            <button type="button" class="onboard-choice-card ${draft.niveau === c.id ? 'selected' : ''}" data-pick-cycle="${escapeHtml(c.id)}" data-pick-age="${escapeHtml(c.ageDefault)}" data-pick-tier="${c.tier}">
              <strong>${escapeHtml(c.id)}</strong>
              <span>${escapeHtml(c.tag)}</span>
            </button>
          `).join('')}
        </div>
        <div class="onboard-label" style="margin-top:14px;">Objectif principal (pilote ta vue prioritaire & ton bouton d’action)</div>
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
        <p class="onboard-sub">Règle la densité des explications du tuteur, le niveau d’indices et le palier affiché en barre haute.</p>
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
      const chosenGoal = STUDY_GOALS.find(g => g.id === draft.objectif) || STUDY_GOALS[0];
      bodyHtml = `
        <h2 class="onboard-title">Ton espace WISE est prêt</h2>
        <p class="onboard-sub">Vérifie ton prénom, ton thème et ton point d’entrée.</p>
        <div class="form-row-2" style="margin-bottom:12px;">
          <label class="field">
            <span>Ton prénom</span>
            <input id="onboard-prenom-inp" type="text" value="${escapeHtml(draft.prenom)}" placeholder="Ex : Apprenant" />
          </label>
          <div class="field">
            <span>Apparence visuelle</span>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn-outline btn-sm ${draft.theme === 'dark' ? 'btn-primary' : ''}" data-pick-theme="dark">Sombre</button>
              <button type="button" class="btn-outline btn-sm ${draft.theme === 'light' ? 'btn-primary' : ''}" data-pick-theme="light">Clair</button>
            </div>
          </div>
        </div>
        <div class="onboard-summary-box">
          <div><strong>Référentiel actif :</strong> ${escapeHtml(chosenSys.title)} (${escapeHtml(draft.niveau)})</div>
          <div><strong>Priorité configurée :</strong> ${escapeHtml(chosenGoal.title)} → accès direct « ${escapeHtml(chosenGoal.ctaLabel)} »</div>
        </div>
        <div class="onboard-choice-grid cols-2" style="margin-top:12px;">
          <button type="button" class="onboard-choice-card ${!draft.openUploadAfter ? 'selected' : ''}" data-pick-start="workspace">
            <strong>Ouvrir mon espace personnalisé</strong>
            <span>Tableau de suivi configuré selon tes choix</span>
          </button>
          <button type="button" class="onboard-choice-card ${draft.openUploadAfter ? 'selected' : ''}" data-pick-start="upload">
            <strong>Importer mon premier cours</strong>
            <span>Ouvrir directement l’import PDF / Audio / Photo OCR</span>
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
        <div class="onboard-owl-hero">${renderWiseOwlSvg(owlState, 54)}</div>
        <div class="onboard-steps-strip">${dots}</div>
        <div class="onboard-body">${bodyHtml}</div>
        <div class="modal-actions" style="margin-top:16px; justify-content:space-between;">
          <button type="button" id="onboard-prev-btn" class="btn-outline" ${draft.step === 1 ? 'disabled' : ''}>Retour</button>
          <div style="font-size:12px; color:var(--text-muted);">Étape ${draft.step} / 5</div>
          <button type="button" id="onboard-next-btn" class="btn-primary"><span class="auth-btn-label">${draft.step < 5 ? 'Continuer' : 'Démarrer WISE'}</span><span class="auth-btn-spinner" aria-hidden="true"></span></button>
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

    host.querySelectorAll('[data-preview-voice]').forEach(btn => {
      btn.addEventListener('click', ev => {
        ev.stopPropagation();
        const vid = btn.dataset.previewVoice;
        if (previewingVoiceId === vid) {
          sensory.stopCurrentAudio();
          previewingVoiceId = null;
          renderStep();
          return;
        }
        draft.voix = vid;
        sensory.preferredVoiceURI = vid;
        localStorage.setItem('ap_voice_uri', vid);
        populateVoicePicker?.();
        previewingVoiceId = vid;
        setWiseMascotState('speaking', 'Explication');
        renderStep();
        sensory.speakStandalone(voiceSampleText(draft.langue), {
          onFinished: () => {
            if (previewingVoiceId === vid) {
              previewingVoiceId = null;
              setWiseMascotState('listening', 'Écoute');
              if (!host.classList.contains('hidden')) renderStep();
            }
          }
        });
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
        const mapTier = { primaere_8_11: 1, primaire_8_11: 1, college_12_14: 2, lycee_15_18: 3, superieur_adulte: 4 };
        if (!draft.tier) draft.tier = mapTier[draft.ageId] || 3;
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

    host.querySelector('#onboard-next-btn')?.addEventListener('click', async ev => {
      if (draft.step < 5) {
        draft.step += 1;
        renderStep();
        return;
      }
      const prenomInp = host.querySelector('#onboard-prenom-inp');
      const cleanPrenom = String(draft.prenom || '').trim();
      if (prenomInp && cleanPrenom.length < 2) {
        prenomInp.classList.add('field-invalid');
        prenomInp.classList.remove('field-invalid-shake');
        void prenomInp.offsetWidth;
        prenomInp.classList.add('field-invalid-shake');
        prenomInp.focus();
        sensory.playEarcon('tap');
        return;
      }
      const nextBtn = ev.currentTarget;
      nextBtn.classList.add('btn-morph-loading');
      nextBtn.disabled = true;

      const chosenSys = COUNTRY_SYSTEMS[draft.systemIdx] || COUNTRY_SYSTEMS[0];
      const chosenGoal = STUDY_GOALS.find(g => g.id === draft.objectif) || STUDY_GOALS[0];

      state.calibration.ageId = draft.ageId;
      state.calibration.currentTier = draft.tier;
      state.calibration.targetTier = Math.min(5, draft.tier + 1);
      saveLearnerCalibration(state.calibration);
      syncTopbarCalibrationBadge?.();

      const nextPrefs = {
        systeme: chosenSys.systeme,
        protoId: chosenSys.protoId,
        objectif: chosenGoal.id,
        landingView: chosenGoal.landingView,
        ctaLabel: chosenGoal.ctaLabel
      };
      state.userPrefs = nextPrefs;
      localStorage.setItem('ap_user_prefs', JSON.stringify(nextPrefs));

      try {
        try {
          await api('/api/utilisateur/profil', {
            method: 'POST',
            body: JSON.stringify({
              prenom: String(draft.prenom || '').trim() || 'Apprenant',
              pays: chosenSys.pays,
              systeme_educatif: chosenSys.systeme,
              niveau: draft.niveau,
              objectif: chosenGoal.id,
              langue: draft.langue,
              onboarded: true
            })
          });
        } catch {}

        await applyUILanguage(draft.langue, true);
        if (refreshCoreData) await refreshCoreData();
        closeWizard(true);
        sensory.playEarcon('success');
        setWiseMascotState('bravo', 'Prêt', 3200);
        showToast('Profil configuré avec succès.');
        state.view = chosenGoal.landingView || 'etude';
        await renderApp();
      } finally {
        if (nextBtn.isConnected) {
          nextBtn.classList.remove('btn-morph-loading');
          nextBtn.disabled = false;
        }
      }
      if (draft.openUploadAfter) openUploadModal?.();
    });
  };

  renderStep();
}
