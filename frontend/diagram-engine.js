// Moteur de Schémas Scientifiques Vectoriels 2026 & Normalisation LaTeX (ES Module pur sans dépendance externe)

const SAFE_PALETTE = [
  'var(--svg-blue, #2563eb)',
  'var(--svg-sky, #0284c7)',
  'var(--svg-green, #059669)',
  'var(--svg-amber, #d97706)',
  'var(--svg-red, #dc2626)',
  'var(--svg-teal, #0f766e)'
];

function wrapSvgWords(str = '', maxPerLine = 26, maxLines = 2) {
  const words = String(str || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w.slice(0, maxPerLine);
    } else if (cur.length + 1 + w.length <= maxPerLine) {
      cur += ` ${w}`;
    } else {
      lines.push(cur);
      if (lines.length >= maxLines) { cur = ''; break; }
      cur = w.slice(0, maxPerLine);
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

export function escapeSvgText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Corrige les séquences LaTeX doublement échappées, les caractères de contrôle JSON (\t/\f/\r/\b) et normalise les délimiteurs. */
export function sanitizeLatexText(raw) {
  let txt = String(raw ?? '');
  txt = txt
    .replace(/\t(imes|ext|extbf|au|heta|an|frac|o|riangle)\b/g, '\\t$1')
    .replace(/\f(rac)\b/g, '\\f$1')
    .replace(/\r(ight|ho|angle|ightarrow)\b/g, '\\r$1')
    .replace(/\x08(eta|ar|egin|inom)\b/g, '\\b$1');
  txt = txt.replace(
    /\\\\(frac|dfrac|tfrac|vec|overrightarrow|widehat|bar|dot|ddot|sqrt|sum|prod|int|oint|lim|Delta|delta|Sigma|Omega|omega|alpha|beta|gamma|theta|lambda|mu|nu|pi|rho|sigma|tau|phi|varphi|psi|times|cdot|div|pm|mp|approx|equiv|sim|propto|le|leq|ge|geq|neq|rightarrow|longrightarrow|Rightarrow|iff|implies|infty|partial|nabla|mathrm|text|textbf|mathbf|mathcal|left|right|sin|cos|tan|ln|log|exp|degree|circ)\b/g,
    '\\$1'
  );
  txt = txt
    .replace(/\\\[/g, '$$')
    .replace(/\\\]/g, '$$')
    .replace(/\\\(/g, '$')
    .replace(/\\\)/g, '$')
    .replace(/\u2212/g, '-')
    .trim();
  return txt;
}

/** Enveloppe une équation isolée en LaTeX $$...$$ sans dupliquer les délimiteurs. */
export function stripOuterMathDelimiters(raw) {
  let s = sanitizeLatexText(raw);
  if (s.startsWith('$$') && s.endsWith('$$') && s.length > 4) {
    s = s.slice(2, -2).trim();
  } else if (s.startsWith('$') && s.endsWith('$') && s.length > 2) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function sanitizeSafeColor(color, fallbackIdx = 0) {
  const c = String(color || '').trim().toLowerCase();
  const forbidden = new Set(['#6366f1', '#8b5cf6', '#7c3aed', '#a855f7', '#9333ea']);
  if (!c || forbidden.has(c) || !/^#[0-9a-f]{3,8}$/i.test(c)) {
    return SAFE_PALETTE[fallbackIdx % SAFE_PALETTE.length];
  }
  return c;
}

/** Kit SVG 2026 partagé : ombre portée douce, grille architecturale fine et dégradé de carte éditoriale. */
function buildProSvgDefs(uid, accentHex = '#2563eb') {
  return `
    <filter id="shadow-${uid}" x="-10%" y="-12%" width="124%" height="132%">
      <feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#0f172a" flood-opacity="0.09" />
    </filter>
    <pattern id="dots-${uid}" width="20" height="20" patternUnits="userSpaceOnUse">
      <circle cx="1.5" cy="1.5" r="0.95" fill="var(--border-strong)" opacity="0.45" />
    </pattern>
    <linearGradient id="surface-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="var(--bg-card)" />
      <stop offset="100%" stop-color="var(--bg-muted)" />
    </linearGradient>
    <linearGradient id="accentGrad-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${accentHex}" stop-opacity="0.16" />
      <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0.06" />
    </linearGradient>
    <marker id="sleek-axis-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
      <path d="M0,1 L8,4 L0,7 Q2,4 0,1 Z" fill="var(--text-main)" />
    </marker>
  `;
}

/** Étiquette pilule lisible avec solveur anti-collision 2D pour ne jamais superposer deux labels SVG. */
function pillBadge(x, y, text, strokeCol = '#2563eb', anchor = 'middle', textCol = null, placedBoxes = null) {
  const safe = escapeSvgText(text);
  const w = Math.max(36, Math.min(200, safe.length * 6.4 + 16));
  const h = 19.5;

  const boxFor = (cx, cy) => {
    const rawRx = anchor === 'start' ? cx - 6 : anchor === 'end' ? cx - w + 6 : cx - w / 2;
    const rx = Math.max(16, Math.min(624 - w, rawRx));
    const ry = Math.max(14, Math.min(272 - h, cy - 14));
    return { rx, ry, w, h };
  };

  let chosen = boxFor(x, y);
  if (Array.isArray(placedBoxes)) {
    const offsets = [
      [0, 0], [0, -24], [0, 24], [46, 0], [-46, 0],
      [46, -24], [-46, -24], [46, 24], [-46, 24], [0, -48], [0, 48]
    ];
    const intersects = (a, b) => !(a.rx + a.w + 4 <= b.rx || b.rx + b.w + 4 <= a.rx || a.ry + a.h + 4 <= b.ry || b.ry + b.h + 4 <= a.ry);
    for (const [dx, dy] of offsets) {
      const cand = boxFor(x + dx, y + dy);
      if (!placedBoxes.some(b => intersects(cand, b))) {
        chosen = cand;
        break;
      }
    }
    placedBoxes.push(chosen);
  }

  const tx = chosen.rx + chosen.w / 2;
  const ty = chosen.ry + 13.5;
  return `
    <g>
      <rect x="${chosen.rx.toFixed(1)}" y="${chosen.ry.toFixed(1)}" width="${chosen.w.toFixed(1)}" height="${chosen.h}" rx="9.75" fill="var(--bg-card)" stroke="${strokeCol}" stroke-width="1.25" opacity="0.96" />
      <text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" fill="${textCol || strokeCol}" font-size="10.8" font-weight="700">${safe}</text>
    </g>
  `;
}

/** Conversion d'une liste de points en courbe cubique lissée (Catmull-Rom -> Bézier). */
function smoothSplinePath(pts = []) {
  if (!pts.length) return '';
  if (pts.length === 1) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  if (pts.length === 2) return `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)} L${pts[1].x.toFixed(1)},${pts[1].y.toFixed(1)}`;
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i === 0 ? i : i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

function renderVectorsForcesSvg(cfg = {}, uid = 'v1') {
  const rawAngle = cfg.angle_deg ?? cfg.angle ?? cfg.incline_deg ?? cfg.pente_deg ?? cfg.alpha ?? 0;
  const angleDeg = Math.max(-45, Math.min(45, Number(rawAngle) || 0));
  const hasSurface = cfg.show_surface === true || angleDeg !== 0;
  const rad = (angleDeg * Math.PI) / 180;
  const cx = 320;
  const cy = 148;
  const sysLabel = escapeSvgText(cfg.system_label || cfg.body_label || 'S');

  const pLen = 195;
  const planeOffsetY = cy + 22;
  const gx1 = cx - pLen * Math.cos(rad);
  const gy1 = planeOffsetY + pLen * Math.sin(rad);
  const gx2 = cx + pLen * Math.cos(rad);
  const gy2 = planeOffsetY - pLen * Math.sin(rad);

  const vectors = Array.isArray(cfg.vectors) && cfg.vectors.length
    ? cfg.vectors.slice(0, 6)
    : [
        { label: 'P', angle_deg: -90, color: '#dc2626', length: 78 },
        { label: 'R_N', angle_deg: 90 + angleDeg, color: '#2563eb', length: 74 },
        { label: 'F', angle_deg: angleDeg, color: '#059669', length: 86 }
      ];

  const markers = vectors.map((v, i) => {
    const col = sanitizeSafeColor(v.color, i);
    return `<marker id="arrow-${uid}-${i}" markerWidth="9" markerHeight="9" refX="7.5" refY="4.5" orient="auto"><path d="M0,1.2 L8.5,4.5 L0,7.8 Q2.2,4.5 0,1.2 Z" fill="${col}" /></marker>`;
  }).join('');

  const placedBoxes = [
    { rx: cx - 32, ry: cy - 22, w: 64, h: 44 },
    { rx: 36, ry: 152, w: 118, h: 102 }
  ];

  const defaultAngles = [-90, 90 + angleDeg, angleDeg, 180 + angleDeg, 45, 135];
  const arrowsSvg = vectors.map((v, i) => {
    const col = sanitizeSafeColor(v.color, i);
    let degVal = v.angle_deg ?? v.angle ?? v.deg;
    if (degVal === undefined && (v.dx !== undefined || v.dy !== undefined)) {
      degVal = (Math.atan2(-(Number(v.dy) || 0), Number(v.dx) || 0) * 180) / Math.PI;
    }
    if (degVal === undefined || !Number.isFinite(Number(degVal))) {
      degVal = defaultAngles[i % defaultAngles.length];
    }
    const vRad = (Number(degVal) * Math.PI) / 180;
    const len = Math.max(44, Math.min(112, Number(v.length ?? v.len) || 82));
    const x2 = cx + len * Math.cos(vRad);
    const y2 = cy - len * Math.sin(vRad);
    const lx = cx + (len + 26) * Math.cos(vRad);
    const ly = cy - (len + 24) * Math.sin(vRad) + 4;
    const anchor = Math.cos(vRad) > 0.25 ? 'start' : Math.cos(vRad) < -0.25 ? 'end' : 'middle';
    const rawLbl = String(v.label || v.name || v.symbol || `F${i + 1}`).trim();
    const valTag = v.value || v.detail ? ` · ${String(v.value || v.detail).slice(0, 14)}` : '';
    const txt = (v.is_vector !== false ? '→' : '') + rawLbl + valTag;
    return `
      <line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${col}" stroke-width="4.6" stroke-linecap="round" opacity="0.16" />
      <line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${col}" stroke-width="2.7" stroke-linecap="round" marker-end="url(#arrow-${uid}-${i})" />
      ${pillBadge(lx, ly, txt, col, anchor, null, placedBoxes)}
    `;
  }).join('');

  return `
    <svg viewBox="0 0 640 286" width="100%" height="264" role="img" aria-label="Schéma bilan des forces" style="display:block; max-width:100%;">
      <defs>${buildProSvgDefs(uid)}${markers}</defs>
      <rect x="12" y="10" width="616" height="266" rx="14" fill="url(#dots-${uid})" stroke="var(--border)" stroke-width="1" />
      <!-- Repère orthonormé épuré -->
      <line x1="44" y1="244" x2="132" y2="244" stroke="var(--text-muted)" stroke-width="1.5" marker-end="url(#sleek-axis-${uid})" />
      <text x="140" y="248" fill="var(--text-muted)" font-size="11.5" font-weight="700">x</text>
      <line x1="44" y1="244" x2="44" y2="168" stroke="var(--text-muted)" stroke-width="1.5" marker-end="url(#sleek-axis-${uid})" />
      <text x="40" y="159" fill="var(--text-muted)" font-size="11.5" font-weight="700">y</text>

      ${hasSurface ? `
        <line x1="${gx1.toFixed(1)}" y1="${gy1.toFixed(1)}" x2="${gx2.toFixed(1)}" y2="${gy2.toFixed(1)}" stroke="var(--text-main)" stroke-width="3.2" stroke-linecap="round" />
        ${angleDeg !== 0 ? `
          <line x1="${gx1.toFixed(1)}" y1="${gy1.toFixed(1)}" x2="${(gx1 + 148).toFixed(1)}" y2="${gy1.toFixed(1)}" stroke="var(--border-strong)" stroke-width="1.4" stroke-dasharray="4 4" />
          ${pillBadge(gx1 + 92, gy1 - 12, `alpha = ${Math.abs(angleDeg)}°`, '#0284c7', 'middle')}
        ` : ''}
        <g transform="rotate(${-angleDeg} ${cx} ${cy})" filter="url(#shadow-${uid})">
          <rect x="${cx - 28}" y="${cy - 20}" width="56" height="40" rx="10" fill="url(#accentGrad-${uid})" stroke="#2563eb" stroke-width="2" />
        </g>
      ` : `
        <g filter="url(#shadow-${uid})">
          <circle cx="${cx}" cy="${cy}" r="18" fill="url(#accentGrad-${uid})" stroke="#2563eb" stroke-width="2" />
        </g>
      `}
      <circle cx="${cx}" cy="${cy}" r="4.2" fill="#2563eb" />
      <text x="${cx + 15}" y="${cy - 12}" fill="var(--text-main)" font-size="11.5" font-weight="700">${sysLabel}</text>

      ${arrowsSvg}
    </svg>
  `;
}

function renderCircuitComponent(typeStr, label, x, y, uid, horizontal = true) {
  const t = String(typeStr || 'resistor').toLowerCase();
  const safeLbl = escapeSvgText(label || typeStr);
  if (t.includes('gen') || t.includes('source') || t.includes('pile')) {
    return `
      <g filter="url(#shadow-${uid})">
        <circle cx="${x}" cy="${y}" r="20" fill="url(#surface-${uid})" stroke="#2563eb" stroke-width="2.2" />
        <path d="M${x - 8} ${y} Q${x - 4} ${y - 7} ${x} ${y} T${x + 8} ${y}" fill="none" stroke="#2563eb" stroke-width="1.8" />
      </g>
      ${pillBadge(x, y - 28, safeLbl, '#2563eb')}
    `;
  }
  if (t.includes('cond') || t.includes('cap')) {
    return horizontal ? `
      <rect x="${x - 11}" y="${y - 16}" width="22" height="32" rx="4" fill="var(--bg-panel)" />
      <line x1="${x - 6}" y1="${y - 15}" x2="${x - 6}" y2="${y + 15}" stroke="#0284c7" stroke-width="3" stroke-linecap="round" />
      <line x1="${x + 6}" y1="${y - 15}" x2="${x + 6}" y2="${y + 15}" stroke="#0284c7" stroke-width="3" stroke-linecap="round" />
      ${pillBadge(x, y - 24, safeLbl, '#0284c7')}
    ` : `
      <rect x="${x - 16}" y="${y - 11}" width="32" height="22" rx="4" fill="var(--bg-panel)" />
      <line x1="${x - 15}" y1="${y - 6}" x2="${x + 15}" y2="${y - 6}" stroke="#0284c7" stroke-width="3" stroke-linecap="round" />
      <line x1="${x - 15}" y1="${y + 6}" x2="${x + 15}" y2="${y + 6}" stroke="#0284c7" stroke-width="3" stroke-linecap="round" />
      ${pillBadge(x + 26, y + 4, safeLbl, '#0284c7', 'start')}
    `;
  }
  if (t.includes('bob') || t.includes('induc')) {
    return `
      <rect x="${x - 26}" y="${y - 12}" width="52" height="24" fill="var(--bg-panel)" />
      <path d="M${x - 24} ${y} c3,-13 9,-13 12,0 c3,-13 9,-13 12,0 c3,-13 9,-13 12,0 c3,-13 9,-13 12,0" fill="none" stroke="#059669" stroke-width="2.4" stroke-linecap="round" />
      ${pillBadge(x, y - 20, safeLbl, '#059669')}
    `;
  }
  if (t.includes('inter') || t.includes('switch')) {
    return `
      <rect x="${x - 18}" y="${y - 12}" width="36" height="24" fill="var(--bg-panel)" />
      <circle cx="${x - 14}" cy="${y}" r="3.4" fill="var(--bg-card)" stroke="var(--text-main)" stroke-width="1.8" />
      <circle cx="${x + 14}" cy="${y}" r="3.4" fill="var(--bg-card)" stroke="var(--text-main)" stroke-width="1.8" />
      <line x1="${x - 12}" y1="${y}" x2="${x + 13}" y2="${y - 13}" stroke="#0f766e" stroke-width="2.4" stroke-linecap="round" />
      ${pillBadge(x, y + 26, safeLbl, '#0f766e')}
    `;
  }
  return horizontal ? `
    <g filter="url(#shadow-${uid})">
      <rect x="${x - 28}" y="${y - 13}" width="56" height="26" rx="7" fill="url(#surface-${uid})" stroke="#d97706" stroke-width="2.1" />
      <text x="${x}" y="${y + 4}" text-anchor="middle" fill="#d97706" font-size="11.5" font-weight="700">${safeLbl}</text>
    </g>
  ` : `
    <g filter="url(#shadow-${uid})">
      <rect x="${x - 13}" y="${y - 26}" width="26" height="52" rx="7" fill="url(#surface-${uid})" stroke="#d97706" stroke-width="2.1" />
      <text x="${x}" y="${y + 4}" text-anchor="middle" fill="#d97706" font-size="11" font-weight="700">${safeLbl}</text>
    </g>
  `;
}

function renderCircuitSvg(cfg = {}, uid = 'c1') {
  const comps = Array.isArray(cfg.components) && cfg.components.length
    ? cfg.components.slice(0, 4)
    : ['generator:E', 'resistor:R', 'capacitor:C', 'switch:K'];
  const currentLbl = escapeSvgText(cfg.current_label || 'I');
  const slots = [
    { x: 132, y: 146, h: false },
    { x: 320, y: 68, h: true },
    { x: 508, y: 146, h: false },
    { x: 320, y: 224, h: true }
  ];

  const itemsSvg = comps.map((raw, idx) => {
    const [rawType, rawLbl] = String(raw).split(':');
    const slot = slots[idx];
    return renderCircuitComponent(rawType, rawLbl || rawType, slot.x, slot.y, uid, slot.h);
  }).join('');

  return `
    <svg viewBox="0 0 640 286" width="100%" height="264" role="img" aria-label="Schéma électrique" style="display:block; max-width:100%;">
      <defs>
        ${buildProSvgDefs(uid, '#0284c7')}
        <marker id="curr-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Q2,4 0,1 Z" fill="#dc2626" /></marker>
      </defs>
      <rect x="12" y="10" width="616" height="266" rx="14" fill="url(#dots-${uid})" stroke="var(--border)" stroke-width="1" />
      <rect x="132" y="68" width="376" height="156" rx="12" fill="none" stroke="var(--text-main)" stroke-width="2.3" />
      <line x1="176" y1="68" x2="236" y2="68" stroke="#dc2626" stroke-width="2.8" marker-end="url(#curr-${uid})" />
      ${pillBadge(205, 50, currentLbl, '#dc2626')}
      ${itemsSvg}
    </svg>
  `;
}

function evaluateCurveFn(fnName, tNorm) {
  switch (String(fnName || 'quadratic').toLowerCase()) {
    case 'sine':
      return 0.5 + 0.38 * Math.sin(tNorm * 2 * Math.PI);
    case 'damped_sine':
      return 0.5 + 0.42 * Math.exp(-2.3 * tNorm) * Math.cos(tNorm * 4 * Math.PI);
    case 'exponential_decay':
      return 0.1 + 0.78 * Math.exp(-3.4 * tNorm);
    case 'exponential_growth':
      return Math.min(0.95, 0.08 * Math.exp(2.45 * tNorm));
    case 'linear':
      return 0.14 + 0.72 * tNorm;
    case 'hyperbola':
      return 0.08 + 0.78 / (1 + 5.5 * tNorm);
    case 'quadratic':
    default:
      return 0.12 + 0.75 * (4 * (tNorm - 0.5) * (tNorm - 0.5));
  }
}

function renderGraphCurveSvg(cfg = {}, uid = 'g1') {
  const x0 = 86;
  const y0 = 236;
  const w = 474;
  const h = 182;
  const xLabel = escapeSvgText(cfg.x_label || 'x');
  const yLabel = escapeSvgText(cfg.y_label || 'y');
  const annotation = escapeSvgText(cfg.annotation || '');

  const curvePts = [];
  if (Array.isArray(cfg.points) && cfg.points.length >= 2) {
    const xs = cfg.points.map(p => Number(p.x) || 0);
    const ys = cfg.points.map(p => Number(p.y) || 0);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs) === minX ? minX + 1 : Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys) === minY ? minY + 1 : Math.max(...ys);
    cfg.points.forEach(p => {
      curvePts.push({
        x: x0 + 12 + ((Number(p.x) - minX) / (maxX - minX)) * (w - 28),
        y: y0 - 8 - ((Number(p.y) - minY) / (maxY - minY)) * (h - 24)
      });
    });
  } else {
    for (let i = 0; i <= 28; i += 1) {
      const t = i / 28;
      const val = evaluateCurveFn(cfg.fn, t);
      curvePts.push({
        x: x0 + 12 + t * (w - 28),
        y: y0 - val * (h - 18)
      });
    }
  }

  const pathD = smoothSplinePath(curvePts);
  const firstPt = curvePts[0];
  const lastPt = curvePts[curvePts.length - 1];
  const areaD = curvePts.length >= 2
    ? `${pathD} L${lastPt.x.toFixed(1)},${y0} L${firstPt.x.toFixed(1)},${y0} Z`
    : '';

  const formatTick = v => (Math.abs(v) >= 100 || (Math.abs(v) > 0 && Math.abs(v) < 0.1))
    ? v.toExponential(1)
    : String(Math.round(v * 10) / 10);
  const hasPts = Array.isArray(cfg.points) && cfg.points.length >= 2;
  const xsRange = hasPts ? cfg.points.map(p => Number(p.x) || 0) : [0, 1];
  const ysRange = hasPts ? cfg.points.map(p => Number(p.y) || 0) : [0, 1];
  const xMinTick = Math.min(...xsRange);
  const xMaxTick = Math.max(...xsRange) === xMinTick ? xMinTick + 1 : Math.max(...xsRange);
  const yMinTick = Math.min(...ysRange);
  const yMaxTick = Math.max(...ysRange) === yMinTick ? yMinTick + 1 : Math.max(...ysRange);

  const gridLines = [1, 2, 3, 4].map(k => {
    const gx = x0 + (k * w) / 5;
    const gy = y0 - (k * h) / 4;
    const xVal = xMinTick + (k / 5) * (xMaxTick - xMinTick);
    const yVal = yMinTick + (k / 4) * (yMaxTick - yMinTick);
    return `
      <line x1="${gx.toFixed(1)}" y1="${y0}" x2="${gx.toFixed(1)}" y2="${y0 - h}" stroke="var(--border)" stroke-width="0.9" stroke-dasharray="3 4" opacity="0.7" />
      <line x1="${x0}" y1="${gy.toFixed(1)}" x2="${x0 + w}" y2="${gy.toFixed(1)}" stroke="var(--border)" stroke-width="0.9" stroke-dasharray="3 4" opacity="0.7" />
      <line x1="${gx.toFixed(1)}" y1="${y0 - 3}" x2="${gx.toFixed(1)}" y2="${y0 + 3}" stroke="var(--text-muted)" stroke-width="1.2" />
      <line x1="${x0 - 3}" y1="${gy.toFixed(1)}" x2="${x0 + 3}" y2="${gy.toFixed(1)}" stroke="var(--text-muted)" stroke-width="1.2" />
      <text x="${gx.toFixed(1)}" y="${y0 + 15}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5">${formatTick(xVal)}</text>
      <text x="${x0 - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="10.5">${formatTick(yVal)}</text>
    `;
  }).join('');

  let highlightSvg = '';
  let annX = 485;
  if (cfg.highlight_point && (cfg.highlight_point.x_norm !== undefined || cfg.highlight_point.y_norm !== undefined)) {
    const xn = Math.max(0.05, Math.min(0.95, Number(cfg.highlight_point.x_norm) || 0.5));
    const yn = Math.max(0.05, Math.min(0.95, Number(cfg.highlight_point.y_norm) || 0.5));
    const hx = x0 + 12 + xn * (w - 28);
    const hy = y0 - yn * (h - 18);
    const hLbl = escapeSvgText(String(cfg.highlight_point.label || 'Point critique').slice(0, 26));
    const lblAnchor = hx > 410 ? 'end' : 'start';
    const lblX = hx > 410 ? hx - 10 : hx + 10;
    if (hx > 330 && hy < 105) annX = 210;
    highlightSvg = `
      <line x1="${hx.toFixed(1)}" y1="${y0}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="var(--svg-red, #dc2626)" stroke-width="1.4" stroke-dasharray="4 3" />
      <line x1="${x0}" y1="${hy.toFixed(1)}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="var(--svg-red, #dc2626)" stroke-width="1.4" stroke-dasharray="4 3" />
      <circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="8" fill="var(--svg-red, #dc2626)" opacity="0.16" />
      <circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="4.8" fill="var(--svg-red, #dc2626)" stroke="#ffffff" stroke-width="1.6" />
      ${pillBadge(lblX, Math.max(30, hy - 12), hLbl, 'var(--svg-red, #dc2626)', lblAnchor)}
    `;
  }

  return `
    <svg viewBox="0 0 640 286" width="100%" height="264" role="img" aria-label="Courbe graphique" style="display:block; max-width:100%;">
      <defs>
        ${buildProSvgDefs(uid)}
        <linearGradient id="area-${uid}" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="var(--svg-blue, #2563eb)" stop-opacity="0.22" />
          <stop offset="100%" stop-color="var(--svg-blue, #2563eb)" stop-opacity="0.01" />
        </linearGradient>
      </defs>
      <rect x="12" y="10" width="616" height="266" rx="14" fill="var(--bg-card)" stroke="var(--border)" stroke-width="1" />
      ${gridLines}
      ${areaD ? `<path d="${areaD}" fill="url(#area-${uid})" />` : ''}
      <line x1="${x0}" y1="${y0}" x2="${x0 + w + 18}" y2="${y0}" stroke="var(--text-main)" stroke-width="2" marker-end="url(#sleek-axis-${uid})" />
      <line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 - h - 18}" stroke="var(--text-main)" stroke-width="2" marker-end="url(#sleek-axis-${uid})" />
      <text x="${x0 + w + 16}" y="${y0 + 18}" text-anchor="end" fill="var(--text-main)" font-size="12" font-weight="700">${xLabel}</text>
      <text x="${x0 + 10}" y="${y0 - h - 10}" text-anchor="start" fill="var(--text-main)" font-size="12" font-weight="700">${yLabel}</text>
      <path d="${pathD}" fill="none" stroke="var(--svg-blue, #2563eb)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
      ${highlightSvg}
      ${annotation ? pillBadge(annX, 34, annotation, 'var(--svg-green, #059669)') : ''}
    </svg>
  `;
}

function renderGeometrySvg(cfg = {}, uid = 'geo1') {
  const pts = Array.isArray(cfg.points) && cfg.points.length >= 2
    ? cfg.points.slice(0, 8)
    : [
        { x: 170, y: 224, label: 'A' },
        { x: 470, y: 224, label: 'B' },
        { x: 295, y: 74, label: 'C' }
      ];
  const polyPoints = pts.map(p => `${Number(p.x) || 100},${Number(p.y) || 100}`).join(' ');
  const cxAvg = pts.reduce((s, p) => s + Number(p.x || 0), 0) / pts.length;
  const cyAvg = pts.reduce((s, p) => s + Number(p.y || 0), 0) / pts.length;

  const verticesSvg = pts.map(p => {
    const px = Number(p.x) || 100;
    const py = Number(p.y) || 100;
    const dx = px >= cxAvg ? 16 : -16;
    const dy = py >= cyAvg ? 20 : -12;
    return `
      <circle cx="${px}" cy="${py}" r="7.5" fill="#dc2626" opacity="0.16" />
      <circle cx="${px}" cy="${py}" r="4.5" fill="#dc2626" stroke="#ffffff" stroke-width="1.5" />
      <text x="${px + dx}" y="${py + dy}" text-anchor="middle" fill="var(--text-main)" font-size="13.5" font-weight="800">${escapeSvgText(p.label || '')}</text>
    `;
  }).join('');

  const cSpec = cfg.circle && cfg.circle.r
    ? `<circle cx="${Number(cfg.circle.cx) || 320}" cy="${Number(cfg.circle.cy) || 145}" r="${Number(cfg.circle.r)}" fill="none" stroke="#059669" stroke-width="2.1" stroke-dasharray="6 4" />
       ${cfg.circle.label ? pillBadge((Number(cfg.circle.cx) || 320) + Number(cfg.circle.r) + 14, Number(cfg.circle.cy) || 145, cfg.circle.label, '#059669', 'start') : ''}`
    : '';

  return `
    <svg viewBox="0 0 640 286" width="100%" height="264" role="img" aria-label="Figure géométrique" style="display:block; max-width:100%;">
      <defs>${buildProSvgDefs(uid)}</defs>
      <rect x="12" y="10" width="616" height="266" rx="14" fill="url(#dots-${uid})" stroke="var(--border)" stroke-width="1" />
      ${cSpec}
      <g filter="url(#shadow-${uid})">
        <polygon points="${polyPoints}" fill="url(#accentGrad-${uid})" stroke="#2563eb" stroke-width="2.5" stroke-linejoin="round" />
      </g>
      ${verticesSvg}
    </svg>
  `;
}

function renderProcessFlowSvg(cfg = {}, uid = 'p1') {
  const steps = Array.isArray(cfg.steps) && cfg.steps.length
    ? cfg.steps.slice(0, 4)
    : [
        { title: 'Données & SI', detail: 'Hypothèses vérifiées' },
        { title: 'Loi directrice', detail: 'Expression littérale' },
        { title: 'Application', detail: 'Calcul & Conclusion' }
      ];
  const count = steps.length;
  const gap = 28;
  const boxW = Math.floor((576 - gap * (count - 1)) / count);
  const startX = Math.floor((640 - (boxW * count + gap * (count - 1))) / 2);

  const itemsSvg = steps.map((st, idx) => {
    const x = startX + idx * (boxW + gap);
    const col = SAFE_PALETTE[idx % SAFE_PALETTE.length];
    const arrow = idx < count - 1
      ? `<path d="M${x + boxW + 3} 126 C${x + boxW + gap * 0.4} 118, ${x + boxW + gap * 0.6} 118, ${x + boxW + gap - 4} 126" fill="none" stroke="var(--text-muted)" stroke-width="2.1" marker-end="url(#pf-${uid})" />`
      : '';
    const detailLines = wrapSvgWords(st.detail, 24, 2);
    return `
      <g filter="url(#shadow-${uid})">
        <rect x="${x}" y="70" width="${boxW}" height="114" rx="14" fill="url(#surface-${uid})" stroke="${col}" stroke-width="1.6" />
        <rect x="${x + 1}" y="70" width="${boxW - 2}" height="5" rx="3" fill="${col}" />
      </g>
      <circle cx="${x + 22}" cy="96" r="11" fill="${col}" />
      <text x="${x + 22}" y="100" text-anchor="middle" fill="#ffffff" font-size="11.5" font-weight="800">${idx + 1}</text>
      <text x="${x + 40}" y="100" fill="${col}" font-size="12.5" font-weight="700">${escapeSvgText(String(st.title || '').slice(0, 18))}</text>
      <text x="${x + 16}" y="132" fill="var(--text-main)" font-size="11.5" font-weight="500">${escapeSvgText(detailLines[0] || '')}</text>
      <text x="${x + 16}" y="152" fill="var(--text-muted)" font-size="11">${escapeSvgText(detailLines[1] || '')}</text>
      ${arrow}
    `;
  }).join('');

  return `
    <svg viewBox="0 0 640 242" width="100%" height="220" role="img" aria-label="Enchaînement méthodologique" style="display:block; max-width:100%;">
      <defs>
        ${buildProSvgDefs(uid)}
        <marker id="pf-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Q2,4 0,1 Z" fill="var(--text-muted)" /></marker>
      </defs>
      <rect x="12" y="10" width="616" height="222" rx="14" fill="url(#dots-${uid})" stroke="var(--border)" stroke-width="1" />
      ${itemsSvg}
    </svg>
  `;
}

function renderConceptMapSvg(cfg = {}, uid = 'cm1') {
  const centerLabel = escapeSvgText(String(cfg.center || 'Notion Clé').slice(0, 28));
  const nodes = Array.isArray(cfg.nodes) && cfg.nodes.length
    ? cfg.nodes.slice(0, 6)
    : [
        { label: 'Définition', detail: 'Sens physique exact' },
        { label: 'Formule & SI', detail: 'Expression & unités' },
        { label: 'Conditions', detail: 'Domaine de validité' },
        { label: 'Application', detail: 'Cas pratique type' }
      ];
  const cx = 320;
  const cy = 144;
  const rx = 212;
  const ry = 94;

  const nodesSvg = nodes.map((nd, idx) => {
    const theta = (idx / nodes.length) * 2 * Math.PI - Math.PI / 2;
    const nx = cx + rx * Math.cos(theta);
    const ny = cy + ry * Math.sin(theta);
    const col = SAFE_PALETTE[idx % SAFE_PALETTE.length];
    const ctrlX = (cx + nx) / 2 + (ny - cy) * 0.14;
    const ctrlY = (cy + ny) / 2 - (nx - cx) * 0.14;
    return `
      <path d="M ${cx} ${cy} Q ${ctrlX.toFixed(1)} ${ctrlY.toFixed(1)} ${nx.toFixed(1)} ${ny.toFixed(1)}" fill="none" stroke="${col}" stroke-width="2" stroke-opacity="0.7" />
      <g filter="url(#shadow-${uid})">
        <rect x="${(nx - 82).toFixed(1)}" y="${(ny - 25).toFixed(1)}" width="164" height="50" rx="13" fill="url(#surface-${uid})" stroke="${col}" stroke-width="1.6" />
        <circle cx="${(nx - 66).toFixed(1)}" cy="${(ny - 6).toFixed(1)}" r="4" fill="${col}" />
      </g>
      <text x="${(nx - 56).toFixed(1)}" y="${(ny - 2).toFixed(1)}" fill="${col}" font-size="11.5" font-weight="700">${escapeSvgText(String(nd.label || '').slice(0, 20))}</text>
      <text x="${nx.toFixed(1)}" y="${(ny + 15).toFixed(1)}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5">${escapeSvgText(String(nd.detail || '').slice(0, 25))}</text>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 640 288" width="100%" height="266" role="img" aria-label="Carte conceptuelle" style="display:block; max-width:100%;">
      <defs>
        ${buildProSvgDefs(uid)}
        <linearGradient id="hub-${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#3b82f6" />
          <stop offset="100%" stop-color="#1d4ed8" />
        </linearGradient>
      </defs>
      <rect x="12" y="10" width="616" height="268" rx="14" fill="url(#dots-${uid})" stroke="var(--border)" stroke-width="1" />
      ${nodesSvg}
      <g filter="url(#shadow-${uid})">
        <rect x="${cx - 94}" y="${cy - 27}" width="188" height="54" rx="27" fill="url(#hub-${uid})" stroke="#ffffff" stroke-width="1.5" />
      </g>
      <text x="${cx}" y="${cy + 5}" text-anchor="middle" fill="#ffffff" font-size="12.5" font-weight="800">${centerLabel}</text>
    </svg>
  `;
}

function renderComparisonMatrixSvg(cfg = {}, uid = 'mx1') {
  const headers = Array.isArray(cfg.headers) && cfg.headers.length >= 3
    ? cfg.headers.slice(0, 3)
    : ['Critère', 'Cas A / Loi 1', 'Cas B / Loi 2'];
  const rows = Array.isArray(cfg.rows) && cfg.rows.length
    ? cfg.rows.slice(0, 5).map(r => (
        Array.isArray(r)
          ? [r[0], r[1], r[2]]
          : [r.critere || r.label || 'Critère', r.cas_a || r.col1 || '—', r.cas_b || r.col2 || '—']
      ))
    : [
        ['Hypothèse', 'Système conservatif', 'Frottements présents'],
        ['Bilan', 'Delta Em = 0', 'Delta Em = W(f) < 0'],
        ['Usage examen', 'Vitesse max', 'Travail dissipé']
      ];

  const colW = [165, 224, 224];
  const colX = [14, 182, 408];
  const headerY = 14;
  const rowH = 44;

  const headerSvg = headers.map((h, i) => {
    const col = i === 0 ? 'var(--text-main)' : SAFE_PALETTE[i === 1 ? 0 : 2];
    const fill = i === 0 ? 'var(--bg-muted)' : (i === 1 ? 'var(--accent-soft)' : 'var(--green-soft)');
    return `
      <rect x="${colX[i]}" y="${headerY}" width="${colW[i] - 4}" height="36" rx="10" fill="${fill}" stroke="var(--border-strong)" stroke-width="1.2" />
      <text x="${colX[i] + (colW[i] - 4) / 2}" y="${headerY + 22}" text-anchor="middle" fill="${col}" font-size="12" font-weight="700">${escapeSvgText(String(h).slice(0, 26))}</text>
    `;
  }).join('');

  const rowsSvg = rows.map((vals, rIdx) => {
    const ry = headerY + 44 + rIdx * (rowH + 6);
    const bg = rIdx % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-muted)';
    return vals.map((cell, cIdx) => `
      <rect x="${colX[cIdx]}" y="${ry}" width="${colW[cIdx] - 4}" height="${rowH}" rx="9" fill="${bg}" stroke="var(--border)" stroke-width="1" />
      <text x="${colX[cIdx] + 12}" y="${ry + 26}" fill="${cIdx === 0 ? 'var(--text-main)' : 'var(--text-muted)'}" font-size="11.5" font-weight="${cIdx === 0 ? '700' : '500'}">${escapeSvgText(String(cell || '').slice(0, cIdx === 0 ? 22 : 30))}</text>
    `).join('');
  }).join('');

  const totalH = Math.max(205, headerY + 50 + rows.length * (rowH + 6) + 10);
  return `
    <svg viewBox="0 0 640 ${totalH}" width="100%" height="${totalH}" role="img" aria-label="Tableau comparatif visuel" style="display:block; max-width:100%;">
      <defs>${buildProSvgDefs(uid)}</defs>
      ${headerSvg}
      ${rowsSvg}
    </svg>
  `;
}

function renderTimelineCycleSvg(cfg = {}, uid = 'tc1') {
  const steps = Array.isArray(cfg.steps) && cfg.steps.length
    ? cfg.steps.slice(0, 5)
    : [
        { title: 'Observer', detail: 'Grandeurs & repère' },
        { title: 'Modéliser', detail: 'Bilan & équation' },
        { title: 'Résoudre', detail: 'Littéral puis SI' },
        { title: 'Contrôler', detail: 'Signe & cohérence' }
      ];
  const isCycle = cfg.cycle === true;
  const count = steps.length;
  const gap = 18;
  const boxW = Math.floor((592 - gap * (count - 1)) / count);
  const startX = Math.floor((640 - (boxW * count + gap * (count - 1))) / 2);

  const itemsSvg = steps.map((st, idx) => {
    const x = startX + idx * (boxW + gap);
    const col = SAFE_PALETTE[idx % SAFE_PALETTE.length];
    const arrow = idx < count - 1
      ? `<line x1="${x + boxW}" y1="115" x2="${x + boxW + gap - 2}" y2="115" stroke="var(--text-muted)" stroke-width="2" marker-end="url(#tc-${uid})" />`
      : '';
    return `
      <circle cx="${x + boxW / 2}" cy="48" r="14" fill="${col}" />
      <text x="${x + boxW / 2}" y="53" text-anchor="middle" fill="#ffffff" font-size="12" font-weight="800">${idx + 1}</text>
      <g filter="url(#shadow-${uid})">
        <rect x="${x}" y="72" width="${boxW}" height="86" rx="12" fill="url(#surface-${uid})" stroke="${col}" stroke-width="1.7" />
      </g>
      <text x="${x + boxW / 2}" y="106" text-anchor="middle" fill="${col}" font-size="11.5" font-weight="700">${escapeSvgText(String(st.title || '').slice(0, 18))}</text>
      <text x="${x + boxW / 2}" y="128" text-anchor="middle" fill="var(--text-muted)" font-size="10.5">${escapeSvgText(String(st.detail || '').slice(0, 22))}</text>
      ${arrow}
    `;
  }).join('');

  const lastX = startX + (count - 1) * (boxW + gap) + boxW / 2;
  const firstX = startX + boxW / 2;
  const returnArc = isCycle
    ? `<path d="M ${lastX} 162 Q 320 220 ${firstX} 162" fill="none" stroke="#059669" stroke-width="2.2" stroke-dasharray="5 3" marker-end="url(#tc-ret-${uid})" />
       ${pillBadge(320, 212, String(cfg.cycle_label || 'Boucle de rétroaction'), '#059669')}`
    : '';

  return `
    <svg viewBox="0 0 640 ${isCycle ? 238 : 196}" width="100%" height="${isCycle ? 224 : 186}" role="img" aria-label="Frise et cycle méthodologique" style="display:block; max-width:100%;">
      <defs>
        ${buildProSvgDefs(uid)}
        <marker id="tc-${uid}" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,1 L7,3.5 L0,6 Z" fill="var(--text-muted)" /></marker>
        <marker id="tc-ret-${uid}" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,1 L7,3.5 L0,6 Z" fill="#059669" /></marker>
      </defs>
      <rect x="12" y="10" width="616" height="${isCycle ? 218 : 176}" rx="14" fill="url(#dots-${uid})" stroke="var(--border)" stroke-width="1" />
      ${itemsSvg}
      ${returnArc}
    </svg>
  `;
}

function renderFormulaTriangleSvg(cfg = {}, uid = 'ft1') {
  const top = escapeSvgText(String(cfg.top || 'F').slice(0, 14));
  const left = escapeSvgText(String(cfg.left || 'm').slice(0, 14));
  const right = escapeSvgText(String(cfg.right || 'a').slice(0, 14));
  const topUnit = escapeSvgText(String(cfg.top_unit || 'N').slice(0, 12));
  const leftUnit = escapeSvgText(String(cfg.left_unit || 'kg').slice(0, 12));
  const rightUnit = escapeSvgText(String(cfg.right_unit || 'm/s²').slice(0, 12));
  const labelMain = escapeSvgText(String(cfg.relation || `${cfg.top || 'F'} = ${cfg.left || 'm'} · ${cfg.right || 'a'}`).slice(0, 32));

  return `
    <svg viewBox="0 0 640 248" width="100%" height="232" role="img" aria-label="Triangle mnémotechnique de formule" style="display:block; max-width:100%;">
      <defs>${buildProSvgDefs(uid)}</defs>
      <rect x="12" y="10" width="616" height="228" rx="14" fill="url(#dots-${uid})" stroke="var(--border)" stroke-width="1" />
      <g filter="url(#shadow-${uid})">
        <polygon points="180,26 48,212 312,212" fill="url(#surface-${uid})" stroke="#2563eb" stroke-width="2.4" stroke-linejoin="round" />
      </g>
      <line x1="112" y1="126" x2="248" y2="126" stroke="var(--text-main)" stroke-width="1.8" />
      <line x1="180" y1="126" x2="180" y2="212" stroke="var(--text-main)" stroke-width="1.8" />
      <text x="180" y="90" text-anchor="middle" fill="#2563eb" font-size="22" font-weight="800">${top}</text>
      <text x="180" y="110" text-anchor="middle" fill="var(--text-muted)" font-size="11">(${topUnit})</text>
      <text x="126" y="174" text-anchor="middle" fill="#059669" font-size="19" font-weight="700">${left}</text>
      <text x="126" y="194" text-anchor="middle" fill="var(--text-muted)" font-size="11">(${leftUnit})</text>
      <text x="234" y="174" text-anchor="middle" fill="#d97706" font-size="19" font-weight="700">${right}</text>
      <text x="234" y="194" text-anchor="middle" fill="var(--text-muted)" font-size="11">(${rightUnit})</text>
      <circle cx="180" cy="171" r="10" fill="var(--bg-card)" stroke="var(--border-strong)" />
      <text x="180" y="175" text-anchor="middle" fill="var(--text-main)" font-size="12" font-weight="700">×</text>

      <g filter="url(#shadow-${uid})">
        <rect x="348" y="28" width="268" height="44" rx="11" fill="var(--accent-soft)" stroke="#2563eb" stroke-width="1.5" />
        <rect x="348" y="88" width="268" height="42" rx="11" fill="url(#surface-${uid})" stroke="#059669" stroke-width="1.5" />
        <rect x="348" y="144" width="268" height="42" rx="11" fill="url(#surface-${uid})" stroke="#d97706" stroke-width="1.5" />
      </g>
      <text x="482" y="55" text-anchor="middle" fill="#2563eb" font-size="14" font-weight="700">${labelMain}</text>
      <text x="482" y="114" text-anchor="middle" fill="var(--text-main)" font-size="13" font-weight="600">${left} = ${top} / ${right}</text>
      <text x="482" y="170" text-anchor="middle" fill="var(--text-main)" font-size="13" font-weight="600">${right} = ${top} / ${left}</text>
      <text x="482" y="212" text-anchor="middle" fill="var(--text-muted)" font-size="11">Masque une grandeur pour lire l’expression</text>
    </svg>
  `;
}

function renderMotionTrajectorySvg(cfg = {}, uid = 'mt1') {
  const mode = String(cfg.trajectory || 'parabola').toLowerCase();
  const bodyLbl = escapeSvgText(String(cfg.body_label || 'M(t)').slice(0, 12));
  const v0Lbl = escapeSvgText(String(cfg.v0_label || 'v₀').slice(0, 12));
  const vLbl = escapeSvgText(String(cfg.v_label || 'v(t)').slice(0, 12));
  const aLbl = escapeSvgText(String(cfg.a_label || cfg.g_label || 'g').slice(0, 12));
  const xLbl = escapeSvgText(String(cfg.x_label || 'x (m)').slice(0, 16));
  const yLbl = escapeSvgText(String(cfg.y_label || 'y (m)').slice(0, 16));
  const xEq = escapeSvgText(String(cfg.x_eq || (mode === 'circular' ? 'x(t) = R·cos(ωt)' : 'x(t) = (v₀ cos α)·t')).slice(0, 34));
  const yEq = escapeSvgText(String(cfg.y_eq || (mode === 'circular' ? 'y(t) = R·sin(ωt)' : 'y(t) = -½gt² + (v₀ sin α)·t')).slice(0, 34));
  const angleDeg = Math.max(10, Math.min(75, Number(cfg.angle_deg) || 40));

  const ox = 76;
  const oy = 248;
  const maxW = 470;
  const maxH = 188;

  const v0Rad = (angleDeg * Math.PI) / 180;
  let circCenter = null;

  const pts = [];
  if (Array.isArray(cfg.points) && cfg.points.length >= 3) {
    const xs = cfg.points.map(p => Number(p.x) || 0);
    const ys = cfg.points.map(p => Number(p.y) || 0);
    const minX = Math.min(0, ...xs);
    const maxX = Math.max(...xs) === minX ? minX + 1 : Math.max(...xs);
    const minY = Math.min(0, ...ys);
    const maxY = Math.max(...ys) === minY ? minY + 1 : Math.max(...ys);
    cfg.points.forEach(p => pts.push({
      x: ox + ((Number(p.x) - minX) / (maxX - minX)) * (maxW - 30),
      y: oy - ((Number(p.y) - minY) / (maxY - minY)) * (maxH - 28)
    }));
  } else if (mode === 'circular') {
    const cx = ox + 210;
    const cy = oy - 96;
    const rad = 76;
    circCenter = { cx, cy };
    for (let i = 0; i <= 36; i += 1) {
      const theta = (i / 36) * Math.PI * 2;
      pts.push({ x: cx + rad * Math.cos(theta), y: cy - rad * Math.sin(theta) });
    }
  } else if (mode === 'rectilinear') {
    const slopeRad = (Math.min(35, Math.max(0, Number(cfg.slope_deg) || 18)) * Math.PI) / 180;
    for (let i = 0; i <= 24; i += 1) {
      const s = i / 24;
      const dx = 400 * s;
      pts.push({ x: ox + dx, y: oy - Math.tan(slopeRad) * dx * 0.55 });
    }
  } else {
    // Parabole dont la pente initiale u=0 correspond exactement à l'angle de lancement alpha
    const spanX = 410;
    const apexH = Math.min(168, Math.max(52, (spanX * Math.tan(v0Rad)) / 4));
    for (let i = 0; i <= 28; i += 1) {
      const u = i / 28;
      pts.push({
        x: ox + u * spanX,
        y: oy - apexH * (4 * u * (1 - u))
      });
    }
  }

  const pathD = smoothSplinePath(pts);
  const sampleIdx = mode === 'circular' ? 6 : Math.floor(pts.length * 0.34);
  const pSample = pts[Math.max(1, Math.min(pts.length - 2, sampleIdx))];
  const pNext = pts[Math.min(pts.length - 1, sampleIdx + 2)];
  const dxTan = pNext.x - pSample.x;
  const dyTan = pNext.y - pSample.y;
  const normTan = Math.hypot(dxTan, dyTan) || 1;
  const vx2 = pSample.x + (dxTan / normTan) * 66;
  const vy2 = pSample.y + (dyTan / normTan) * 66;

  // Vecteur accélération physiquement exact : centripète vers le centre en mode circulaire, vers le bas g en parabole, tangent en rectiligne
  let ax2 = pSample.x;
  let ay2 = Math.min(oy - 8, pSample.y + 52);
  if (mode === 'circular' && circCenter) {
    const adx = circCenter.cx - pSample.x;
    const ady = circCenter.cy - pSample.y;
    const anorm = Math.hypot(adx, ady) || 1;
    ax2 = pSample.x + (adx / anorm) * 48;
    ay2 = pSample.y + (ady / anorm) * 48;
  } else if (mode === 'rectilinear') {
    ax2 = pSample.x + (dxTan / normTan) * 42;
    ay2 = pSample.y + (dyTan / normTan) * 42;
  }

  const placedMotion = [{ rx: 406, ry: 14, w: 218, h: 68 }];
  const pApex = pts.reduce((best, p) => (p.y < best.y ? p : best), pts[0]);
  const v0EndX = ox + 78 * Math.cos(v0Rad);
  const v0EndY = oy - 78 * Math.sin(v0Rad);

  const launchOverlay = mode === 'parabola'
    ? `
      <line x1="${ox}" y1="${oy}" x2="${v0EndX.toFixed(1)}" y2="${v0EndY.toFixed(1)}" stroke="var(--svg-blue, #2563eb)" stroke-width="2.7" marker-end="url(#mt-v0-${uid})" />
      ${pillBadge(v0EndX + 10, v0EndY - 6, v0Lbl, 'var(--svg-blue, #2563eb)', 'start', null, placedMotion)}
      <path d="M ${ox + 34} ${oy} A 34 34 0 0 0 ${(ox + 34 * Math.cos(v0Rad)).toFixed(1)} ${(oy - 34 * Math.sin(v0Rad)).toFixed(1)}" fill="none" stroke="var(--svg-amber, #d97706)" stroke-width="1.9" />
      <text x="${ox + 44}" y="${oy - 10}" fill="var(--svg-amber, #d97706)" font-size="11.5" font-weight="700">α=${angleDeg}°</text>
      <line x1="${pApex.x.toFixed(1)}" y1="${pApex.y.toFixed(1)}" x2="${pApex.x.toFixed(1)}" y2="${oy}" stroke="var(--border-strong)" stroke-dasharray="4 3" />
      <line x1="${ox}" y1="${pApex.y.toFixed(1)}" x2="${pApex.x.toFixed(1)}" y2="${pApex.y.toFixed(1)}" stroke="var(--border-strong)" stroke-dasharray="4 3" />
      <text x="${ox - 8}" y="${pApex.y.toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="11">y max</text>
      <text x="${pts[pts.length - 1].x.toFixed(1)}" y="${oy + 16}" text-anchor="middle" fill="var(--text-muted)" font-size="11">x max</text>
    `
    : (circCenter ? `<circle cx="${circCenter.cx}" cy="${circCenter.cy}" r="3.5" fill="var(--text-muted)" />` : '');

  return `
    <svg viewBox="0 0 640 288" width="100%" height="266" role="img" aria-label="Trajectoire cinématique et équations paramétriques" style="display:block; max-width:100%;">
      <defs>
        ${buildProSvgDefs(uid)}
        <marker id="mt-v0-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Q2,4 0,1 Z" fill="var(--svg-blue, #2563eb)" /></marker>
        <marker id="mt-vt-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Q2,4 0,1 Z" fill="var(--svg-green, #059669)" /></marker>
        <marker id="mt-g-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Q2,4 0,1 Z" fill="var(--svg-red, #dc2626)" /></marker>
      </defs>
      <rect x="12" y="10" width="616" height="268" rx="14" fill="url(#dots-${uid})" stroke="var(--border)" stroke-width="1" />

      <line x1="48" y1="${oy}" x2="594" y2="${oy}" stroke="var(--text-main)" stroke-width="2" marker-end="url(#sleek-axis-${uid})" />
      <line x1="${ox}" y1="266" x2="${ox}" y2="28" stroke="var(--text-main)" stroke-width="2" marker-end="url(#sleek-axis-${uid})" />
      <text x="582" y="${oy + 18}" text-anchor="end" fill="var(--text-main)" font-size="12" font-weight="700">${xLbl}</text>
      <text x="${ox + 10}" y="30" text-anchor="start" fill="var(--text-main)" font-size="12" font-weight="700">${yLbl}</text>
      <text x="${ox - 14}" y="${oy + 15}" fill="var(--text-muted)" font-size="11.5">O</text>

      <path d="${pathD}" fill="none" stroke="var(--svg-blue, #2563eb)" stroke-width="2.6" stroke-dasharray="6 4" stroke-linecap="round" />
      ${launchOverlay}

      <line x1="${pSample.x.toFixed(1)}" y1="${pSample.y.toFixed(1)}" x2="${vx2.toFixed(1)}" y2="${vy2.toFixed(1)}" stroke="var(--svg-green, #059669)" stroke-width="2.6" marker-end="url(#mt-vt-${uid})" />
      ${pillBadge(vx2 + 8, vy2 - 8, vLbl, 'var(--svg-green, #059669)', 'start', null, placedMotion)}
      <line x1="${pSample.x.toFixed(1)}" y1="${pSample.y.toFixed(1)}" x2="${ax2.toFixed(1)}" y2="${ay2.toFixed(1)}" stroke="var(--svg-red, #dc2626)" stroke-width="2.3" marker-end="url(#mt-g-${uid})" />
      <text x="${(ax2 + 10).toFixed(1)}" y="${(ay2 - 4).toFixed(1)}" fill="var(--svg-red, #dc2626)" font-size="12" font-weight="700">${aLbl}</text>
      <circle cx="${pSample.x.toFixed(1)}" cy="${pSample.y.toFixed(1)}" r="11" fill="var(--bg-card)" stroke="var(--svg-teal, #0f766e)" stroke-width="2.6" />
      ${pillBadge(pSample.x, pSample.y - 18, bodyLbl, 'var(--svg-teal, #0f766e)', 'middle', null, placedMotion)}

      <g filter="url(#shadow-${uid})">
        <rect x="410" y="18" width="210" height="60" rx="11" fill="url(#surface-${uid})" stroke="var(--svg-blue, #2563eb)" stroke-width="1.35" />
      </g>
      <text x="424" y="37" fill="var(--svg-blue, #2563eb)" font-size="11.5" font-weight="800">Équations horaires</text>
      <text x="424" y="54" fill="var(--text-main)" font-size="11.5" font-weight="600">${xEq}</text>
      <text x="424" y="70" fill="var(--text-main)" font-size="11.5" font-weight="600">${yEq}</text>
    </svg>
  `;
}

function clampCoord(val, minVal, maxVal, def = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(minVal, Math.min(maxVal, n)) : def;
}

function renderSceneCanvasSvg(cfg = {}, uid = 'sc1') {
  const shapes = Array.isArray(cfg.shapes) ? cfg.shapes.slice(0, 28) : [];
  if (!shapes.length) {
    return renderConceptMapSvg({
      center: cfg.subject || 'Modèle visuel',
      nodes: [
        { label: 'Structure', detail: 'Éléments du système' },
        { label: 'Interactions', detail: 'Flux & lois' },
        { label: 'Équations', detail: 'Relations clés' }
      ]
    }, uid);
  }

  const placedBoxes = [];
  for (const s of shapes) {
    const kind = String(s?.kind || 'rect').toLowerCase();
    if (kind === 'circle') {
      const cx = clampCoord(s.cx ?? s.x, 24, 616, 320);
      const cy = clampCoord(s.cy ?? s.y, 24, 266, 145);
      const r = clampCoord(s.r, 8, 120, 32);
      placedBoxes.push({ rx: cx - r, ry: cy - r, w: r * 2, h: r * 2 });
    } else if (kind === 'ellipse') {
      const cx = clampCoord(s.cx ?? s.x, 30, 610, 320);
      const cy = clampCoord(s.cy ?? s.y, 30, 260, 145);
      const rx = clampCoord(s.rx, 14, 220, 70);
      const ry = clampCoord(s.ry, 12, 120, 40);
      placedBoxes.push({ rx: cx - rx, ry: cy - ry, w: rx * 2, h: ry * 2 });
    } else if (!['arrow', 'line', 'curve', 'text'].includes(kind)) {
      const x = clampCoord(s.x, 14, 580, 120);
      const y = clampCoord(s.y, 14, 240, 100);
      const w = clampCoord(s.w, 28, 360, 136);
      const h = clampCoord(s.h, 24, 180, 56);
      placedBoxes.push({ rx: x, ry: y, w, h });
    }
  }

  const labelLayers = [];
  const shapeLayers = shapes.map((s, idx) => {
    const kind = String(s?.kind || 'rect').toLowerCase();
    const color = sanitizeSafeColor(s?.color, idx);
    const fill = s?.fill === 'soft' ? `url(#accentGrad-${uid})` : (s?.fill === 'none' ? 'none' : `url(#surface-${uid})`);
    const label = escapeSvgText(String(s?.label || '').slice(0, 42));

    if (kind === 'circle') {
      const cx = clampCoord(s.cx ?? s.x, 24, 616, 320);
      const cy = clampCoord(s.cy ?? s.y, 24, 266, 145);
      const r = clampCoord(s.r, 8, 120, 32);
      return `<g filter="url(#shadow-${uid})"><circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${color}" stroke-width="2" /></g>`
        + (label ? `<text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="var(--text-main)" font-size="11.5" font-weight="700">${label}</text>` : '');
    }

    if (kind === 'ellipse') {
      const cx = clampCoord(s.cx ?? s.x, 30, 610, 320);
      const cy = clampCoord(s.cy ?? s.y, 30, 260, 145);
      const rx = clampCoord(s.rx, 14, 220, 70);
      const ry = clampCoord(s.ry, 12, 120, 40);
      return `<g filter="url(#shadow-${uid})"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${color}" stroke-width="2" /></g>`
        + (label ? `<text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="var(--text-main)" font-size="11.5" font-weight="700">${label}</text>` : '');
    }

    if (kind === 'arrow' || kind === 'line') {
      const x1 = clampCoord(s.x1, 16, 624, 120);
      const y1 = clampCoord(s.y1, 16, 274, 145);
      const x2 = clampCoord(s.x2, 16, 624, 320);
      const y2 = clampCoord(s.y2, 16, 274, 145);
      const dash = s?.dashed ? ' stroke-dasharray="5 3"' : '';
      const marker = kind === 'arrow' ? ` marker-end="url(#sc-arr-${uid}-${idx % SAFE_PALETTE.length})"` : '';
      if (label) {
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2 - 10;
        labelLayers.push(pillBadge(mx, my, label, color, 'middle', null, placedBoxes));
      }
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="2.3" stroke-linecap="round"${dash}${marker} />`;
    }

    if (kind === 'curve') {
      const x1 = clampCoord(s.x1, 16, 624, 90);
      const y1 = clampCoord(s.y1, 16, 274, 210);
      const cx = clampCoord(s.cx, 16, 624, 320);
      const cy = clampCoord(s.cy, 16, 274, 40);
      const x2 = clampCoord(s.x2, 16, 624, 540);
      const y2 = clampCoord(s.y2, 16, 274, 210);
      const marker = s?.arrow ? ` marker-end="url(#sc-arr-${uid}-${idx % SAFE_PALETTE.length})"` : '';
      if (label) {
        labelLayers.push(pillBadge(cx, Math.max(24, cy - 8), label, color, 'middle', null, placedBoxes));
      }
      return `<path d="M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round"${marker} />`;
    }

    if (kind === 'text') {
      const x = clampCoord(s.x, 22, 616, 320);
      const y = clampCoord(s.y, 20, 276, 145);
      const anchor = s.align === 'start' || s.align === 'end' ? s.align : 'middle';
      if (label) {
        labelLayers.push(pillBadge(x, y, label, s?.muted ? 'var(--border-strong)' : '#2563eb', anchor, s?.muted ? 'var(--text-muted)' : 'var(--text-main)', placedBoxes));
      }
      return '';
    }

    const x = clampCoord(s.x, 14, 580, 120);
    const y = clampCoord(s.y, 14, 240, 100);
    const w = clampCoord(s.w, 28, 360, 136);
    const h = clampCoord(s.h, 24, 180, 56);
    const sub = escapeSvgText(String(s?.detail || '').slice(0, 38));
    return `
      <g filter="url(#shadow-${uid})">
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${fill}" stroke="${color}" stroke-width="1.7" />
        <rect x="${x + 1}" y="${y}" width="${w - 2}" height="4" rx="2" fill="${color}" />
      </g>
    `
      + (label ? `<text x="${x + w / 2}" y="${y + (sub ? 24 : h / 2 + 4)}" text-anchor="middle" fill="var(--text-main)" font-size="12" font-weight="700">${label}</text>` : '')
      + (sub ? `<text x="${x + w / 2}" y="${y + 42}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5">${sub}</text>` : '');
  }).join('');

  const parts = shapeLayers + labelLayers.join('');

  const markers = SAFE_PALETTE.map((col, idx) =>
    `<marker id="sc-arr-${uid}-${idx}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Q2,4 0,1 Z" fill="${col}" /></marker>`
  ).join('');

  return `
    <svg viewBox="0 0 640 290" width="100%" height="270" role="img" aria-label="Schéma visuel multi-disciplines" style="display:block; max-width:100%;">
      <defs>${buildProSvgDefs(uid)}${markers}</defs>
      <rect x="12" y="10" width="616" height="270" rx="14" fill="url(#dots-${uid})" stroke="var(--border)" stroke-width="1" />
      ${parts}
    </svg>
  `;
}

/** Génère un schéma SVG scientifique propre et lisible à partir d'une spécification JSON structurée. */
export function renderScientificDiagramSvg(spec) {
  if (!spec || typeof spec !== 'object') return '';
  const type = String(spec.type || 'process_flow').toLowerCase();
  const uid = `d_${Math.random().toString(36).slice(2, 7)}`;
  const cfg = spec.config || {};

  let svg = '';
  if (type === 'vectors_forces') svg = renderVectorsForcesSvg(cfg, uid);
  else if (type === 'circuit') svg = renderCircuitSvg(cfg, uid);
  else if (type === 'graph_curve') svg = renderGraphCurveSvg(cfg, uid);
  else if (type === 'geometry') svg = renderGeometrySvg(cfg, uid);
  else if (type === 'concept_map') svg = renderConceptMapSvg(cfg, uid);
  else if (type === 'comparison_matrix') svg = renderComparisonMatrixSvg(cfg, uid);
  else if (type === 'timeline_cycle') svg = renderTimelineCycleSvg(cfg, uid);
  else if (type === 'formula_triangle') svg = renderFormulaTriangleSvg(cfg, uid);
  else if (type === 'motion_trajectory') svg = renderMotionTrajectorySvg(cfg, uid);
  else if (type === 'scene_canvas') svg = renderSceneCanvasSvg(cfg, uid);
  else svg = renderProcessFlowSvg(cfg, uid);

  const titre = spec.titre ? `<div class="diagram-title">${escapeSvgText(spec.titre)}</div>` : '';
  const legende = spec.legende ? `<div class="diagram-legend">${escapeSvgText(spec.legende)}</div>` : '';

  return `<figure class="board-diagram-card">
    <div class="board-diag-toolbar">
      ${titre || '<span class="diagram-title">Schéma scientifique</span>'}
      <div class="board-diag-zoom-ctrl" role="group" aria-label="Zoom isolé du graphique">
        <button type="button" class="btn-outline btn-xs" data-diag-zoom="-0.15" title="Dézoomer ce graphique">−</button>
        <button type="button" class="btn-outline btn-xs" data-diag-zoom="reset" title="Taille normale">100%</button>
        <button type="button" class="btn-outline btn-xs" data-diag-zoom="0.15" title="Agrandir ce graphique">+</button>
      </div>
    </div>
    <div class="board-diag-viewport"><div class="board-diag-stage">${svg}</div></div>
    ${legende}
  </figure>`;
}
