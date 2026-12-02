// Studio Profil (« Ce que WISE sait de toi ») & Apparence avec Aperçu de Conversation en Direct
import { icon } from './icons.js';
import { renderWiseOwlSvg } from './wise-mascot.js';
import { GEMINI_VOICE_PRESETS, sensory } from './voice-engine.js';
import { openAuthModal } from './auth-modal.js';

export const DEFAULT_APPEARANCE = {
  theme: 'dark',
  radius: 'rounded',
  fontScale: 'md'
};

const VALID_THEMES = new Set(['dark', 'light']);
const VALID_RADII = new Set(['crisp', 'soft', 'rounded']);
const VALID_SCALES = new Set(['sm', 'md', 'lg']);

const RADIUS_LABELS = {
  crisp: 'Précis • 8px',
  soft: 'Doux • 14px',
  rounded: 'Arrondi • 20px'
};

export function normalizeAppearancePrefs(raw = {}) {
  return {
    theme: VALID_THEMES.has(raw.theme) ? raw.theme : DEFAULT_APPEARANCE.theme,
    radius: VALID_RADII.has(raw.radius) ? raw.radius : DEFAULT_APPEARANCE.radius,
    fontScale: VALID_SCALES.has(raw.fontScale) ? raw.fontScale : DEFAULT_APPEARANCE.fontScale
  };
}

export function loadAppearancePrefs() {
  try {
    return normalizeAppearancePrefs({
      theme: localStorage.getItem('ap_theme') || DEFAULT_APPEARANCE.theme,
      radius: localStorage.getItem('ap_radius') || DEFAULT_APPEARANCE.radius,
      fontScale: localStorage.getItem('ap_font_scale') || DEFAULT_APPEARANCE.fontScale
    });
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function applyAppearancePrefs(prefs, { persist = true, iconFn = icon, tFn = null, cleanTextFn = null } = {}) {
  const next = normalizeAppearancePrefs(prefs);
  const docEl = document.documentElement;
  docEl.dataset.theme = next.theme;
  docEl.dataset.radius = next.radius;
  docEl.dataset.fontScale = next.fontScale;

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', next.theme === 'light' ? '#F8FAFC' : '#090B10');
  }

  if (persist) {
    try {
      localStorage.setItem('ap_theme', next.theme);
      localStorage.setItem('ap_radius', next.radius);
      localStorage.setItem('ap_font_scale', next.fontScale);
    } catch {}
  }

  const sideThemeBtn = document.getElementById('btn-theme-toggle');
  if (sideThemeBtn) {
    const labelRaw = typeof tFn === 'function'
      ? (next.theme === 'dark' ? tFn('theme_day') : tFn('theme_night'))
      : (next.theme === 'dark' ? 'Clair' : 'Sombre');
    const safeLabel = typeof cleanTextFn === 'function' ? cleanTextFn(labelRaw) : labelRaw;
    sideThemeBtn.innerHTML = `<span data-icon="sunMoon">${iconFn('sunMoon', 15)}</span><span>${safeLabel}</span>`;
  }

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('wise:appearance-changed', { detail: next }));
  }

  return next;
}

export function renderKnownProfileHtml(ctx) {
  const { state, cleanText, escapeHtml, AGE_BRACKETS, COGNITIVE_TIERS, getLanguageMeta } = ctx;
  const userObj = state.accueil?.utilisateur || {};
  const dossiers = state.bibliotheque?.dossiers || [];
  const prenom = userObj.prenom || 'Apprenant';
  const pays = userObj.pays || state.sante?.pays || 'Cameroun';
  const systeme = userObj.systeme_educatif || state.userPrefs?.systeme || 'MINESEC / OBC APC';
  const niveau = userObj.niveau || 'Lycée (Terminale)';
  const objectif = userObj.objectif || state.userPrefs?.objectif || 'Maîtriser les notions et réussir les examens';
  const ageObj = (AGE_BRACKETS || []).find(a => a.id === state.calibration?.ageId) || AGE_BRACKETS?.[2];
  const curTier = Number(state.calibration?.currentTier) || 3;
  const targetTier = Number(state.calibration?.targetTier) || 4;
  const tierObj = (COGNITIVE_TIERS || []).find(t => t.level === curTier);
  const langLabel = typeof getLanguageMeta === 'function' ? getLanguageMeta(state.lang)?.label : state.lang;
  const voiceObj = (GEMINI_VOICE_PRESETS || []).find(v => v.id === sensory.preferredVoiceURI) || GEMINI_VOICE_PRESETS?.[0];

  return `
    <section class="card" id="wise-known-profile-card" style="margin-bottom:16px;">
      <div class="section-label">
        <span>${icon('brain', 13)} Ce que WISE sait de toi</span>
        <button type="button" class="btn-outline btn-xs" id="btn-open-auth-from-profile">${icon('shieldCheck', 12)} Connexion / Inscription</button>
      </div>
      <div class="known-profile-grid">
        <div class="known-info-cell">
          <div class="known-cell-lbl">Apprenant</div>
          <div class="known-cell-val">${cleanText(prenom)}</div>
          <div class="known-cell-sub">${escapeHtml(userObj.formule || 'Session locale')} • ${escapeHtml(ageObj?.label || '15–18 ans')}</div>
        </div>
        <div class="known-info-cell">
          <div class="known-cell-lbl">Programme &amp; Niveau</div>
          <div class="known-cell-val">${cleanText(pays)} — ${cleanText(systeme)}</div>
          <div class="known-cell-sub">${cleanText(niveau)}</div>
        </div>
        <div class="known-info-cell">
          <div class="known-cell-lbl">Trajectoire cognitive</div>
          <div class="known-cell-val">Palier ${curTier} → ${targetTier}</div>
          <div class="known-cell-sub">${escapeHtml(tierObj?.shortLabel || 'Raisonnement structuré')}</div>
        </div>
        <div class="known-info-cell">
          <div class="known-cell-lbl">Langue &amp; Voix</div>
          <div class="known-cell-val">${cleanText(langLabel || 'Français')}</div>
          <div class="known-cell-sub">${escapeHtml(voiceObj?.label || 'Sulafat')}</div>
        </div>
      </div>
      <div style="margin-top:12px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
        <div style="font-size:12.5px; color:var(--text-muted);">
          <strong style="color:var(--text-main);">Objectif :</strong> ${cleanText(objectif)}
        </div>
        <div class="known-subjects-row">
          ${dossiers.length
            ? dossiers.map(d => `<span class="known-pill">${cleanText(d.nom)}</span>`).join('')
            : `<span class="known-pill">Aucune matière indexée</span>`}
        </div>
      </div>
    </section>
  `;
}

