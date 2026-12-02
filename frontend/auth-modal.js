// Modale Auth & Compte WISE : bascule Connexion / Inscription, secousse immédiate, focus trap & morphing loader
import { icon } from './icons.js';
import { renderWiseOwlSvg, setWiseMascotState } from './wise-mascot.js';
import { sensory } from './voice-engine.js';

let activeModalState = null;
let previousFocusEl = null;
let boundKeydownHandler = null;
let boundBackdropHandler = null;

function triggerShake(el) {
  if (!el) return;
  el.classList.remove('field-invalid-shake');
  void el.offsetWidth;
  el.classList.add('field-invalid-shake');
  setTimeout(() => el.classList.remove('field-invalid-shake'), 380);
}

export function closeAuthModal(restoreFocus = true) {
  const host = document.getElementById('auth-modal');
  if (boundKeydownHandler) {
    document.removeEventListener('keydown', boundKeydownHandler);
    boundKeydownHandler = null;
  }
  if (host && boundBackdropHandler) {
    host.removeEventListener('click', boundBackdropHandler);
    boundBackdropHandler = null;
  }
  if (host) {
    host.classList.add('hidden');
    host.innerHTML = '';
  }
  activeModalState = null;
  if (restoreFocus && previousFocusEl && typeof previousFocusEl.focus === 'function') {
    try { previousFocusEl.focus(); } catch {}
  }
  previousFocusEl = null;
}

