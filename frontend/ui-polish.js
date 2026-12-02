// Finition Futuriste Minimaliste (« Clean Cyber-Editorial / Quiet Sci-Fi ») — 100 % Vanilla ES Module (0 Ko réseau)
import { renderWiseOwlSvg } from './wise-mascot.js';

let initialized = false;
let pointerRaf = null;
let pendingPointer = null;
let reactionTimer = null;
let reactionFadeTimer = null;

/** Synchronise la barre d'indication coulissante sur l'onglet actif de la navigation latérale. */
export function syncSlidingNavIndicator() {
  const nav = document.querySelector('.nav-links');
  if (!nav) return;

  const existing = nav.querySelector('.nav-slide-indicator');
  if (window.innerWidth <= 980) {
    nav.classList.remove('has-slide-indicator');
    if (existing) existing.style.opacity = '0';
    return;
  }

  const active = nav.querySelector('.nav-item.active');
  if (!active) {
    if (existing) existing.style.opacity = '0';
    return;
  }

  let indicator = existing;
  if (!indicator) {
    indicator = document.createElement('span');
    indicator.className = 'nav-slide-indicator';
    indicator.setAttribute('aria-hidden', 'true');
    nav.appendChild(indicator);
  }

  nav.classList.add('has-slide-indicator');
  indicator.style.opacity = '1';
  const topOffset = active.offsetTop + 6;
  const indHeight = Math.max(18, active.offsetHeight - 12);
  indicator.style.transform = `translate3d(0, ${topOffset}px, 0)`;
  indicator.style.height = `${indHeight}px`;

  if (!window.__wiseDockResizeBound) {
    window.__wiseDockResizeBound = true;
    const dockEl = document.getElementById('main-sidebar');
    dockEl?.addEventListener('transitionend', ev => {
      if (ev.target === dockEl && (ev.propertyName === 'width' || ev.propertyName === 'padding')) {
        requestAnimationFrame(syncSlidingNavIndicator);
      }
    });
    window.addEventListener('wise:dock-resize', () => {
      requestAnimationFrame(syncSlidingNavIndicator);
      setTimeout(() => requestAnimationFrame(syncSlidingNavIndicator), 340);
    });
  }
}

/** Joue l'animation d'ouverture concise du logo WISE une seule fois par session navigateur (1,3 s non bloquante). */
export function playBootLogoSequence() {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  if (document.getElementById('wise-boot-splash')) return;
  const params = new URLSearchParams(window.location.search);
  if (params.get('onboarding') === '1') return;
  try {
    if (sessionStorage.getItem('wise_splash_seen') === '1') return;
    sessionStorage.setItem('wise_splash_seen', '1');
  } catch {}

  const splash = document.createElement('div');
  splash.id = 'wise-boot-splash';
  splash.className = 'wise-boot-splash';
  splash.setAttribute('aria-hidden', 'true');
  splash.innerHTML = `
    <div class="wise-boot-blue-wash" aria-hidden="true"></div>
    <div class="wise-boot-emblem">
      <div class="wise-boot-ring-wrap">
        <svg class="wise-boot-ring" viewBox="0 0 128 128" width="128" height="128">
          <circle class="wise-boot-track" cx="64" cy="64" r="56" />
          <circle class="wise-boot-arc" cx="64" cy="64" r="56" />
          <g class="wise-boot-orbit-inner">
            <circle class="wise-boot-track-inner" cx="64" cy="64" r="46" />
            <circle class="wise-boot-orb-a" cx="64" cy="8" r="4.2" />
            <circle class="wise-boot-orb-b" cx="64" cy="120" r="3.6" />
          </g>
        </svg>
        <svg class="wise-boot-owl-trace" viewBox="0 0 64 64" width="78" height="78" aria-hidden="true">
          <path d="M18.5 16.5 C15 9.5 21 9.5 25.5 14 C27.6 13.7 29.8 13.5 32 13.5 C34.2 13.5 36.4 13.7 38.5 14 C43 9.5 49 9.5 45.5 16.5 C50 20.5 52.4 26.8 52.4 34 A20.4 20.4 0 1 1 11.6 34 C11.6 26.8 14 20.5 18.5 16.5 Z" />
          <circle cx="24" cy="30.2" r="8.1" />
          <circle cx="40" cy="30.2" r="8.1" />
          <path d="M32 34 L35.6 38.2 L32 42.1 L28.4 38.2 Z" />
        </svg>
        <div class="wise-boot-owl">${renderWiseOwlSvg('idle', 78)}</div>
      </div>
      <div class="wise-boot-wordmark">WISE</div>
      <div class="wise-boot-sub">Votre assistant pédagogique</div>
      <div class="wise-boot-line"></div>
    </div>
    <button type="button" class="wise-boot-skip" aria-label="Passer l'introduction">Passer</button>
  `;
  document.body.appendChild(splash);

  const timers = [];
  const brandMark = document.getElementById('brand-mark-slot');
  if (brandMark) {
    setTimeout(() => brandMark.classList.add('brand-boot-glow'), 900);
    setTimeout(() => brandMark.classList.remove('brand-boot-glow'), 1650);
  }

  const cleanupSplash = () => {
    timers.forEach(t => clearTimeout(t));
    if (splash.isConnected) splash.remove();
  };

  splash.querySelector('.wise-boot-skip')?.addEventListener('click', () => {
    timers.forEach(t => clearTimeout(t));
    splash.classList.add('leaving');
    setTimeout(cleanupSplash, 260);
  });

  timers.push(setTimeout(() => {
    splash.classList.add('swooping');
  }, 700));
  timers.push(setTimeout(() => {
    splash.classList.add('leaving');
  }, 1050));
  timers.push(setTimeout(cleanupSplash, 1300));
}

