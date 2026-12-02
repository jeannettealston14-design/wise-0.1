// Palette de commandes globale Ctrl+K (Windows 2026 Fluent Pill & Accessibilité Clavier Complète)
let _cmdCtx = null;
let _isOpen = false;
let _activeIdx = 0;
let _filteredCache = [];
let _previousFocus = null;

function collectCommands() {
  if (!_cmdCtx) return [];
  const { state, renderApp, openUploadModal, openContinuousVoiceCall, aller_a, toggleTheme } = _cmdCtx;
  const items = [
    { id: 'v-home', group: 'Navigation', label: 'Suivi & Tableau de bord', ico: 'home', hint: 'Vue', run: () => { state.view = 'accueil'; renderApp(); } },
    { id: 'v-study', group: 'Navigation', label: 'Étude PDF & Tuteur', ico: 'bookOpen', hint: 'Vue', run: () => { state.view = 'etude'; renderApp(); } },
    { id: 'v-sheets', group: 'Navigation', label: 'Fiches & Dossiers', ico: 'layoutGrid', hint: 'Vue', run: () => { state.view = 'fiches'; renderApp(); } },
    { id: 'v-exo', group: 'Navigation', label: 'Exercices & Quiz progressif', ico: 'listChecks', hint: 'Vue', run: () => { state.view = 'exercices'; renderApp(); } },
    { id: 'v-comp', group: 'Navigation', label: 'Composition & Annales officielles', ico: 'clock', hint: 'Vue', run: () => { state.view = 'composition'; renderApp(); } },
    { id: 'v-plan', group: 'Navigation', label: 'Planning hebdomadaire', ico: 'calendar', hint: 'Vue', run: () => { state.view = 'planning'; renderApp(); } },
    { id: 'v-docs', group: 'Navigation', label: 'Documents & Bibliothèque', ico: 'library', hint: 'Vue', run: () => { state.view = 'bibliotheque'; renderApp(); } },
    { id: 'v-prof', group: 'Navigation', label: 'Profil cognitif & Pays', ico: 'brain', hint: 'Vue', run: () => { state.view = 'cognitif'; renderApp(); } },
    { id: 'a-appear', group: 'Actions', label: 'Apparence & Thème (Aperçu en direct)', ico: 'sliders', hint: 'Apparence', run: () => { state.view = 'cognitif'; renderApp(); } },
    { id: 'a-auth', group: 'Actions', label: 'Connexion / Inscription (Compte WISE)', ico: 'shieldCheck', hint: 'Compte', run: () => _cmdCtx.openAuthModal?.(_cmdCtx, 'connexion') },
    { id: 'a-up', group: 'Actions', label: 'Importer un PDF, photo ou audio', ico: 'uploadCloud', hint: 'Import', run: () => openUploadModal?.() },
    { id: 'a-theme', group: 'Actions', label: 'Basculer le thème Clair / Sombre', ico: 'sunMoon', hint: 'Thème', run: () => toggleTheme?.() },
    { id: 'a-quiz', group: 'Actions', label: 'Démarrer un Quiz niveau par niveau', ico: 'sparkles', hint: 'Quiz', run: () => { state.view = 'exercices'; state.exoMode = 'quiz'; renderApp(); } },
    { id: 'a-annale', group: 'Actions', label: 'Chercher une épreuve officielle en ligne', ico: 'compass', hint: 'Annales', run: () => { state.view = 'composition'; state.compTab = 'annales'; renderApp(); } },
    { id: 'a-voice', group: 'Actions', label: 'Lancer un appel vocal avec WISE', ico: 'phone', hint: 'Vocal', run: () => openContinuousVoiceCall?.() }
  ];

  const notions = state.activeCoursData?.notions || [];
  notions.slice(0, 12).forEach(n => {
    items.push({
      id: `n-${n.id}`,
      group: 'Chapitre actif',
      label: String(n.titre || 'Chapitre'),
      ico: 'crosshair',
      hint: `p.${n.page_debut || 1}`,
      run: () => aller_a?.({ notionId: n.id, page: n.page_debut || 1, extrait: n.titre, force: true })
    });
  });
  return items;
}

function triggerIdx(idx) {
  const chosen = _filteredCache[idx];
  if (!chosen) return;
  closeCommandPalette(false);
  chosen.run();
}

