// Moteur Physique à Ressort, Dock Flottant Liquid Glass & Scrolling Élastique (Apple 2026 × Windows Fluent 2)

let expanded = false;
let initialized = false;
let specularRaf = null;
let pendingSpecular = null;

const reducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

export function isFloatingNavExpanded() {
  return expanded;
}

export function toggleFloatingNavDock(forceState = null) {
  const sidebar = document.getElementById('main-sidebar');
  const scrim = document.getElementById('nav-dock-scrim');
  const toggleBtn = document.getElementById('btn-toggle-nav-dock');
  const moreBtn = document.getElementById('btn-mobile-nav-more');
  if (!sidebar) return false;

  expanded = typeof forceState === 'boolean' ? forceState : !expanded;
  sidebar.classList.toggle('is-expanded', expanded);

  if (toggleBtn) toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  if (moreBtn) moreBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  if (scrim) scrim.classList.toggle('hidden', !expanded);

  window.dispatchEvent(new CustomEvent('wise:dock-resize'));
  return expanded;
}

function attachElasticScroll(scroller, getTargetEl, ignoreNestedSelector = '') {
  if (!scroller || scroller.dataset.springBound === '1') return;
  scroller.dataset.springBound = '1';

  let offset = 0;
  let velocity = 0;
  let settleTimer = null;
  let localSpringRaf = null;

  const applyTransform = px => {
    const target = typeof getTargetEl === 'function' ? getTargetEl(scroller) : scroller;
    if (!target) return;
    target.style.transform = Math.abs(px) > 0.15 ? `translate3d(0, ${px.toFixed(2)}px, 0)` : '';
  };

  const runSpringSettle = () => {
    if (localSpringRaf) cancelAnimationFrame(localSpringRaf);
    const step = () => {
      const force = -0.16 * offset;
      velocity = (velocity + force) * 0.76;
      offset += velocity;
      if (Math.abs(offset) < 0.25 && Math.abs(velocity) < 0.25) {
        offset = 0;
        velocity = 0;
        applyTransform(0);
        localSpringRaf = null;
        return;
      }
      applyTransform(offset);
      localSpringRaf = requestAnimationFrame(step);
    };
    localSpringRaf = requestAnimationFrame(step);
  };

  scroller.addEventListener(
    'wheel',
    ev => {
      if (reducedMotion()) return;
      if (ev.target?.closest?.('#reader-scroll-container, .pdf-canvas-layer')) return;
      if (ignoreNestedSelector && ev.target?.closest?.(ignoreNestedSelector)) return;

      const atTop = scroller.scrollTop <= 0;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      const pushingTop = atTop && ev.deltaY < 0;
      const pushingBottom = atBottom && ev.deltaY > 0;

      if (!pushingTop && !pushingBottom) {
        if (Math.abs(offset) > 0.2) runSpringSettle();
        return;
      }

      const impulse = Math.max(-14, Math.min(14, -ev.deltaY * 0.14));
      offset = Math.max(-12, Math.min(12, offset * 0.75 + impulse));
      velocity = impulse * 0.32;
      applyTransform(offset);

      clearTimeout(settleTimer);
      settleTimer = setTimeout(runSpringSettle, 75);
    },
    { passive: true }
  );
}

function bindScrollAwareToolbar() {
  const mainEl = document.getElementById('main-content');
  const toolbar = document.getElementById('subject-switcher-bar');
  if (!mainEl || !toolbar || mainEl.dataset.toolbarScrollBound === '1') return;
  mainEl.dataset.toolbarScrollBound = '1';

  mainEl.addEventListener(
    'scroll',
    () => {
      toolbar.classList.toggle('is-scrolled', mainEl.scrollTop > 12);
    },
    { passive: true }
  );

  attachElasticScroll(
    mainEl,
    () => document.getElementById('view-root'),
    '#chat-messages-box, .outline-drawer, #cmdk-list'
  );
}

function bindSpecularGlassTracking() {
  document.addEventListener(
    'pointermove',
    ev => {
      if (reducedMotion()) return;
      const host = ev.target?.closest?.(
        '.sidebar-floating-dock, .window-toolbar, .home-ai-input-bar, .shortcut-card, .cmdk-dialog, .appearance-apply-bar'
      );
      if (!host) return;
      pendingSpecular = { host, x: ev.clientX, y: ev.clientY };
      if (specularRaf) return;
      specularRaf = requestAnimationFrame(() => {
        specularRaf = null;
        const item = pendingSpecular;
        pendingSpecular = null;
        if (!item?.host?.isConnected) return;
        const rect = item.host.getBoundingClientRect();
        item.host.style.setProperty('--gx', `${(item.x - rect.left).toFixed(1)}px`);
        item.host.style.setProperty('--gy', `${(item.y - rect.top).toFixed(1)}px`);
      });
    },
    { passive: true }
  );
}

export function initSpringPhysics() {
  if (initialized) {
    bindScrollAwareToolbar();
    return;
  }
  initialized = true;

  const sidebar = document.getElementById('main-sidebar');
  const scrim = document.getElementById('nav-dock-scrim');
  const toggleBtn = document.getElementById('btn-toggle-nav-dock');
  const moreBtn = document.getElementById('btn-mobile-nav-more');

  toggleBtn?.addEventListener('click', ev => {
    ev.stopPropagation();
    toggleFloatingNavDock();
  });

  moreBtn?.addEventListener('click', ev => {
    ev.stopPropagation();
    toggleFloatingNavDock();
  });

  sidebar?.querySelector('.brand')?.addEventListener('click', () => {
    if (window.innerWidth > 980 && !expanded) {
      toggleFloatingNavDock(true);
    }
  });

  scrim?.addEventListener('click', () => toggleFloatingNavDock(false));

  sidebar?.addEventListener('click', ev => {
    const navBtn = ev.target?.closest?.('.nav-item[data-nav], #btn-open-upload, #btn-open-auth');
    if (navBtn && expanded) {
      setTimeout(() => toggleFloatingNavDock(false), 110);
    }
  });

  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && expanded) {
      toggleFloatingNavDock(false);
    }
  });

  bindScrollAwareToolbar();
  bindSpecularGlassTracking();

  const mo = new MutationObserver(() => {
    const cmdList = document.getElementById('cmdk-list');
    if (cmdList) attachElasticScroll(cmdList, el => el);
    const chatBox = document.getElementById('chat-messages-box');
    if (chatBox) attachElasticScroll(chatBox, el => el);
  });
  const rootTarget = document.getElementById('view-root');
  if (rootTarget) mo.observe(rootTarget, { childList: true });
  const cmdTarget = document.getElementById('wise-cmd-palette');
  if (cmdTarget) mo.observe(cmdTarget, { childList: true });
}