export function openAuthModal(ctx = {}, initialMode = 'connexion') {
  const host = document.getElementById('auth-modal');
  if (!host) return;
  closeAuthModal(false);

  previousFocusEl = document.activeElement;
  const { state, api, escapeHtml, refreshCoreData, renderApp, showToast } = ctx;
  const curUser = state?.accueil?.utilisateur || {};

  activeModalState = {
    mode: initialMode === 'inscription' ? 'inscription' : 'connexion',
    loading: false,
    error: ''
  };

  boundBackdropHandler = ev => {
    if (ev.target === host) closeAuthModal();
  };
  host.addEventListener('click', boundBackdropHandler);

  boundKeydownHandler = ev => {
    if (!activeModalState || host.classList.contains('hidden')) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeAuthModal();
    } else if (ev.key === 'Tab') {
      const card = host.querySelector('.auth-card');
      const focusables = card ? [...card.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled])')] : [];
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (ev.shiftKey && document.activeElement === first) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && document.activeElement === last) {
        ePrevent(ev);
        first.focus();
      }
    }
  };
  const ePrevent = ev => ev.preventDefault();
  document.addEventListener('keydown', boundKeydownHandler);

  const renderModal = () => {
    const isSignup = activeModalState.mode === 'inscription';
    host.classList.remove('hidden');
    host.innerHTML = `
      <div class="modal-card auth-card">
        <div class="modal-header" style="margin-bottom:10px;">
          <div style="display:flex; align-items:center; gap:9px;">
            ${renderWiseOwlSvg('idle', 36)}
            <div>
              <div class="modal-title-txt">Compte WISE</div>
              <div style="font-size:12px; color:var(--text-muted);">Synchronise ton parcours et tes cartes FSRS</div>
            </div>
          </div>
          <button id="btn-close-auth" type="button" class="icon-btn-sm" aria-label="Fermer">${icon('x', 15)}</button>
        </div>

        <div class="auth-segmented" role="tablist" aria-label="Mode d'authentification">
          <button type="button" role="tab" aria-selected="${!isSignup}" class="auth-seg-btn ${!isSignup ? 'active' : ''}" data-auth-mode="connexion">Connexion</button>
          <button type="button" role="tab" aria-selected="${isSignup}" class="auth-seg-btn ${isSignup ? 'active' : ''}" data-auth-mode="inscription">Inscription</button>
        </div>

        <form id="form-auth-wise" novalidate style="display:flex; flex-direction:column; gap:11px; margin-top:14px;">
          ${isSignup ? `
            <label class="field">
              <span>Prénom</span>
              <input id="auth-prenom" type="text" placeholder="Ex : Camille" autocomplete="given-name" required />
            </label>
          ` : ''}

          <label class="field">
            <span>Téléphone</span>
            <input id="auth-phone" type="tel" placeholder="+237 690 00 00 00" value="${escapeHtml ? escapeHtml(curUser.telephone || '') : ''}" autocomplete="tel" required />
          </label>

          ${isSignup ? `
            <div class="form-row-2">
              <label class="field">
                <span>Pays</span>
                <input id="auth-pays" type="text" value="${escapeHtml ? escapeHtml(curUser.pays || 'Cameroun') : 'Cameroun'}" required />
              </label>
              <label class="field">
                <span>Année de naissance</span>
                <input id="auth-birth" type="number" min="1940" max="2012" value="2004" required />
              </label>
            </div>
            <label class="field">
              <span>Niveau d'étude</span>
              <select id="auth-niveau">
                <option value="Terminale">Terminale / Baccalauréat</option>
                <option value="Première">Première / Probatoire</option>
                <option value="Université LMD">Université / Grande École</option>
                <option value="Formation Pro / Concours">Concours / Pro</option>
              </select>
            </label>
          ` : ''}

          ${isSignup ? `
            <label style="display:flex; gap:8px; align-items:flex-start; font-size:12px; color:var(--text-muted); margin-top:2px;">
              <input id="auth-parental-ok" type="checkbox" style="margin-top:2px;" />
              <span>Je confirme avoir l’autorisation d’un parent, tuteur légal ou établissement scolaire si j’ai moins de 18 ans.</span>
            </label>
          ` : ''}

          <label class="field">
            <span>Code secret (4 à 6 chiffres)</span>
            <input id="auth-pin" type="password" inputmode="numeric" minlength="4" maxlength="6" placeholder="••••" autocomplete="current-password" required />
          </label>

          <div id="auth-error-msg" role="alert" class="auth-error-inline ${activeModalState.error ? '' : 'hidden'}">${escapeHtml ? escapeHtml(activeModalState.error) : activeModalState.error}</div>

          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-top:4px;">
            <span style="font-size:11.5px; color:var(--text-subtle);">Session chiffrée locale / sécurisée</span>
            <button type="submit" id="btn-auth-submit" class="btn-primary ${activeModalState.loading ? 'btn-morph-loading' : ''}" ${activeModalState.loading ? 'disabled' : ''}>
              <span class="auth-btn-label">${isSignup ? 'Créer mon compte' : 'Se connecter'}</span>
              <span class="auth-btn-spinner" aria-hidden="true"></span>
            </button>
          </div>
        </form>
      </div>
    `;

    host.querySelector('#btn-close-auth')?.addEventListener('click', () => closeAuthModal());

    host.querySelectorAll('[data-auth-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeModalState.mode = btn.dataset.authMode;
        activeModalState.error = '';
        renderModal();
      });
    });

    const form = host.querySelector('#form-auth-wise');
    const errBox = host.querySelector('#auth-error-msg');
    const submitBtn = host.querySelector('#btn-auth-submit');

    const showInlineError = (msg, badFields = []) => {
      host.querySelectorAll('.field-invalid').forEach(el => el.classList.remove('field-invalid'));
      badFields.forEach(el => {
        if (!el) return;
        el.classList.add('field-invalid');
        triggerShake(el);
      });
      if (!badFields.length) triggerShake(form);
      if (errBox) {
        errBox.textContent = msg;
        errBox.classList.remove('hidden');
      }
      sensory?.playEarcon?.('tap');
    };

    form?.querySelectorAll('input, select').forEach(inp => {
      inp.addEventListener('input', () => {
        inp.classList.remove('field-invalid');
        if (errBox && !host.querySelector('.field-invalid')) errBox.classList.add('hidden');
      });
    });

    form?.addEventListener('submit', async ev => {
      ev.preventDefault();
      if (activeModalState.loading) return;

      const phoneEl = host.querySelector('#auth-phone');
      const pinEl = host.querySelector('#auth-pin');
      const phone = String(phoneEl?.value || '').replace(/\s+/g, '');
      const pin = String(pinEl?.value || '').trim();
      const bad = [];

      if (phone.length < 8) bad.push(phoneEl);
      if (pin.length < 4) bad.push(pinEl);

      let payload = { telephone: phone, code_secret: pin };
      if (isSignup) {
        const prenomEl = host.querySelector('#auth-prenom');
        const paysEl = host.querySelector('#auth-pays');
        const birthEl = host.querySelector('#auth-birth');
        const niveauEl = host.querySelector('#auth-niveau');
        const consentEl = host.querySelector('#auth-parental-ok');
        const prenom = String(prenomEl?.value || '').trim();
        const annee = Number(birthEl?.value || 0);
        const age = new Date().getFullYear() - annee;
        const accordParental = Boolean(consentEl?.checked);
        if (prenom.length < 2) bad.push(prenomEl);
        if (!annee || age < 6 || age > 105 || (age < 18 && !accordParental)) bad.push(birthEl);
        payload = {
          ...payload,
          prenom,
          pays: String(paysEl?.value || 'Cameroun').trim(),
          niveau: String(niveauEl?.value || 'Terminale'),
          annee_naissance: annee,
          accord_parental: accordParental
        };
      }

      if (bad.length) {
        const isUnderage = isSignup && bad.includes(host.querySelector('#auth-birth'));
        showInlineError(
          isUnderage
            ? 'Pour les élèves de moins de 18 ans (collège/lycée), coche la confirmation parentale ou scolaire ci-dessous.'
            : 'Vérifie les champs en surbrillance (numéro valide et code secret 4–6 chiffres).',
          bad
        );
        return;
      }

      activeModalState.loading = true;
      submitBtn?.classList.add('btn-morph-loading');
      if (submitBtn) submitBtn.disabled = true;
      if (errBox) errBox.classList.add('hidden');

      try {
        const endpoint = isSignup ? '/api/auth/inscription' : '/api/auth/connexion';
        const res = await (api
          ? api(endpoint, { method: 'POST', body: JSON.stringify(payload) })
          : fetch(endpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            }).then(async r => {
              const j = await r.json().catch(() => ({}));
              if (!r.ok) throw new Error(j.erreur || `HTTP ${r.status}`);
              return j;
            }));

        if (res?.token) {
          localStorage.setItem('ap_token', res.token);
          if (state) state.token = res.token;
        }
        ctx.onSwitchAccount?.();
        sensory?.playEarcon?.('success');
        setWiseMascotState('bravo', 'Connecté', 2600);
        closeAuthModal(false);
        if (refreshCoreData) await refreshCoreData();
        if (renderApp) await renderApp();
        showToast?.(isSignup ? 'Compte créé et connecté.' : 'Connexion réussie.');
      } catch (err) {
        activeModalState.loading = false;
        submitBtn?.classList.remove('btn-morph-loading');
        if (submitBtn) submitBtn.disabled = false;
        showInlineError(err?.message || 'Identifiants invalides.', [pinEl]);
      }
    });

    const firstInput = host.querySelector('#auth-prenom, #auth-phone');
    firstInput?.focus?.();
  };

  renderModal();
}
