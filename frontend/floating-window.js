// Contrôleur universel de fenêtres flottantes : contrôles haut-droite (−, □, croix rouge ✕),
// glisser-déposer et redimensionnement souris sur les 8 bordures et coins.

const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

/**
 * Transforme n'importe quel panneau ou modale flottante en fenêtre déplaçable et redimensionnable par toutes ses bordures.
 */
export function makeFloatingWindow(panelEl, {
  dragHandleSelector = '.fw-drag-handle',
  minWidth = 280,
  minHeight = 140,
  maxWidth = 1180,
  maxHeight = 880,
  expandedClass = 'is-expanded',
  minimizedClass = 'is-minimized',
  controlsHostSelector = null,
  onMinimize = null,
  onMaximize = null,
  onClose = null,
  injectControls = false
} = {}) {
  if (!panelEl || panelEl.dataset.fwAttached === '1') return null;
  panelEl.dataset.fwAttached = '1';
  panelEl.classList.add('fw-window');

  const state = {
    rect: null,
    lastBox: null,
    isMinimized: false,
    isExpanded: false
  };

  const clampRect = r => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.max(minWidth, Math.min(Math.min(maxWidth, vw - 16), r.width));
    const h = Math.max(minHeight, Math.min(Math.min(maxHeight, vh - 16), r.height));
    const left = Math.max(8, Math.min(vw - w - 8, r.left));
    const top = Math.max(8, Math.min(vh - 60, r.top));
    return { left, top, width: w, height: h };
  };

  const applyRect = r => {
    if (!r) return;
    panelEl.style.position = 'fixed';
    panelEl.style.transform = 'none';
    panelEl.style.margin = '0';
    panelEl.style.left = `${Math.round(r.left)}px`;
    panelEl.style.top = `${Math.round(r.top)}px`;
    panelEl.style.right = 'auto';
    panelEl.style.bottom = 'auto';
    if (r.width) panelEl.style.width = `${Math.round(r.width)}px`;
    if (r.height && !state.isMinimized) {
      panelEl.style.height = `${Math.round(r.height)}px`;
      panelEl.style.maxHeight = 'none';
    }
  };

  // Ajout des 8 poignées de redimensionnement sur toutes les bordures & coins
  for (const edge of EDGES) {
    if (panelEl.querySelector(`.fw-r-${edge}`)) continue;
    const h = document.createElement('div');
    h.className = `fw-resizer fw-r-${edge}`;
    h.dataset.fwEdge = edge;
    h.setAttribute('aria-hidden', 'true');
    panelEl.appendChild(h);

    h.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      if (state.isExpanded) {
        panelEl.classList.remove(expandedClass);
        state.isExpanded = false;
        onMaximize?.(false);
      }
      if (state.isMinimized) {
        panelEl.classList.remove(minimizedClass);
        state.isMinimized = false;
        onMinimize?.(false);
      }

      const startBox = panelEl.getBoundingClientRect();
      const orig = {
        left: startBox.left,
        top: startBox.top,
        width: startBox.width,
        height: startBox.height
      };
      applyRect(orig);
      panelEl.classList.add('is-dragging', 'fw-resized');

      const sx = e.clientX;
      const sy = e.clientY;
      h.setPointerCapture?.(e.pointerId);

      const onMove = ev => {
        const dx = ev.clientX - sx;
        const dy = ev.clientY - sy;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        let { left, top, width, height } = orig;

        if (edge.includes('e')) {
          const ceiling = Math.min(maxWidth, vw - orig.left - 8);
          width = Math.max(minWidth, Math.min(ceiling, orig.width + dx));
        }
        if (edge.includes('w')) {
          const rightAnchor = orig.left + orig.width;
          const nextW = Math.max(minWidth, Math.min(Math.min(maxWidth, rightAnchor - 8), orig.width - dx));
          left = rightAnchor - nextW;
          width = nextW;
        }
        if (edge.includes('s')) {
          const ceiling = Math.min(maxHeight, vh - orig.top - 8);
          height = Math.max(minHeight, Math.min(ceiling, orig.height + dy));
        }
        if (edge.includes('n')) {
          const bottomAnchor = orig.top + orig.height;
          const nextH = Math.max(minHeight, Math.min(Math.min(maxHeight, bottomAnchor - 8), orig.height - dy));
          top = bottomAnchor - nextH;
          height = nextH;
        }

        state.rect = { left, top, width, height };
        applyRect(state.rect);
      };

      const onUp = () => {
        panelEl.classList.remove('is-dragging');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  }

  // Glisser-déposer sur l'en-tête de fenêtre
  const dragHandle = panelEl.querySelector(dragHandleSelector) || panelEl.firstElementChild;
  if (dragHandle) {
    dragHandle.classList.add('fw-drag-handle');
    dragHandle.addEventListener('pointerdown', e => {
      if (state.isExpanded || panelEl.classList.contains(expandedClass)) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest('button, a, input, select, textarea, .fw-no-drag, .live-wb-no-drag, .fw-resizer')) return;
      e.preventDefault();

      const startBox = panelEl.getBoundingClientRect();
      const base = {
        left: startBox.left,
        top: startBox.top,
        width: startBox.width,
        height: state.isMinimized ? null : startBox.height
      };
      applyRect(base);
      panelEl.classList.add('is-dragging', 'fw-resized');

      const sx = e.clientX;
      const sy = e.clientY;
      dragHandle.setPointerCapture?.(e.pointerId);

      const onMove = ev => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const nextLeft = Math.max(8, Math.min(vw - base.width - 8, base.left + (ev.clientX - sx)));
        const nextTop = Math.max(8, Math.min(vh - 60, base.top + (ev.clientY - sy)));
        state.rect = { ...base, left: nextLeft, top: nextTop };
        panelEl.style.left = `${Math.round(nextLeft)}px`;
        panelEl.style.top = `${Math.round(nextTop)}px`;
      };

      const onUp = () => {
        panelEl.classList.remove('is-dragging');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  }

  // Injection optionnelle de la barre standard haut-droite (−, □, croix rouge ✕) pour les modales / HUDs
  if (injectControls) {
    const host = (controlsHostSelector && panelEl.querySelector(controlsHostSelector)) || dragHandle || panelEl;
    if (host && !host.querySelector('.fw-win-controls')) {
      const bar = document.createElement('div');
      bar.className = 'fw-win-controls fw-no-drag';
      bar.innerHTML = `
        ${onMinimize ? '<button type="button" class="fw-btn fw-min" title="Réduire" aria-label="Réduire">−</button>' : ''}
        ${onMaximize ? '<button type="button" class="fw-btn fw-max" title="Agrandir / Normal" aria-label="Agrandir">□</button>' : ''}
        ${onClose ? '<button type="button" class="fw-btn fw-close" title="Fermer" aria-label="Fermer">✕</button>' : ''}
      `;
      host.appendChild(bar);
      bar.querySelector('.fw-min')?.addEventListener('click', ev => {
        ev.stopPropagation();
        state.isMinimized = !state.isMinimized;
        panelEl.classList.toggle(minimizedClass, state.isMinimized);
        onMinimize?.(state.isMinimized);
      });
      bar.querySelector('.fw-max')?.addEventListener('click', ev => {
        ev.stopPropagation();
        if (!state.isExpanded) {
          const b = panelEl.getBoundingClientRect();
          state.lastBox = state.rect || { left: b.left, top: b.top, width: b.width, height: b.height };
          state.isExpanded = true;
          panelEl.classList.add(expandedClass);
        } else {
          state.isExpanded = false;
          panelEl.classList.remove(expandedClass);
          if (state.lastBox) applyRect(clampRect(state.lastBox));
        }
        onMaximize?.(state.isExpanded);
      });
      bar.querySelector('.fw-close')?.addEventListener('click', ev => {
        ev.stopPropagation();
        onClose?.();
      });
    }
  }

  window.addEventListener('resize', () => {
    if (state.isExpanded || !panelEl.style.left) return;
    const b = panelEl.getBoundingClientRect();
    if (b.width <= 0 || b.height <= 0) return;
    const next = clampRect({ left: b.left, top: b.top, width: b.width, height: b.height });
    panelEl.style.left = `${Math.round(next.left)}px`;
    panelEl.style.top = `${Math.round(next.top)}px`;
  });

  return {
    setRect: applyRect,
    getState: () => state
  };
}

/** Applique les bordures redimensionnables & contrôles fenêtre sur les modales et le dock vocal global. */
export function attachGlobalFloatingWindows() {
  const voiceDock = document.getElementById('voice-call-dock');
  if (voiceDock && voiceDock.dataset.fwAttached !== '1') {
    const hangupBtn = document.getElementById('btn-voice-hangup');
    if (hangupBtn) hangupBtn.classList.add('fw-close-pill');
    makeFloatingWindow(voiceDock, {
      dragHandleSelector: '.voice-hud-text',
      minWidth: 300,
      minHeight: 72,
      maxWidth: 820,
      maxHeight: 360
    });
  }

  const uploadModalCard = document.querySelector('#upload-modal .modal-card');
  if (uploadModalCard && uploadModalCard.dataset.fwAttached !== '1') {
    const oldClose = document.getElementById('btn-close-upload');
    if (oldClose) {
      oldClose.className = 'fw-btn fw-close';
      oldClose.textContent = '✕';
      oldClose.title = 'Fermer';
    }
    makeFloatingWindow(uploadModalCard, {
      dragHandleSelector: '.modal-header',
      minWidth: 310,
      minHeight: 260
    });
  }

  const watchModalHost = (hostId, cardSelector, closeSelector, dragSel) => {
    const host = document.getElementById(hostId);
    if (!host || host.dataset.fwWatch === '1') return;
    host.dataset.fwWatch = '1';
    const tryAttach = () => {
      const card = host.querySelector(cardSelector);
      if (!card || card.dataset.fwAttached === '1') return;
      const closeEl = closeSelector ? card.querySelector(closeSelector) : null;
      if (closeEl) {
        closeEl.className = 'fw-btn fw-close';
        closeEl.textContent = '✕';
      }
      makeFloatingWindow(card, {
        dragHandleSelector: dragSel,
        minWidth: 300,
        minHeight: 220,
        injectControls: !closeEl,
        controlsHostSelector: dragSel,
        onClose: closeEl ? null : () => host.classList.add('hidden')
      });
    };
    tryAttach();
    const obs = new MutationObserver(tryAttach);
    obs.observe(host, { childList: true, subtree: true });
  };

  watchModalHost('auth-modal', '.modal-card', '#auth-close-btn', '.modal-header');
  watchModalHost('wise-cmd-palette', '.cmdk-dialog', null, '.cmdk-search-row');
}
