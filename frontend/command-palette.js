// Palette de commandes globale Ctrl+K (Linear / Vercel / Craft pattern, 0 Ko réseau)
let _cmdCtx = null;
let _isOpen = false;
let _activeIdx = 0;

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

function renderPaletteModal(query = '') {
  const host = document.getElementById('wise-cmd-palette');
  if (!host || !_cmdCtx) return;
  const { icon, cleanText, escapeHtml } = _cmdCtx;
  const q = String(query || '').trim().toLowerCase();
  const filtered = collectCommands().filter(it => !q || `${it.label} ${it.group}`.toLowerCase().includes(q));
  if (_activeIdx >= filtered.length) _activeIdx = Math.max(0, filtered.length - 1);

  host.innerHTML = `
    <div class="cmdk-dialog">
      <div class="cmdk-search-row">
        ${icon('search', 15)}
        <input id="cmdk-input" type="text" value="${escapeHtml(query)}" placeholder="Aller à une vue, un chapitre du cours ou une action…" autocomplete="off" />
        <kbd class="cmdk-kbd">Esc</kbd>
      </div>
      <div class="cmdk-list" id="cmdk-list">
        ${filtered.length
          ? filtered.map((it, idx) => `
              <button type="button" class="cmdk-item ${idx === _activeIdx ? 'active' : ''}" data-cmd-idx="${idx}">
                <span class="cmdk-item-left">${icon(it.ico, 14)}<span>${cleanText(it.label)}</span></span>
                <span class="cmdk-item-meta">${cleanText(it.hint)}</span>
              </button>
            `).join('')
          : '<div style="padding:18px; text-align:center; font-size:12.5px; color:var(--text-muted);">Aucun résultat correspondant.</div>'
        }
      </div>
    </div>
  `;

  const inp = host.querySelector('#cmdk-input');
  inp?.focus();
  try { inp?.setSelectionRange(inp.value.length, inp.value.length); } catch {}

  const triggerIdx = idx => {
    const chosen = filtered[idx];
    if (!chosen) return;
    closeCommandPalette();
    chosen.run();
  };

  inp?.addEventListener('input', e => {
    _activeIdx = 0;
    renderPaletteModal(e.target.value);
  });

  inp?.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filtered.length) _activeIdx = (_activeIdx + 1) % filtered.length;
      renderPaletteModal(inp.value);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filtered.length) _activeIdx = (_activeIdx - 1 + filtered.length) % filtered.length;
      renderPaletteModal(inp.value);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      triggerIdx(_activeIdx);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeCommandPalette();
    }
  });

  host.querySelectorAll('[data-cmd-idx]').forEach(btn => {
    btn.addEventListener('click', () => triggerIdx(Number(btn.dataset.cmdIdx)));
  });
}

export function openCommandPalette() {
  const host = document.getElementById('wise-cmd-palette');
  if (!host) return;
  _isOpen = true;
  _activeIdx = 0;
  host.classList.remove('hidden');
  renderPaletteModal('');
}

export function closeCommandPalette() {
  const host = document.getElementById('wise-cmd-palette');
  if (!host) return;
  _isOpen = false;
  host.classList.add('hidden');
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
