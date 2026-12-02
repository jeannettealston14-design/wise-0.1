// Tableau Blanc Interactif Temps Réel (Canvas paramétrique 60 fps + SVG universels + KaTeX + Session WebSocket Gemini Live)
import { renderScientificDiagramSvg, sanitizeLatexText, stripOuterMathDelimiters } from './diagram-engine.js';
import { makeFloatingWindow } from './floating-window.js';

// Mini-évaluateur mathématique client-side 100% sûr (sans eval ni Function) pour animer x(t) et y(t)
function evalSafeParametricMath(rawExpr, tVal) {
  const s = String(rawExpr || '')
    .replace(/\u2212/g, '-')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/[·×]/g, '*')
    .replace(/π|\\pi\b/gi, String(Math.PI))
    .replace(/(\d),(\d)/g, '$1.$2')
    .trim();
  if (!s) return NaN;

  const toks = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (/[0-9.]/.test(ch)) {
      let n = '';
      while (i < s.length && /[0-9.]/.test(s[i])) n += s[i++];
      toks.push({ k: 'n', v: Number(n) });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let id = '';
      while (i < s.length && /[a-zA-Z0-9]/.test(s[i])) id += s[i++];
      const low = id.toLowerCase();
      if (['sin', 'cos', 'tan', 'sqrt', 'abs', 'exp', 'ln', 'log'].includes(low)) toks.push({ k: 'f', v: low });
      else if (low === 't') toks.push({ k: 'n', v: tVal });
      else if (low === 'pi') toks.push({ k: 'n', v: Math.PI });
      else if (low === 'e') toks.push({ k: 'n', v: Math.E });
      else toks.push({ k: 'n', v: 1 });
      continue;
    }
    if ('+-*/^()'.includes(ch)) {
      toks.push({ k: ch === '(' ? '(' : ch === ')' ? ')' : 'o', v: ch });
      i += 1;
      continue;
    }
    return NaN;
  }

  const out = [];
  const leftMult = tok => tok && (tok.k === 'n' || tok.k === ')');
  const rightMult = tok => tok && (tok.k === 'n' || tok.k === 'f' || tok.k === '(');
  for (let k = 0; k < toks.length; k += 1) {
    if (k > 0 && leftMult(toks[k - 1]) && rightMult(toks[k])) out.push({ k: 'o', v: '*' });
    out.push(toks[k]);
  }

  let p = 0;
  const pk = () => out[p];
  const rd = () => out[p++];
  const add = () => {
    let v = mul();
    while (pk()?.v === '+' || pk()?.v === '-') {
      const op = rd().v;
      const r = mul();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  const mul = () => {
    let v = una();
    while (pk()?.v === '*' || pk()?.v === '/') {
      const op = rd().v;
      const r = una();
      v = op === '*' ? v * r : (Math.abs(r) < 1e-12 ? NaN : v / r);
    }
    return v;
  };
  const una = () => {
    if (pk()?.v === '-' || pk()?.v === '+') {
      const op = rd().v;
      const v = una();
      return op === '-' ? -v : v;
    }
    return pow();
  };
  const pow = () => {
    const b = pri();
    if (pk()?.v === '^') {
      rd();
      return Math.pow(b, una());
    }
    return b;
  };
  const pri = () => {
    const tok = pk();
    if (!tok) return NaN;
    if (tok.k === 'n') { rd(); return tok.v; }
    if (tok.k === 'f') {
      const fn = rd().v;
      let a;
      if (pk()?.k === '(') { rd(); a = add(); if (pk()?.k === ')') rd(); }
      else a = una();
      const map = { sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10 };
      return map[fn] ? map[fn](a) : NaN;
    }
    if (tok.k === '(') {
      rd();
      const v = add();
      if (pk()?.k === ')') rd();
      return v;
    }
    return NaN;
  };
  try {
    const res = add();
    return p === out.length ? res : NaN;
  } catch {
    return NaN;
  }
}

class LiveWhiteboardController {
  constructor() {
    this.panelEl = null;
    this.motionState = null;
    this.rafId = null;
    this.playing = false;
    this.renderMathFn = null;
    this.onNavigatePage = null;
    this.zoomLevel = 1;
    this.isMinimized = false;
    this.isExpanded = false;
    this.panelRect = null;
    this.lastSavedBox = null;
    this.authToken = '';
    this.getActiveCourseMeta = null;
    this.fwCtrl = null;
  }

  ensurePanel({ renderMathFn, onNavigatePage, getActiveCourseMeta } = {}) {
    if (renderMathFn) this.renderMathFn = renderMathFn;
    if (onNavigatePage) this.onNavigatePage = onNavigatePage;
    if (typeof getActiveCourseMeta === 'function') this.getActiveCourseMeta = getActiveCourseMeta;
    if (this.panelEl && this.panelEl.isConnected) {
      this.refreshSubjectChip();
      return this.panelEl;
    }

    const el = document.createElement('section');
    el.id = 'live-whiteboard-panel';
    el.className = 'live-wb-panel hidden';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'Tableau blanc temps réel WISE');
    el.innerHTML = `
      <div class="live-wb-head" title="Glisser-déposer pour déplacer • Tirer n'importe quelle bordure pour redimensionner">
        <div class="live-wb-title-wrap">
          <div style="display:flex; align-items:center; gap:6px; min-width:0;">
            <span class="live-wb-drag-grip" aria-hidden="true">⋮⋮</span>
            <strong style="font-size:13.5px; white-space:nowrap;">Tableau &amp; Schémas</strong>
            <span id="live-wb-subject-badge" class="subtle-badge blue" style="font-size:10.5px;">Adaptatif</span>
          </div>
          <div id="live-wb-status" style="font-size:11.5px; color:var(--text-muted);">Déplaçable • Bordures redimensionnables • Clic sur schéma pour zoomer</div>
        </div>
        <div class="fw-win-controls live-wb-no-drag" role="group" aria-label="Contrôles de fenêtre">
          <button type="button" id="live-wb-minimize-btn" class="fw-btn fw-min" title="Réduire / rétablir" aria-label="Réduire">−</button>
          <button type="button" id="live-wb-expand-btn" class="fw-btn fw-max" title="Agrandir / format normal" aria-label="Agrandir">□</button>
          <button type="button" id="live-wb-close-btn" class="fw-btn fw-close" title="Fermer le panneau" aria-label="Fermer">✕</button>
        </div>
      </div>
      <div class="live-wb-body">
        <div class="live-wb-tools-row live-wb-no-drag">
          <div class="live-wb-zoom-group" role="group" aria-label="Zoom du contenu">
            <button type="button" id="live-wb-zoom-out" class="btn-outline btn-xs" title="Dézoomer">−</button>
            <button type="button" id="live-wb-zoom-reset" class="btn-outline btn-xs" title="Réinitialiser le zoom">100%</button>
            <button type="button" id="live-wb-zoom-in" class="btn-outline btn-xs" title="Zoomer">+</button>
          </div>
          <button type="button" id="live-wb-demo-btn" class="btn-outline btn-xs">Exemple adapté</button>
          <button type="button" id="live-wb-clear-btn" class="btn-outline btn-xs">Effacer</button>
        </div>
        <form id="live-wb-visual-search-form" class="live-wb-search-row live-wb-no-drag">
          <input id="live-wb-visual-search-inp" type="search" class="inp inp-compact" placeholder="Chercher un schéma web (ex: mitochondrie, méiose, graphe, circuit)..." aria-label="Rechercher un schéma scientifique sur le web" />
          <button type="submit" id="live-wb-visual-search-btn" class="btn-primary btn-xs">Schéma Web</button>
        </form>
        <div id="live-wb-transcript" class="live-wb-transcript hidden"></div>
        <div id="live-wb-web-sources" class="live-wb-sources hidden"></div>
        <div class="live-wb-visual-viewport">
          <div class="live-wb-zoom-stage">
            <div id="live-wb-web-visuals" class="live-wb-stack"></div>
            <div id="live-wb-motion-box" class="live-wb-card hidden">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px; flex-wrap:wrap;">
                <strong id="live-wb-motion-title" style="font-size:13px;">Simulation paramétrique</strong>
                <div style="display:flex; gap:6px; align-items:center;">
                  <span id="live-wb-motion-coords" class="subtle-badge blue">t = 0.00 s</span>
                  <button type="button" id="live-wb-play-btn" class="btn-primary btn-xs">Pause</button>
                </div>
              </div>
              <canvas id="live-wb-canvas" width="600" height="240" style="width:100%; height:auto; display:block; border-radius:8px; border:1px solid var(--border); background:var(--bg-card);"></canvas>
              <input id="live-wb-t-slider" type="range" min="0" max="100" value="0" style="width:100%; margin-top:6px;" aria-label="Curseur temporel" />
              <div id="live-wb-motion-notes" style="font-size:12px; color:var(--text-muted); margin-top:4px;"></div>
            </div>
            <div id="live-wb-diagrams" class="live-wb-stack"></div>
          </div>
        </div>
        <div id="live-wb-web-resources" class="live-wb-stack"></div>
        <div id="live-wb-equations" class="live-wb-stack"></div>
      </div>
    `;
    document.body.appendChild(el);
    this.panelEl = el;
    this.refreshSubjectChip();
    this.attachPanelInteractions(el);

    el.querySelector('#live-wb-close-btn')?.addEventListener('click', () => this.hide());
    el.querySelector('#live-wb-clear-btn')?.addEventListener('click', () => this.clear());
    el.querySelector('#live-wb-demo-btn')?.addEventListener('click', () => this.triggerSubjectAwareDemo());

    el.querySelector('#live-wb-play-btn')?.addEventListener('click', () => {
      if (!this.motionState) return;
      this.playing = !this.playing;
      const btn = el.querySelector('#live-wb-play-btn');
      if (btn) btn.textContent = this.playing ? 'Pause' : 'Animer';
      if (this.playing) this.loopMotionFrame();
    });

    el.querySelector('#live-wb-t-slider')?.addEventListener('input', e => {
      if (!this.motionState) return;
      this.playing = false;
      const btn = el.querySelector('#live-wb-play-btn');
      if (btn) btn.textContent = 'Animer';
      const ratio = Number(e.target.value) / 100;
      this.motionState.curT = ratio * this.motionState.tMax;
      this.drawMotionCanvasFrame();
    });

    return el;
  }

  show(statusText = '') {
    const el = this.ensurePanel();
    el.classList.remove('hidden');
    this.refreshSubjectChip();
    if (statusText) {
      const st = el.querySelector('#live-wb-status');
      if (st) st.textContent = statusText;
    }
  }

  refreshSubjectChip() {
    const meta = this.getActiveCourseMeta?.() || {};
    const badge = this.panelEl?.querySelector('#live-wb-subject-badge');
    if (!badge) return;
    const raw = String(meta.matiere || meta.titre || 'Adaptatif').trim();
    badge.textContent = raw.slice(0, 22);
  }

  triggerSubjectAwareDemo() {
    const meta = this.getActiveCourseMeta?.() || {};
    const hay = `${meta.matiere || ''} ${meta.titre || ''} ${(meta.notions || []).slice(0, 4).map(n => n.titre || '').join(' ')}`;

    if (/svt|bio|cellul|g[eé]n[eé]t|m[eé]iose|mitose|reproduct|immun|nerv|enzym/i.test(hay)) {
      this.drawDiagram({
        type: 'timeline_cycle',
        titre: `Schéma SVT : Cycle & Méiose — ${(meta.titre || 'Biologie').slice(0, 32)}`,
        legende: 'Clique sur un schéma pour zoomer ou cherche « mitochondrie biologie » ci-dessus.',
        config_json: {
          steps: [
            { label: 'Interphase (2n)', detail: 'Réplication ADN' },
            { label: 'Prophase I (Diplotène)', detail: 'Chiasma & Crossing-over' },
            { label: 'Anaphase I & II', detail: 'Ségrégation des chromosomes' },
            { label: '4 cellules (n)', detail: 'Gamètes haploïdes' }
          ]
        }
      });
      this.addEquationStep({
        step_title: 'Bilan chromosomique méiotique',
        latex: '1\\text{ cellule mère } (2n) \\xrightarrow{\\text{Méiose I + II}} 4\\text{ cellules haploïdes } (n)',
        explanation: 'Le brassage intrachromosomique (crossing-over au diplotène) et interchromosomique assurent la diversité génétique.'
      });
      return;
    }

    if (/math|analyse|d[eé]riv|int[eé]gral|fonction|probabilit|alg[eè]bre|g[eé]om/i.test(hay)) {
      this.drawDiagram({
        type: 'graph_curve',
        titre: 'Analyse de fonction f(x) & tangente',
        legende: 'Variation et point d’inflexion — clic pour agrandir.',
        config_json: {
          curve_kind: 'bell_normal',
          x_label: 'x',
          y_label: 'f(x)'
        }
      });
      this.addEquationStep({
        step_title: 'Équation de la tangente au point d’abscisse a',
        latex: 'T_a : y = f\'(a)\\,(x - a) + f(a)',
        explanation: 'Le coefficient directeur de la tangente est donné par le nombre dérivé f\'(a).'
      });
      return;
    }

    if (/chim|acide|base|titrage|oxyd|r[eé]dox|mol[eé]cul/i.test(hay)) {
      this.drawDiagram({
        type: 'process_flow',
        titre: 'Protocole de Titrage & Équivalence chimique',
        legende: 'Enchaînement stœchiométrique — clic pour zoomer.',
        config_json: {
          steps: [
            { title: '1. État initial', desc: 'C_A · V_A réactif titré' },
            { title: '2. Ajout titrant', desc: 'Réaction totale & rapide' },
            { title: '3. Équivalence E', desc: 'C_A V_A = C_B V_{BE}' }
          ]
        }
      });
      this.addEquationStep({
        step_title: 'Relation à l’équivalence',
        latex: '\\frac{n_A}{a} = \\frac{n_B}{b} \\implies C_A\\,V_A = C_B\\,V_{B,E}',
        explanation: 'Les réactifs titré et titrant ont été introduits dans les proportions stœchiométriques.'
      });
      return;
    }

    if (/phys|m[eé]ca|cin[eé]mat|[eé]lectr|optiq|onde|lorentz|newton/i.test(hay)) {
      this.animateParametricMotion({
        title: 'Trajectoire parabolique M(t) : tir v₀ = 15 m/s, α = 45°',
        x_expr: '10.6*t',
        y_expr: '-4.9*t^2 + 10.6*t',
        t_max: 2.16,
        x_label: 'x(t) en m',
        y_label: 'y(t) en m',
        notes: 'Vecteur vert = vitesse tangente v(t) • Solide bleu M(t) en déplacement temps réel.'
      });
      this.addEquationStep({
        step_title: 'Équations horaires du solide',
        latex: 'x(t) = (v_0 \\cos \\alpha)\\,t \\quad ; \\quad y(t) = -\\frac{1}{2}g t^2 + (v_0 \\sin \\alpha)\\,t',
        explanation: 'Projection de la 2ᵉ loi de Newton sur Ox (mouvement uniforme) et Oy (accélération -g).'
      });
      return;
    }

    const notions = (meta.notions || []).slice(0, 4).map(n => String(n.titre || '').slice(0, 26)).filter(Boolean);
    this.drawDiagram({
      type: 'concept_map',
      titre: `Carte conceptuelle — ${(meta.titre || 'Cours actif').slice(0, 32)}`,
      legende: 'Structure du chapitre actif — clic pour zoomer.',
      config_json: {
        center: (meta.titre || 'Notion centrale').slice(0, 22),
        branches: notions.length ? notions : ['Concept clé', 'Mécanisme', 'Méthode', 'Application']
      }
    });
  }

  hide() {
    this.playing = false;
    cancelAnimationFrame(this.rafId);
    this.panelEl?.classList.add('hidden');
  }

  clear() {
    this.playing = false;
    cancelAnimationFrame(this.rafId);
    this.motionState = null;
    if (!this.panelEl) return;
    this.panelEl.querySelector('#live-wb-motion-box')?.classList.add('hidden');
    const diag = this.panelEl.querySelector('#live-wb-diagrams');
    const eqs = this.panelEl.querySelector('#live-wb-equations');
    const vis = this.panelEl.querySelector('#live-wb-web-visuals');
    const res = this.panelEl.querySelector('#live-wb-web-resources');
    const src = this.panelEl.querySelector('#live-wb-web-sources');
    const tr = this.panelEl.querySelector('#live-wb-transcript');
    if (diag) diag.innerHTML = '';
    if (eqs) eqs.innerHTML = '';
    if (vis) vis.innerHTML = '';
    if (res) res.innerHTML = '';
    if (src) { src.innerHTML = ''; src.classList.add('hidden'); }
    if (tr) { tr.innerHTML = ''; tr.classList.add('hidden'); }
  }

  escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  safeHttpUrl(raw) {
    try {
      const u = new URL(String(raw || '').trim());
      return (u.protocol === 'https:' || u.protocol === 'http:') ? u.href : '';
    } catch {
      return '';
    }
  }

  clampIntoViewport() {
    if (!this.panelEl || this.isExpanded || this.panelEl.classList.contains('hidden')) return;
    if (!this.panelEl.style.left && !this.panelEl.style.top) return;
    const r = this.panelEl.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - r.width - 8);
    const maxTop = Math.max(8, window.innerHeight - 64);
    const left = Math.max(8, Math.min(maxLeft, r.left));
    const top = Math.max(8, Math.min(maxTop, r.top));
    this.panelEl.style.left = `${Math.round(left)}px`;
    this.panelEl.style.top = `${Math.round(top)}px`;
  }

  applyPanelRect(rect) {
    if (!this.panelEl || !rect) return;
    this.panelEl.style.left = `${Math.round(rect.left)}px`;
    this.panelEl.style.top = `${Math.round(rect.top)}px`;
    this.panelEl.style.right = 'auto';
    this.panelEl.style.bottom = 'auto';
    if (rect.width) this.panelEl.style.width = `${Math.round(rect.width)}px`;
    if (rect.height) {
      this.panelEl.style.height = `${Math.round(rect.height)}px`;
      this.panelEl.style.maxHeight = 'none';
    }
  }

  setZoom(nextZoom = 1) {
    const clamped = Math.max(0.75, Math.min(1.5, Math.round(nextZoom * 100) / 100));
    this.zoomLevel = clamped;
    const stage = this.panelEl?.querySelector('.live-wb-zoom-stage');
    if (stage) stage.style.setProperty('--wb-zoom', String(clamped));
    const resetBtn = this.panelEl?.querySelector('#live-wb-zoom-reset');
    if (resetBtn) resetBtn.textContent = `${Math.round(clamped * 100)}%`;
  }

  toggleMinimize(forceState) {
    if (!this.panelEl) return;
    const next = typeof forceState === 'boolean' ? forceState : !this.isMinimized;
    if (next && this.isExpanded) this.toggleExpand(false);
    this.isMinimized = next;
    this.panelEl.classList.toggle('is-minimized', next);
    const btn = this.panelEl.querySelector('#live-wb-minimize-btn');
    if (btn) {
      btn.textContent = next ? '▢' : '−';
      btn.title = next ? 'Rétablir le panneau' : 'Réduire le panneau';
    }
    if (!next && (this.panelRect || this.fwCtrl?.getState()?.rect)) {
      this.applyPanelRect(this.panelRect || this.fwCtrl.getState().rect);
    }
  }

  toggleExpand(forceState) {
    if (!this.panelEl) return;
    const next = typeof forceState === 'boolean' ? forceState : !this.isExpanded;
    if (next) {
      if (this.isMinimized) this.toggleMinimize(false);
      const r = this.panelEl.getBoundingClientRect();
      this.lastSavedBox = this.panelRect || this.fwCtrl?.getState()?.rect || { left: r.left, top: r.top, width: r.width, height: r.height };
      this.panelEl.classList.add('is-expanded');
    } else {
      this.panelEl.classList.remove('is-expanded');
      if (this.lastSavedBox) {
        this.panelRect = { ...this.lastSavedBox };
        this.applyPanelRect(this.panelRect);
      }
    }
    this.isExpanded = next;
    const btn = this.panelEl.querySelector('#live-wb-expand-btn');
    if (btn) {
      btn.textContent = next ? '❐' : '□';
      btn.title = next ? 'Revenir à la taille normale' : 'Agrandir le panneau';
    }
  }

  attachPanelInteractions(el) {
    el.querySelector('#live-wb-zoom-out')?.addEventListener('click', () => this.setZoom(this.zoomLevel - 0.15));
    el.querySelector('#live-wb-zoom-reset')?.addEventListener('click', () => this.setZoom(1));
    el.querySelector('#live-wb-zoom-in')?.addEventListener('click', () => this.setZoom(this.zoomLevel + 0.15));
    el.querySelector('#live-wb-minimize-btn')?.addEventListener('click', () => this.toggleMinimize());
    el.querySelector('#live-wb-expand-btn')?.addEventListener('click', () => this.toggleExpand());

    el.querySelector('#live-wb-visual-search-form')?.addEventListener('submit', async e => {
      e.preventDefault();
      const inp = el.querySelector('#live-wb-visual-search-inp');
      const q = String(inp?.value || '').trim();
      if (q.length < 2) return;
      await this.fetchVisualInPanel(q);
    });

    // Clic direct sur n'importe quel schéma SVG ou image web -> zoom doux sans déformer le reste du panneau
    el.addEventListener('click', ev => {
      if (ev.target.closest('button, a, .board-diag-toolbar')) return;
      const svgTarget = ev.target.closest('.board-diagram-card .board-diag-viewport, .live-wb-web-img');
      if (!svgTarget) return;
      if (svgTarget.classList.contains('live-wb-web-img')) {
        ev.preventDefault();
        svgTarget.classList.toggle('is-click-zoomed');
        return;
      }
      const card = svgTarget.closest('.board-diagram-card');
      const stage = card?.querySelector('.board-diag-stage');
      if (!stage) return;
      const cur = Number(stage.dataset.zoom || 1);
      const next = cur >= 1.2 ? 1 : 1.3;
      stage.dataset.zoom = String(next);
      stage.style.setProperty('--diag-zoom', String(next));
      const resetBtn = card.querySelector('[data-diag-zoom="reset"]');
      if (resetBtn) resetBtn.textContent = `${Math.round(next * 100)}%`;
    });

    // Contrôleur universel : glisser-déposer + redimensionnement souris sur les 8 bordures/coins
    this.fwCtrl = makeFloatingWindow(el, {
      dragHandleSelector: '.live-wb-head',
      minWidth: 320,
      minHeight: 190,
      maxWidth: 1180,
      maxHeight: 880,
      onMinimize: val => { this.isMinimized = val; },
      onMaximize: val => { this.isExpanded = val; }
    });
  }

  getAuthHeaders(extra = {}) {
    const token = this.authToken || localStorage.getItem('ap_token') || localStorage.getItem('wise_token') || localStorage.getItem('agent_pedagogue_token') || '';
    return {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extra
    };
  }

  async fetchVisualInPanel(query) {
    this.show(`Recherche du schéma « ${query} » sur le web académique…`);
    const btn = this.panelEl?.querySelector('#live-wb-visual-search-btn');
    if (btn) btn.disabled = true;
    try {
      const resp = await fetch('/api/schemas/rechercher-image', {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ query, limit: 3 })
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.erreur || 'Erreur recherche schéma');
      this.showWebVisuals({
        query,
        matiere: '',
        visuels: data.visuels || [],
        sources: data.sources_academiques || []
      });
      const st = this.panelEl?.querySelector('#live-wb-status');
      if (st) st.textContent = `${(data.visuels || []).length} schéma(s) web trouvé(s) pour « ${query} »`;
    } catch (err) {
      const st = this.panelEl?.querySelector('#live-wb-status');
      if (st) st.textContent = err?.message || 'Schéma web indisponible.';
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  showWebSources(sources = []) {
    if (!Array.isArray(sources) || !sources.length) return;
    this.show();
    const box = this.panelEl?.querySelector('#live-wb-web-sources');
    if (!box) return;
    const valid = sources
      .map(s => ({ titre: s?.titre || 'Source web', url: this.safeHttpUrl(s?.lien || s?.source_url || s?.url_page) }))
      .filter(s => s.url);
    if (!valid.length) return;
    box.classList.remove('hidden');
    box.innerHTML = `<span style="font-size:11.5px; color:var(--text-muted); font-weight:600;">Sources Web Live :</span>` +
      valid
        .slice(0, 6)
        .map(s => `<a class="subtle-badge blue" href="${this.escHtml(s.url)}" target="_blank" rel="noopener noreferrer">${this.escHtml(s.titre)}</a>`)
        .join('');
  }

  showWebVisuals({ query = '', matiere = '', visuels = [], sources = [] } = {}) {
    this.show(query ? `Schéma web : ${query}` : 'Schémas scientifiques en direct');
    if (sources?.length) this.showWebSources(sources);
    const box = this.panelEl?.querySelector('#live-wb-web-visuals');
    if (!box) return;
    if (!Array.isArray(visuels) || !visuels.length) {
      box.insertAdjacentHTML('afterbegin', `<div class="live-wb-card"><div style="font-size:12.5px; color:var(--text-muted);">Aucun schéma vérifié trouvé pour « ${this.escHtml(query)} ». Précise le concept scientifique (ex: mitochondrie, synapse, dipôle RC).</div></div>`);
      return;
    }
    const cardsHtml = visuels.map(v => {
      const imgUrl = this.safeHttpUrl(v.image_url || v.url_image);
      const pageUrl = this.safeHttpUrl(v.source_url || v.url_page || imgUrl);
      const srcLabel = v.source_nom || v.source || 'Archive académique';
      const legende = v.legende || v.legende_pedagogique || '';
      return `
        <article class="live-wb-card live-wb-visual-card">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:6px;">
            <div>
              <strong style="font-size:13px;">${this.escHtml(v.titre || query || 'Schéma scientifique')}</strong>
              ${matiere ? `<span class="subtle-badge blue" style="margin-left:6px;">${this.escHtml(matiere)}</span>` : ''}
            </div>
            <span class="subtle-badge">${this.escHtml(srcLabel)}</span>
          </div>
          ${imgUrl ? `<a href="${this.escHtml(pageUrl || imgUrl)}" target="_blank" rel="noopener noreferrer" style="display:block; margin:6px 0;"><img src="${this.escHtml(imgUrl)}" alt="${this.escHtml(v.titre || query)}" loading="lazy" class="live-wb-web-img" /></a>` : ''}
          ${legende ? `<p style="font-size:12px; color:var(--text-muted); margin:4px 0 6px;">${this.escHtml(legende)}</p>` : ''}
          ${pageUrl ? `<a href="${this.escHtml(pageUrl)}" target="_blank" rel="noopener noreferrer" class="btn-outline btn-xs" style="display:inline-flex; text-decoration:none;">Ouvrir l’image / la source</a>` : ''}
        </article>
      `;
    }).join('');
    box.insertAdjacentHTML('afterbegin', cardsHtml);
  }

  async importOnlineResourceToWise(resource, btnEl) {
    if (!resource) return;
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = 'Import…'; }
    try {
      const sections = [
        `# ${resource.titre || 'Ressource importée en ligne'}`,
        resource.source_nom ? `Source : ${resource.source_nom}${resource.annee_session ? ` (${resource.annee_session})` : ''}` : '',
        resource.pays || resource.niveau ? `Contexte : ${[resource.pays, resource.matiere, resource.niveau].filter(Boolean).join(' • ')}` : '',
        resource.methodologie_apc ? `\n## Méthodologie APC\n${resource.methodologie_apc}` : '',
        `\n## Contenu\n${resource.contenu_extrait || resource.resume || ''}`,
        resource.corrige_resume ? `\n## Éléments de corrigé\n${resource.corrige_resume}` : '',
        resource.lien_source ? `\nLien vérifié : ${resource.lien_source}` : ''
      ].filter(Boolean).join('\n');

      const resp = await fetch('/api/cours', {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          titre: String(resource.titre || 'Ressource en ligne').slice(0, 120),
          dossier_id: 'auto',
          type_fichier: 'txt',
          pages_extraites: [{ page: 1, text: sections.slice(0, 48000) }]
        })
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.erreur || 'Import impossible');
      if (btnEl) btnEl.textContent = 'Importé ✓';
      const st = this.panelEl?.querySelector('#live-wb-status');
      if (st) st.textContent = `« ${resource.titre} » ajouté en léger dans votre Bibliothèque WISE`;
      window.dispatchEvent(new CustomEvent('wise:course-imported', { detail: data.cours }));
    } catch (err) {
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = 'Réessayer import'; }
      const st = this.panelEl?.querySelector('#live-wb-status');
      if (st) st.textContent = err?.message || 'Erreur import ressource';
    }
  }

  showWebResources({ requete = '', synthese_pedagogique = '', ressources = [], portails_pays = null, sources_web = [] } = {}) {
    this.show(requete ? `Ressources web : ${requete}` : 'Cours & épreuves en ligne');
    if (sources_web?.length) this.showWebSources(sources_web);
    const box = this.panelEl?.querySelector('#live-wb-web-resources');
    if (!box) return;

    const wrap = document.createElement('div');
    wrap.className = 'live-wb-stack';
    if (synthese_pedagogique || portails_pays?.sites_annales_recommandes) {
      const intro = document.createElement('div');
      intro.className = 'live-wb-card';
      intro.innerHTML = `
        <div style="font-size:12px; font-weight:700; color:var(--accent); margin-bottom:4px;">Extraction légère en direct${portails_pays?.pays ? ` • ${this.escHtml(portails_pays.pays)}` : ''}</div>
        ${synthese_pedagogique ? `<div style="font-size:12px; color:var(--text-main); margin-bottom:4px;">${this.escHtml(synthese_pedagogique)}</div>` : ''}
        ${portails_pays?.sites_annales_recommandes ? `<div style="font-size:11.5px; color:var(--text-muted);">Portails : ${this.escHtml(portails_pays.sites_annales_recommandes)}</div>` : ''}
      `;
      wrap.appendChild(intro);
    }

    (Array.isArray(ressources) ? ressources : []).forEach(r => {
      const card = document.createElement('article');
      card.className = 'live-wb-card';
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
          <strong style="font-size:12.5px;">${this.escHtml(r.titre)}</strong>
          <span class="subtle-badge blue">${this.escHtml(r.type_ressource || 'ressource')}</span>
        </div>
        <div style="font-size:11.5px; color:var(--text-muted); margin-bottom:6px;">
          ${this.escHtml([r.source_nom, r.annee_session, r.niveau].filter(Boolean).join(' • '))}
          ${r.a_corrige ? ' • <strong style="color:var(--accent);">Avec corrigé</strong>' : ''}
        </div>
        ${r.methodologie_apc ? `<div style="font-size:11.5px; padding:6px 8px; border-radius:6px; background:var(--accent-soft); border:1px solid var(--accent-border); margin-bottom:6px;"><strong>Méthodologie APC :</strong> ${this.escHtml(r.methodologie_apc)}</div>` : ''}
        <details style="margin-bottom:8px;">
          <summary style="cursor:pointer; font-size:12px; font-weight:600; color:var(--accent);">Lire l’extrait et les éléments de corrigé</summary>
          <div style="font-size:12px; white-space:pre-wrap; margin-top:6px; line-height:1.45;">${this.escHtml(r.contenu_extrait || r.resume || '')}</div>
          ${r.corrige_resume ? `<div style="font-size:12px; margin-top:6px; padding-top:6px; border-top:1px solid var(--border);"><strong>Corrigé / Barème :</strong> ${this.escHtml(r.corrige_resume)}</div>` : ''}
        </details>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn-primary btn-xs wb-import-btn">Importer dans WISE</button>
          ${this.safeHttpUrl(r.lien_source) ? `<a href="${this.escHtml(this.safeHttpUrl(r.lien_source))}" target="_blank" rel="noopener noreferrer" class="btn-outline btn-xs" style="text-decoration:none;">Voir source web</a>` : ''}
        </div>
      `;
      const impBtn = card.querySelector('.wb-import-btn');
      impBtn?.addEventListener('click', () => this.importOnlineResourceToWise(r, impBtn));
      wrap.appendChild(card);
      if (this.renderMathFn) this.renderMathFn(card);
    });

    box.prepend(wrap);
  }

  updateTranscript(roleLabel, text) {
    if (!text) return;
    const el = this.ensurePanel();
    const tr = el.querySelector('#live-wb-transcript');
    if (!tr) return;
    tr.classList.remove('hidden');
    tr.innerHTML = `<strong>${roleLabel} :</strong> ${String(text).replace(/</g, '&lt;').slice(-260)}`;
  }

  drawDiagram({ type, titre, legende, config_json }) {
    this.show();
    let cfg = {};
    if (typeof config_json === 'string') {
      try { cfg = JSON.parse(config_json); } catch { cfg = {}; }
    } else if (config_json && typeof config_json === 'object') {
      cfg = config_json;
    }
    const html = renderScientificDiagramSvg({ type, titre, legende, config: cfg });
    const box = this.panelEl.querySelector('#live-wb-diagrams');
    if (box && html) {
      box.insertAdjacentHTML('afterbegin', html);
    }
  }

  addEquationStep({ step_title, latex, explanation = '' }) {
    this.show();
    const box = this.panelEl.querySelector('#live-wb-equations');
    if (!box) return;
    const cleanEq = stripOuterMathDelimiters(latex);
    const card = document.createElement('div');
    card.className = 'live-wb-card';
    card.innerHTML = `
      <div style="font-size:12px; font-weight:700; color:var(--accent); margin-bottom:4px;">${this.escHtml(step_title || 'Équation')}</div>
      <div class="live-wb-math" style="font-size:14.5px; margin:4px 0;">$$${this.escHtml(cleanEq)}$$</div>
      ${explanation ? `<div style="font-size:12px; color:var(--text-muted);">${this.escHtml(sanitizeLatexText(explanation))}</div>` : ''}
    `;
    box.appendChild(card);
    if (this.renderMathFn) this.renderMathFn(card);
  }

  animateParametricMotion({ title, x_expr, y_expr, t_max = 3, x_label = 'x(t)', y_label = 'y(t)', notes = '' }) {
    this.show();
    const mBox = this.panelEl.querySelector('#live-wb-motion-box');
    mBox?.classList.remove('hidden');
    const titleEl = this.panelEl.querySelector('#live-wb-motion-title');
    if (titleEl) titleEl.textContent = title || 'Simulation paramétrique';
    const notesEl = this.panelEl.querySelector('#live-wb-motion-notes');
    if (notesEl) notesEl.textContent = notes || `${x_label}: ${x_expr}  |  ${y_label}: ${y_expr}`;

    const tMax = Math.max(0.2, Number(t_max) || 3);
    const samples = [];
    for (let i = 0; i <= 90; i += 1) {
      const t = (i / 90) * tMax;
      const x = evalSafeParametricMath(x_expr, t);
      const y = evalSafeParametricMath(y_expr, t);
      if (Number.isFinite(x) && Number.isFinite(y)) samples.push({ t, x, y });
    }
    if (samples.length < 2) return;

    const xs = samples.map(p => p.x);
    const ys = samples.map(p => p.y);
    const minX = Math.min(0, ...xs);
    const maxX = Math.max(...xs) === minX ? minX + 1 : Math.max(...xs);
    const minY = Math.min(0, ...ys);
    const maxY = Math.max(...ys) === minY ? minY + 1 : Math.max(...ys);

    cancelAnimationFrame(this.rafId);
    this.motionState = { samples, minX, maxX, minY, maxY, xExpr: x_expr, yExpr: y_expr, tMax, curT: 0, lastTs: 0 };
    this.playing = true;
    const playBtn = this.panelEl.querySelector('#live-wb-play-btn');
    if (playBtn) playBtn.textContent = 'Pause';
    this.loopMotionFrame();
  }

  loopMotionFrame = (ts = 0) => {
    if (!this.motionState || !this.playing) return;
    if (this.motionState.lastTs) {
      const dt = Math.min(0.05, (ts - this.motionState.lastTs) / 1000);
      this.motionState.curT = (this.motionState.curT + dt) % this.motionState.tMax;
    }
    this.motionState.lastTs = ts || performance.now();
    this.drawMotionCanvasFrame();
    this.rafId = requestAnimationFrame(this.loopMotionFrame);
  };

  drawMotionCanvasFrame() {
    const st = this.motionState;
    if (!st || !this.panelEl) return;
    const canvas = this.panelEl.querySelector('#live-wb-canvas');
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = 600;
    const H = 240;
    if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
      canvas.width = W * dpr;
      canvas.height = H * dpr;
    }
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    const padL = 46;
    const padR = 24;
    const padT = 20;
    const padB = 30;
    const mapX = x => padL + ((x - st.minX) / (st.maxX - st.minX)) * (W - padL - padR);
    const mapY = y => H - padB - ((y - st.minY) / (st.maxY - st.minY)) * (H - padT - padB);

    const cs = getComputedStyle(document.documentElement);
    const textMain = cs.getPropertyValue('--text-main').trim() || '#1f2937';
    const borderCol = cs.getPropertyValue('--border-strong').trim() || '#cbd5e1';

    ctx.clearRect(0, 0, W, H);

    // Axes
    const zeroY = Math.min(H - padB, Math.max(padT, mapY(0)));
    const zeroX = Math.min(W - padR, Math.max(padL, mapX(0)));
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(padL, zeroY);
    ctx.lineTo(W - padR, zeroY);
    ctx.moveTo(zeroX, padT);
    ctx.lineTo(zeroX, H - padB);
    ctx.stroke();

    // Trajectoire complète
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    st.samples.forEach((p, idx) => {
      const px = mapX(p.x);
      const py = mapY(p.y);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Position courante + vecteur vitesse instantané v(t)
    const cx = evalSafeParametricMath(st.xExpr, st.curT);
    const cy = evalSafeParametricMath(st.yExpr, st.curT);
    const eps = 0.02;
    const vx = (evalSafeParametricMath(st.xExpr, st.curT + eps) - cx) / eps;
    const vy = (evalSafeParametricMath(st.yExpr, st.curT + eps) - cy) / eps;
    if (Number.isFinite(cx) && Number.isFinite(cy)) {
      const px = mapX(cx);
      const py = mapY(cy);
      const vNorm = Math.hypot(vx, vy) || 1;
      const dx = (vx / vNorm) * 44;
      const dy = -(vy / vNorm) * 44;

      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + dx, py + dy);
      ctx.stroke();

      ctx.fillStyle = '#0f766e';
      ctx.beginPath();
      ctx.arc(px, py, 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = textMain;
      ctx.font = '600 12px sans-serif';
      ctx.fillText('M(t)', px + 10, py - 8);

      const coordsBadge = this.panelEl.querySelector('#live-wb-motion-coords');
      if (coordsBadge) coordsBadge.textContent = `t = ${st.curT.toFixed(2)}s • (${cx.toFixed(1)}, ${cy.toFixed(1)})`;
      const slider = this.panelEl.querySelector('#live-wb-t-slider');
      if (slider) slider.value = String(Math.round((st.curT / st.tMax) * 100));
    }
    ctx.restore();
  }
}

export const liveWhiteboard = new LiveWhiteboardController();

/** Client WebSocket Gemini 3.8 Live complet (micro PCM 16 kHz -> sortie PCM 24 kHz + outils tableau NON_BLOCKING). */
export class GeminiLiveSession {
  constructor() {
    this.ws = null;
    this.audioCtx = null;
    this.micStream = null;
    this.processor = null;
    this.nextPlayTime = 0;
    this.activeSources = [];
    this.active = false;
  }

  async connect({ token = '', coursId = null, voice = 'Sulafat', langue = 'fr', pageVisible = 1, onStatus, onUnexpectedClose, renderMathFn, onPointPdf, onCapturePageImage, getActiveCourseMeta } = {}) {
    liveWhiteboard.authToken = token || localStorage.getItem('ap_token') || localStorage.getItem('wise_token') || localStorage.getItem('agent_pedagogue_token') || '';
    liveWhiteboard.ensurePanel({ renderMathFn, onNavigatePage: onPointPdf, getActiveCourseMeta });
    liveWhiteboard.show('Connexion Live Audio & Tableau en direct…');

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const q = token ? `?token=${encodeURIComponent(token)}` : '';
    const wsUrl = `${proto}//${window.location.host}/ws/live-tutor${q}`;

    return new Promise(resolve => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) { settled = true; this.close(); resolve(false); }
      }, 9000);

      let ws;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        clearTimeout(timer);
        resolve(false);
        return;
      }
      this.ws = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'init', cours_id: coursId, voice, langue, page_visible: pageVisible }));
      };

      ws.onmessage = async ev => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }

        if (msg.type === 'setup_complete') {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            this.active = true;
            liveWhiteboard.show('Gemini 3.8 Live connecté • Parle pour dessiner et tracer en direct');
            onStatus?.('listening', 'Gemini 3.8 Live actif', 'Parle naturellement — je dessine au tableau en même temps.');
            await this.startMicCapture().catch(() => {});
            resolve(true);
          }
          return;
        }

        if (msg.type === 'error') {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            this.close();
            resolve(false);
          } else {
            const wasActive = this.active;
            this.close();
            if (wasActive && onUnexpectedClose) onUnexpectedClose(msg.error || 'Erreur WebSocket');
            else onStatus?.('idle', 'Session Live interrompue', msg.error || 'Erreur WebSocket');
          }
          return;
        }

        if (msg.type === 'closed') {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            this.close();
            resolve(false);
          } else {
            const wasActive = this.active;
            this.close();
            if (wasActive && onUnexpectedClose) onUnexpectedClose(msg.reason || 'Fin de session');
            else onStatus?.('idle', 'Session Live fermée', msg.reason || 'Fin de session');
          }
          return;
        }

        if (msg.type === 'server_content') {
          if (msg.interrupted) this.clearPlaybackQueue();
          if (msg.inputTranscription) liveWhiteboard.updateTranscript('Toi', msg.inputTranscription);
          if (msg.outputTranscription) {
            liveWhiteboard.updateTranscript('WISE', msg.outputTranscription);
            onStatus?.('speaking', 'WISE Live', msg.outputTranscription.slice(0, 96));
          }
          for (const part of (msg.audioParts || [])) {
            if (part.data) this.enqueuePcm24k(part.data);
          }
          if (msg.turnComplete) {
            onStatus?.('listening', 'Gemini 3.8 Live à l’écoute', 'Tu peux intervenir ou poser la suite.');
          }
        }

        if (msg.type === 'web_sources') {
          liveWhiteboard.showWebSources(msg.sources || []);
          return;
        }

        if (msg.type === 'client_action' && Array.isArray(msg.actions)) {
          for (const action of msg.actions) {
            if (action.type === 'point_pdf_page') {
              try {
                if (onPointPdf) await onPointPdf({ page: action.page, excerpt: action.excerpt || '' });
              } catch {}
              if (action.captureImage && onCapturePageImage) {
                try {
                  const b64 = await onCapturePageImage(action.page);
                  if (b64) this.sendVideoFrame(b64, action.page);
                } catch {}
              }
            } else if (action.type === 'show_web_visuals') {
              liveWhiteboard.showWebVisuals(action);
            } else if (action.type === 'show_web_resources') {
              liveWhiteboard.showWebResources(action);
            }
          }
          return;
        }

        if (msg.type === 'tool_call' && Array.isArray(msg.functionCalls)) {
          const functionResponses = [];
          for (const call of msg.functionCalls) {
            const args = call.args || {};
            if (call.name === 'draw_whiteboard_diagram') liveWhiteboard.drawDiagram(args);
            else if (call.name === 'animate_parametric_motion') liveWhiteboard.animateParametricMotion(args);
            else if (call.name === 'write_equation_step') liveWhiteboard.addEquationStep(args);
            else if (call.name === 'point_pdf_page' && onPointPdf) onPointPdf(args);
            functionResponses.push({
              id: call.id,
              name: call.name,
              response: { ok: true, rendered_on_board: true }
            });
          }
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'tool_response', functionResponses }));
          }
        }
      };

      ws.onerror = () => {
        if (!settled) { settled = true; clearTimeout(timer); this.close(); resolve(false); }
      };
      ws.onclose = () => {
        if (!settled) { settled = true; clearTimeout(timer); resolve(false); }
        this.active = false;
      };
    });
  }

  async startMicCapture() {
    if (!navigator.mediaDevices?.getUserMedia) return;
    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.audioCtx = new Ctx();
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }
    const src = this.audioCtx.createMediaStreamSource(this.micStream);
    const proc = this.audioCtx.createScriptProcessor(4096, 1, 1);
    const silentGain = this.audioCtx.createGain();
    silentGain.gain.value = 0;
    const inRate = this.audioCtx.sampleRate || 48000;

    proc.onaudioprocess = ev => {
      if (!this.active || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const f32 = ev.inputBuffer.getChannelData(0);
      const ratio = inRate / 16000;
      const outLen = Math.max(1, Math.floor(f32.length / ratio));
      const pcm16 = new Int16Array(outLen);
      for (let i = 0; i < outLen; i += 1) {
        const s = Math.max(-1, Math.min(1, f32[Math.floor(i * ratio)] || 0));
        pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      const bytes = new Uint8Array(pcm16.buffer);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
      this.ws.send(JSON.stringify({ type: 'audio', data: btoa(bin) }));
    };

    src.connect(proc);
    proc.connect(silentGain);
    silentGain.connect(this.audioCtx.destination);
    this.processor = proc;
  }

  enqueuePcm24k(base64Data) {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!this.audioCtx) this.audioCtx = new Ctx();
      if (this.audioCtx.state === 'suspended') this.audioCtx.resume().catch(() => {});

      const bin = atob(base64Data);
      const len = Math.floor(bin.length / 2);
      if (!len) return;
      const buf = this.audioCtx.createBuffer(1, len, 24000);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) {
        const lo = bin.charCodeAt(i * 2);
        const hi = bin.charCodeAt(i * 2 + 1);
        let v = (hi << 8) | lo;
        if (v >= 0x8000) v -= 0x10000;
        ch[i] = v / 32768;
      }

      const src = this.audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(this.audioCtx.destination);
      const startAt = Math.max(this.audioCtx.currentTime, this.nextPlayTime || 0);
      src.start(startAt);
      this.nextPlayTime = startAt + buf.duration;
      this.activeSources.push(src);
      src.onended = () => {
        this.activeSources = this.activeSources.filter(s => s !== src);
      };
    } catch {}
  }

  clearPlaybackQueue() {
    for (const src of this.activeSources) {
      try { src.stop(); } catch {}
    }
    this.activeSources = [];
    this.nextPlayTime = 0;
  }

  sendVideoFrame(base64Jpeg, page = 1) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && base64Jpeg) {
      this.ws.send(JSON.stringify({
        type: 'video_frame',
        page: Number(page) || 1,
        data: String(base64Jpeg),
        mimeType: 'image/jpeg'
      }));
    }
  }

  notifyPageChanged(page = 1) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && page) {
      this.ws.send(JSON.stringify({ type: 'page_changed', page: Number(page) || 1 }));
    }
  }

  sendText(text) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && text) {
      this.ws.send(JSON.stringify({ type: 'text', text }));
    }
  }

  close() {
    this.active = false;
    this.clearPlaybackQueue();
    if (this.processor) {
      try { this.processor.disconnect(); } catch {}
      this.processor = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach(t => t.stop());
      this.micStream = null;
    }
    if (this.ws) {
      try { this.ws.close(); } catch {}
      this.ws = null;
    }
    if (this.audioCtx) {
      try { this.audioCtx.close(); } catch {}
      this.audioCtx = null;
    }
  }
}
