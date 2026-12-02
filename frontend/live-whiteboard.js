// Tableau Blanc Interactif Temps Réel (Canvas paramétrique 60 fps + SVG universels + KaTeX + Session WebSocket Gemini 3.8 Live)
import { renderScientificDiagramSvg, sanitizeLatexText, stripOuterMathDelimiters } from './diagram-engine.js';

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
  }

  ensurePanel({ renderMathFn, onNavigatePage } = {}) {
    if (renderMathFn) this.renderMathFn = renderMathFn;
    if (onNavigatePage) this.onNavigatePage = onNavigatePage;
    if (this.panelEl && this.panelEl.isConnected) return this.panelEl;

    const el = document.createElement('section');
    el.id = 'live-whiteboard-panel';
    el.className = 'live-wb-panel hidden';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'Tableau blanc temps réel WISE');
    el.innerHTML = `
      <div class="live-wb-head">
        <div>
          <strong style="font-size:13.5px;">Tableau Blanc Interactif Live</strong>
          <div id="live-wb-status" style="font-size:11.5px; color:var(--text-muted);">Prêt • Animation paramétrique, schémas &amp; équations en direct</div>
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <button type="button" id="live-wb-demo-btn" class="btn-outline btn-xs">Démo projectile</button>
          <button type="button" id="live-wb-clear-btn" class="btn-outline btn-xs">Effacer</button>
          <button type="button" id="live-wb-close-btn" class="btn-outline btn-xs">Fermer</button>
        </div>
      </div>
      <div id="live-wb-transcript" class="live-wb-transcript hidden"></div>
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
      <div id="live-wb-equations" class="live-wb-stack"></div>
    `;
    document.body.appendChild(el);
    this.panelEl = el;

    el.querySelector('#live-wb-close-btn')?.addEventListener('click', () => this.hide());
    el.querySelector('#live-wb-clear-btn')?.addEventListener('click', () => this.clear());
    el.querySelector('#live-wb-demo-btn')?.addEventListener('click', () => {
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
    });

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
    if (statusText) {
      const st = el.querySelector('#live-wb-status');
      if (st) st.textContent = statusText;
    }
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
    const tr = this.panelEl.querySelector('#live-wb-transcript');
    if (diag) diag.innerHTML = '';
    if (eqs) eqs.innerHTML = '';
    if (tr) { tr.innerHTML = ''; tr.classList.add('hidden'); }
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
      <div style="font-size:12px; font-weight:700; color:var(--accent); margin-bottom:4px;">${String(step_title || 'Équation').replace(/</g, '&lt;')}</div>
      <div class="live-wb-math" style="font-size:14.5px; margin:4px 0;">$$${cleanEq}$$</div>
      ${explanation ? `<div style="font-size:12px; color:var(--text-muted);">${sanitizeLatexText(explanation).replace(/</g, '&lt;')}</div>` : ''}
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
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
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

  async connect({ token = '', coursId = null, voice = 'Sulafat', langue = 'fr', pageVisible = 1, onStatus, renderMathFn, onPointPdf, onCapturePageImage }) {
    liveWhiteboard.ensurePanel({ renderMathFn, onNavigatePage: onPointPdf });
    liveWhiteboard.show('Connexion Gemini 3.8 Live (WebSocket temps réel)…');

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const q = token ? `?token=${encodeURIComponent(token)}` : '';
    const wsUrl = `${proto}//${window.location.host}/ws/live-tutor${q}`;

    return new Promise(resolve => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) { settled = true; this.close(); resolve(false); }
      }, 6000);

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
            onStatus?.('idle', 'Session Live interrompue', msg.error || 'Erreur WebSocket');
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
    this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.audioCtx = new Ctx();
    const src = this.audioCtx.createMediaStreamSource(this.micStream);
    const proc = this.audioCtx.createScriptProcessor(4096, 1, 1);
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
    proc.connect(this.audioCtx.destination);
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
  }
}