export function renderAppearanceStudioSection(container, ctx) {
  if (!container) return;
  container._appearanceAbort?.abort();
  const controller = new AbortController();
  container._appearanceAbort = controller;

  const { cleanText, showToast, t } = ctx;
  let committed = loadAppearancePrefs();
  let draft = { ...committed };

  const isDirty = () =>
    draft.theme !== committed.theme ||
    draft.radius !== committed.radius ||
    draft.fontScale !== committed.fontScale;

  const scaleOptions = [
    { id: 'sm', label: 'Compact', sample: '14 px' },
    { id: 'md', label: 'Confort', sample: '15.5 px' },
    { id: 'lg', label: 'Grand', sample: '17 px' }
  ];
  const radiusOptions = [
    { id: 'crisp', label: 'Précis', px: '8px' },
    { id: 'soft', label: 'Doux', px: '14px' },
    { id: 'rounded', label: 'Arrondi', px: '20px' }
  ];

  container.innerHTML = `
    <section class="card" id="appearance-live-studio" style="margin-bottom:16px;">
      <div class="section-label">
        <span>${icon('sunMoon', 13)} Apparence &amp; Confort visuel (aperçu en direct)</span>
        <span class="subtle-badge blue" id="appearance-badge-pill"></span>
      </div>

      <div class="appearance-grid">
        <div class="appearance-controls-col">
          <div class="appearance-group">
            <div class="appearance-group-lbl">Ambiance de surface</div>
            <div class="appearance-option-row cols-2">
              <button type="button" class="appearance-swatch" data-draft-theme="dark" aria-pressed="false">
                <span class="swatch-preview swatch-dark" aria-hidden="true"></span>
                <div>
                  <strong>Sombre calme</strong>
                  <small>#090B10 • Focus</small>
                </div>
              </button>
              <button type="button" class="appearance-swatch" data-draft-theme="light" aria-pressed="false">
                <span class="swatch-preview swatch-light" aria-hidden="true"></span>
                <div>
                  <strong>Clair papier</strong>
                  <small>#F8FAFC • Jour</small>
                </div>
              </button>
            </div>
          </div>

          <div class="appearance-group">
            <div class="appearance-group-lbl">Taille du texte pédagogique (Aa)</div>
            <div class="appearance-option-row cols-3">
              ${scaleOptions.map(s => `
                <button type="button" class="appearance-chip" data-draft-scale="${s.id}" aria-pressed="false">
                  <span class="aa-glyph aa-${s.id}">Aa</span>
                  <strong>${s.label}</strong>
                  <small>${s.sample}</small>
                </button>
              `).join('')}
            </div>
          </div>

          <div class="appearance-group">
            <div class="appearance-group-lbl">Style des coins</div>
            <div class="appearance-option-row cols-3">
              ${radiusOptions.map(r => `
                <button type="button" class="appearance-chip" data-draft-radius="${r.id}" aria-pressed="false">
                  <span class="radius-box radius-box-${r.id}" aria-hidden="true"></span>
                  <strong>${r.label}</strong>
                  <small>${r.px}</small>
                </button>
              `).join('')}
            </div>
          </div>
        </div>

        <div
          id="appearance-live-preview"
          class="appearance-preview-stage"
          data-preview-theme="${draft.theme}"
          data-preview-radius="${draft.radius}"
          data-preview-font-scale="${draft.fontScale}"
          aria-label="Mini-aperçu de conversation en direct"
        >
          <div class="preview-stage-head">
            <div style="display:flex; align-items:center; gap:8px;">
              ${renderWiseOwlSvg('idle', 24)}
              <span style="font-weight:600; font-size:12.5px;">Aperçu conversation WISE</span>
            </div>
            <span class="preview-live-dot">En direct</span>
          </div>

          <div class="preview-chat-stream">
            <div class="preview-bubble preview-bubble-user">
              Pourquoi la vitesse reste-t-elle constante si le travail total vaut zéro ?
            </div>
            <div class="preview-bubble preview-bubble-tutor">
              <div class="preview-tutor-badge">Hibou WISE • Étape 2</div>
              <p>
                D'après le théorème de l'énergie cinétique, ΔE<sub>c</sub> = ½ m v² − ½ m v₀² = ∑ W.
                Quand la somme des travaux est nulle, l'énergie cinétique ne varie pas : la norme de v reste donc identique.
              </p>
            </div>
          </div>

          <div class="preview-glass-input">
            <span>Écris une question ou demande un exemple…</span>
            <span class="preview-send-pill">${icon('arrowUp', 12)}</span>
          </div>
        </div>
      </div>
    </section>

    <div id="appearance-apply-bar" class="appearance-apply-bar hidden" role="region" aria-label="Validation de l'apparence">
      <span class="appearance-apply-msg">${icon('sparkles', 14)} Aperçu actif non appliqué</span>
      <div style="display:flex; gap:8px;">
        <button type="button" class="btn-outline btn-sm" id="btn-appearance-cancel">Annuler</button>
        <button type="button" class="btn-primary btn-sm" id="btn-appearance-apply">${icon('checkCircle', 13)} Appliquer</button>
      </div>
    </div>
  `;

  const badgePill = container.querySelector('#appearance-badge-pill');
  const previewEl = container.querySelector('#appearance-live-preview');
  const applyBar = container.querySelector('#appearance-apply-bar');

  const syncUi = () => {
    const dirty = isDirty();
    if (badgePill) {
      badgePill.textContent = `${draft.theme === 'dark' ? 'Sombre #090B10' : 'Clair #F8FAFC'} • ${RADIUS_LABELS[draft.radius] || draft.radius}`;
    }
    if (previewEl) {
      previewEl.dataset.previewTheme = draft.theme;
      previewEl.dataset.previewRadius = draft.radius;
      previewEl.dataset.previewFontScale = draft.fontScale;
    }
    container.querySelectorAll('[data-draft-theme]').forEach(btn => {
      const on = btn.dataset.draftTheme === draft.theme;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    container.querySelectorAll('[data-draft-scale]').forEach(btn => {
      const on = btn.dataset.draftScale === draft.fontScale;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    container.querySelectorAll('[data-draft-radius]').forEach(btn => {
      const on = btn.dataset.draftRadius === draft.radius;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    if (applyBar) {
      applyBar.classList.toggle('hidden', !dirty);
    }
  };

  container.querySelectorAll('[data-draft-theme]').forEach(btn => {
    btn.addEventListener('click', () => {
      draft = { ...draft, theme: btn.dataset.draftTheme };
      sensory?.playEarcon?.('tap');
      syncUi();
    });
  });

  container.querySelectorAll('[data-draft-scale]').forEach(btn => {
    btn.addEventListener('click', () => {
      draft = { ...draft, fontScale: btn.dataset.draftScale };
      sensory?.playEarcon?.('tap');
      syncUi();
    });
  });

  container.querySelectorAll('[data-draft-radius]').forEach(btn => {
    btn.addEventListener('click', () => {
      draft = { ...draft, radius: btn.dataset.draftRadius };
      sensory?.playEarcon?.('tap');
      syncUi();
    });
  });

  container.querySelector('#btn-appearance-cancel')?.addEventListener('click', () => {
    draft = { ...committed };
    syncUi();
    showToast('Modifications d’apparence annulées.');
  });

  container.querySelector('#btn-appearance-apply')?.addEventListener('click', () => {
    committed = applyAppearancePrefs(draft, {
      persist: true,
      iconFn: icon,
      tFn: t,
      cleanTextFn: cleanText
    });
    draft = { ...committed };
    sensory?.playEarcon?.('success');
    syncUi();
    showToast('Apparence WISE enregistrée et appliquée.');
  });

  window.addEventListener('wise:appearance-changed', ev => {
    if (!container.isConnected) {
      controller.abort();
      return;
    }
    const next = normalizeAppearancePrefs(ev.detail || loadAppearancePrefs());
    const wasDirty = isDirty();
    committed = next;
    if (!wasDirty) {
      draft = { ...next };
    }
    syncUi();
  }, { signal: controller.signal });

  syncUi();
}