function renderCommandList(query = '') {
  const host = document.getElementById('wise-cmd-palette');
  const listEl = host?.querySelector('#cmdk-list');
  const inp = host?.querySelector('#cmdk-input');
  if (!listEl || !_cmdCtx) return;

  const { icon, cleanText } = _cmdCtx;
  const q = String(query || '').trim().toLowerCase();
  _filteredCache = collectCommands().filter(it => !q || `${it.label} ${it.group}`.toLowerCase().includes(q));
  if (_activeIdx >= _filteredCache.length) _activeIdx = Math.max(0, _filteredCache.length - 1);

  listEl.innerHTML = _filteredCache.length
    ? _filteredCache.map((it, idx) => `
        <button type="button" role="option" id="cmdk-opt-${idx}" aria-selected="${idx === _activeIdx}" class="cmdk-item ${idx === _activeIdx ? 'active' : ''}" data-cmd-idx="${idx}">
          <span class="cmdk-item-left">${icon(it.ico, 14)}<span>${cleanText(it.label)}</span></span>
          <span class="cmdk-item-meta">${cleanText(it.hint)}</span>
        </button>
      `).join('')
    : '<div style="padding:18px; text-align:center; font-size:12.5px; color:var(--text-muted);">Aucun résultat correspondant.</div>';

  const activeOpt = listEl.querySelector('.cmdk-item.active');
  if (inp) {
    inp.setAttribute('aria-activedescendant', activeOpt ? activeOpt.id : '');
  }
  activeOpt?.scrollIntoView({ block: 'nearest' });

  listEl.querySelectorAll('[data-cmd-idx]').forEach(btn => {
    btn.addEventListener('click', () => triggerIdx(Number(btn.dataset.cmdIdx)));
  });
}

function mountPaletteShell() {
  const host = document.getElementById('wise-cmd-palette');
  if (!host || !_cmdCtx) return;
  const { icon } = _cmdCtx;

  host.innerHTML = `
    <div class="cmdk-dialog cmdk-spring-in">
      <div class="cmdk-search-row">
        ${icon('search', 15)}
        <input id="cmdk-input" type="text" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="cmdk-list" placeholder="Aller à une vue, un chapitre du cours ou une action…" autocomplete="off" />
        <kbd class="cmdk-kbd">Esc</kbd>
      </div>
      <div class="cmdk-list" id="cmdk-list" role="listbox" aria-label="Commandes WISE"></div>
    </div>
  `;

  const dialog = host.querySelector('.cmdk-dialog');
  const inp = host.querySelector('#cmdk-input');

  inp?.addEventListener('input', e => {
    _activeIdx = 0;
    renderCommandList(e.target.value);
  });

  dialog?.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (_filteredCache.length) _activeIdx = (_activeIdx + 1) % _filteredCache.length;
      renderCommandList(inp?.value || '');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (_filteredCache.length) _activeIdx = (_activeIdx - 1 + _filteredCache.length) % _filteredCache.length;
      renderCommandList(inp?.value || '');
    } else if (e.key === 'Enter' && document.activeElement === inp) {
      e.preventDefault();
      triggerIdx(_activeIdx);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeCommandPalette();
    } else if (e.key === 'Tab') {
      const focusables = [...dialog.querySelectorAll('input, button:not([disabled])')];
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  renderCommandList('');
  inp?.focus();
}

export function openCommandPalette() {
  const host = document.getElementById('wise-cmd-palette');
  if (!host) return;
  _previousFocus = document.activeElement;
  _isOpen = true;
  _activeIdx = 0;
  host.classList.remove('hidden');
  mountPaletteShell();
}

export function closeCommandPalette(restoreFocus = true) {
  const host = document.getElementById('wise-cmd-palette');
  if (!host) return;
  _isOpen = false;
  host.classList.add('hidden');
  host.innerHTML = '';
  if (restoreFocus && _previousFocus && typeof _previousFocus.focus === 'function') {
    try { _previousFocus.focus(); } catch {}
  }
  _previousFocus = null;
}

export function initCommandPalette(ctx) {
  _cmdCtx = ctx;
  const host = document.getElementById('wise-cmd-palette');
  host?.addEventListener('click', e => {
    if (e.target === host) closeCommandPalette();
  });
  if (!window.__wiseCmdkBound) {
    window.__wiseCmdkBound = true;
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (_isOpen) closeCommandPalette();
        else openCommandPalette();
      } else if (e.key === 'Escape' && _isOpen) {
        closeCommandPalette();
      }
    });
  }
}