/** Affiche une réaction compagnon façon Duolingo (sobre, non bloquante, 100 % CSS) sur les succès, paliers et indices. */
export function triggerWiseReaction({ type = 'success', title = '', subtitle = '', streak = null, anchorEl = null } = {}) {
  const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const kind = type === 'milestone' || type === 'hint' ? type : 'success';

  if (reactionFadeTimer) { clearTimeout(reactionFadeTimer); reactionFadeTimer = null; }
  if (reactionTimer) { clearTimeout(reactionTimer); reactionTimer = null; }
  document.getElementById('wise-reaction-banner')?.remove();

  if (kind === 'hint' && anchorEl && !prefersReduced) {
    anchorEl.classList.remove('wise-shake');
    void anchorEl.offsetWidth;
    anchorEl.classList.add('wise-shake');
    setTimeout(() => anchorEl.classList.remove('wise-shake'), 380);
  }

  const owlMood = kind === 'hint' ? 'hint' : 'bravo';
  const banner = document.createElement('div');
  banner.id = 'wise-reaction-banner';
  banner.className = 'wise-reaction-banner';
  banner.dataset.type = kind;
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');

  const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  let confettiHtml = '';
  if ((kind === 'success' || kind === 'milestone') && !prefersReduced) {
    const palette = ['#38bdf8', '#10b981', '#2563eb', '#f59e0b'];
    const count = kind === 'milestone' ? 18 : 12;
    const pieces = [];
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2;
      const dist = (kind === 'milestone' ? 58 : 42) + (i % 3) * 14;
      const tx = (Math.cos(angle) * dist).toFixed(1);
      const ty = (Math.sin(angle) * dist - 14).toFixed(1);
      const rot = (i * 45) % 360;
      const col = palette[i % palette.length];
      pieces.push(`<span class="wise-confetti-piece" style="--tx:${tx}px; --ty:${ty}px; --rot:${rot}deg; background:${col};"></span>`);
    }
    confettiHtml = `<div class="wise-confetti-burst" aria-hidden="true">${pieces.join('')}</div>`;
  }

  const streakHtml = Number.isFinite(Number(streak)) && Number(streak) > 0
    ? `<span class="wise-reaction-streak">${Number(streak)}×</span>`
    : '';

  banner.innerHTML = `
    ${confettiHtml}
    <div class="wise-reaction-owl">${renderWiseOwlSvg(owlMood, 40)}</div>
    <div class="wise-reaction-body">
      <div class="wise-reaction-title">${esc(title || (kind === 'hint' ? 'On ajuste ensemble' : 'Bien joué !'))} ${streakHtml}</div>
      ${subtitle ? `<div class="wise-reaction-sub">${esc(subtitle.slice(0, 140))}</div>` : ''}
    </div>
  `;

  banner.addEventListener('click', () => {
    if (reactionFadeTimer) clearTimeout(reactionFadeTimer);
    if (reactionTimer) clearTimeout(reactionTimer);
    banner.remove();
  });

  document.body.appendChild(banner);
  reactionFadeTimer = setTimeout(() => {
    banner.classList.add('leaving');
  }, 2600);
  reactionTimer = setTimeout(() => {
    if (banner.isConnected) banner.remove();
  }, 2950);
}

/** Active le suivi lumineux discret (Spotlight), l'animation d'ouverture logo et la navigation coulissante. */
export function initUiPolish() {
  if (initialized) {
    requestAnimationFrame(syncSlidingNavIndicator);
    return;
  }
  initialized = true;

  const prefersReduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  document.addEventListener('pointermove', e => {
    if (prefersReduced()) return;
    const host = e.target?.closest?.('.card, .onboard-choice-card');
    if (!host) return;
    pendingPointer = { host, x: e.clientX, y: e.clientY };
    if (pointerRaf) return;
    pointerRaf = requestAnimationFrame(() => {
      pointerRaf = null;
      const item = pendingPointer;
      pendingPointer = null;
      if (!item || !item.host.isConnected) return;
      const rect = item.host.getBoundingClientRect();
      item.host.style.setProperty('--mx', `${(item.x - rect.left).toFixed(1)}px`);
      item.host.style.setProperty('--my', `${(item.y - rect.top).toFixed(1)}px`);
    });
  }, { passive: true });

  window.addEventListener('resize', () => {
    requestAnimationFrame(syncSlidingNavIndicator);
  });

  playBootLogoSequence();
  requestAnimationFrame(syncSlidingNavIndicator);
}
