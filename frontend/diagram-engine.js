// Moteur de Schémas Scientifiques SVG Vectoriels & Normalisation LaTeX (ES Module pur sans dépendance externe)

const SAFE_PALETTE = ['#2563eb', '#dc2626', '#059669', '#d97706', '#0284c7', '#0f766e'];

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
  // Répare les caractères de contrôle accidentels quand un JSON a avalé un antislash (\times -> TAB+imes, \frac -> FF+rac, \right -> CR+ight, \beta -> BS+eta)
  txt = txt
    .replace(/\t(imes|ext|extbf|au|heta|an|frac|o|riangle)\b/g, '\\t$1')
    .replace(/\f(rac)\b/g, '\\f$1')
    .replace(/\r(ight|ho|angle|ightarrow)\b/g, '\\r$1')
    .replace(/\x08(eta|ar|egin|inom)\b/g, '\\b$1');
  // Répare uniquement les doubles antislashs devant des commandes LaTeX (ne touche pas aux sauts de ligne LaTeX \\ suivis d'espace)
  txt = txt.replace(
    /\\\\(frac|dfrac|tfrac|vec|overrightarrow|widehat|bar|dot|ddot|sqrt|sum|prod|int|oint|lim|Delta|delta|Sigma|Omega|omega|alpha|beta|gamma|theta|lambda|mu|nu|pi|rho|sigma|tau|phi|varphi|psi|times|cdot|div|pm|mp|approx|equiv|sim|propto|le|leq|ge|geq|neq|rightarrow|longrightarrow|Rightarrow|iff|implies|infty|partial|nabla|mathrm|text|textbf|mathbf|mathcal|left|right|sin|cos|tan|ln|log|exp|degree|circ)\b/g,
    '\\$1'
  );
  // Répare les commandes sans antislash parfois émises dans du texte brut (ex: \frac sans slash ou frac{a}{b})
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

function renderVectorsForcesSvg(cfg = {}, uid = 'v1') {
  const angleDeg = Math.max(-45, Math.min(45, Number(cfg.angle_deg) || 0));
  const hasSurface = cfg.show_surface === true || angleDeg !== 0;
  const rad = (angleDeg * Math.PI) / 180;
  const cx = 320;
  const cy = 152;
  const sysLabel = escapeSvgText(cfg.system_label || 'S');

  // Ligne de plan horizontal ou incliné affichée uniquement si un support réel existe
  const pLen = 190;
  const gx1 = cx - pLen * Math.cos(rad);
  const gy1 = (cy + 26) + pLen * Math.sin(rad);
  const gx2 = cx + pLen * Math.cos(rad);
  const gy2 = (cy + 26) - pLen * Math.sin(rad);

  const vectors = Array.isArray(cfg.vectors) && cfg.vectors.length
    ? cfg.vectors.slice(0, 6)
    : [
        { label: 'P', angle_deg: -90, color: '#dc2626', length: 76 },
        { label: 'R_N', angle_deg: 90 + angleDeg, color: '#2563eb', length: 72 },
        { label: 'F', angle_deg: angleDeg, color: '#059669', length: 84 }
      ];

  const defs = vectors.map((v, i) => {
    const col = sanitizeSafeColor(v.color, i);
    return `<marker id="arrow-${uid}-${i}" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto"><path d="M0,1 L8,4.5 L0,8 Z" fill="${col}" /></marker>`;
  }).join('');

  const bgGrid = [1, 2, 3, 4].map(k => {
    const gx = 90 + k * 110;
    const gy = 36 + k * 50;
    return `
      <line x1="${gx}" y1="24" x2="${gx}" y2="250" stroke="var(--border-strong)" stroke-width="0.7" stroke-dasharray="3 4" opacity="0.35" />
      <line x1="56" y1="${gy}" x2="584" y2="${gy}" stroke="var(--border-strong)" stroke-width="0.7" stroke-dasharray="3 4" opacity="0.35" />
    `;
  }).join('');

  const arrowsSvg = vectors.map((v, i) => {
    const col = sanitizeSafeColor(v.color, i);
    const vRad = (Number(v.angle_deg ?? -90) * Math.PI) / 180;
    const len = Math.max(38, Math.min(115, Number(v.length) || 78));
    const x2 = cx + len * Math.cos(vRad);
    const y2 = cy - len * Math.sin(vRad);
    const lx = cx + (len + 20) * Math.cos(vRad);
    const ly = cy - (len + 20) * Math.sin(vRad) + 4;
    const anchor = Math.cos(vRad) > 0.25 ? 'start' : Math.cos(vRad) < -0.25 ? 'end' : 'middle';
    const rawLbl = String(v.label || `F${i + 1}`).trim();
    const lblDisplay = v.is_vector !== false && !rawLbl.startsWith('→') ? `${rawLbl}` : rawLbl;
    const valTag = v.value || v.detail ? ` (${String(v.value || v.detail).slice(0, 18)})` : '';
    return `
      <line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${col}" stroke-width="2.7" marker-end="url(#arrow-${uid}-${i})" />
      ${v.is_vector !== false ? `<line x1="${(anchor === 'end' ? lx - 10 : anchor === 'middle' ? lx - 6 : lx)}" y1="${(ly - 13).toFixed(1)}" x2="${(anchor === 'end' ? lx : anchor === 'middle' ? lx + 6 : lx + 12)}" y2="${(ly - 13).toFixed(1)}" stroke="${col}" stroke-width="1.3" />` : ''}
      <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" fill="${col}" font-size="12.5" font-weight="700" text-anchor="${anchor}">${escapeSvgText(lblDisplay + valTag)}</text>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 640 280" width="100%" height="260" role="img" aria-label="Schéma bilan des forces" style="display:block; max-width:100%;">
      <defs>${defs}
        <marker id="axis-${uid}" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,1 L7,3.5 L0,6 Z" fill="var(--text-muted)" /></marker>
      </defs>
      ${bgGrid}
      <!-- Axes repère discrets -->
      <line x1="56" y1="240" x2="146" y2="240" stroke="var(--text-muted)" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#axis-${uid})" />
      <text x="152" y="244" fill="var(--text-muted)" font-size="11.5" font-weight="600">x</text>
      <line x1="56" y1="240" x2="56" y2="165" stroke="var(--text-muted)" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#axis-${uid})" />
      <text x="53" y="156" fill="var(--text-muted)" font-size="11.5" font-weight="600">y</text>

      <!-- Support / Plan uniquement si nécessaire -->
      ${hasSurface ? `
        <line x1="${gx1.toFixed(1)}" y1="${gy1.toFixed(1)}" x2="${gx2.toFixed(1)}" y2="${gy2.toFixed(1)}" stroke="var(--text-muted)" stroke-width="3" stroke-linecap="round" />
        ${angleDeg !== 0 ? `
          <line x1="${gx1.toFixed(1)}" y1="${gy1.toFixed(1)}" x2="${(gx1 + 140).toFixed(1)}" y2="${gy1.toFixed(1)}" stroke="var(--border-strong)" stroke-width="1.4" stroke-dasharray="3 3" />
          <text x="${(gx1 + 64).toFixed(1)}" y="${(gy1 - 8).toFixed(1)}" fill="var(--text-muted)" font-size="11.5" font-weight="600">alpha = ${Math.abs(angleDeg)}°</text>
        ` : ''}
        <g transform="rotate(${-angleDeg} ${cx} ${cy})">
          <rect x="${cx - 24}" y="${cy - 18}" width="48" height="36" rx="6" fill="var(--accent-soft)" stroke="#2563eb" stroke-width="2" />
        </g>
      ` : `
        <circle cx="${cx}" cy="${cy}" r="14" fill="var(--accent-soft)" stroke="#2563eb" stroke-width="2" />
      `}
      <circle cx="${cx}" cy="${cy}" r="4" fill="var(--text-main)" />
      <text x="${cx + 12}" y="${cy - 10}" fill="var(--text-main)" font-size="11.5" font-weight="600">${sysLabel}</text>

      ${arrowsSvg}
    </svg>
  `;
}

function renderCircuitComponent(typeStr, label, x, y, horizontal = true) {
  const t = String(typeStr || 'resistor').toLowerCase();
  const safeLbl = escapeSvgText(label || typeStr);
  if (t.includes('gen') || t.includes('source') || t.includes('pile')) {
    return `
      <circle cx="${x}" cy="${y}" r="18" fill="var(--bg-card)" stroke="#2563eb" stroke-width="2.2" />
      <text x="${x}" y="${y + 4}" text-anchor="middle" fill="#2563eb" font-size="12" font-weight="700">G</text>
      <text x="${x}" y="${y - 25}" text-anchor="middle" fill="var(--text-main)" font-size="11.5" font-weight="600">${safeLbl}</text>
    `;
  }
  if (t.includes('cond') || t.includes('cap')) {
    return horizontal ? `
      <rect x="${x - 10}" y="${y - 14}" width="20" height="28" fill="var(--bg-panel)" />
      <line x1="${x - 5}" y1="${y - 14}" x2="${x - 5}" y2="${y + 14}" stroke="#0284c7" stroke-width="2.8" />
      <line x1="${x + 5}" y1="${y - 14}" x2="${x + 5}" y2="${y + 14}" stroke="#0284c7" stroke-width="2.8" />
      <text x="${x}" y="${y - 22}" text-anchor="middle" fill="#0284c7" font-size="11.5" font-weight="600">${safeLbl}</text>
    ` : `
      <rect x="${x - 14}" y="${y - 10}" width="28" height="20" fill="var(--bg-panel)" />
      <line x1="${x - 14}" y1="${y - 5}" x2="${x + 14}" y2="${y - 5}" stroke="#0284c7" stroke-width="2.8" />
      <line x1="${x - 14}" y1="${y + 5}" x2="${x + 14}" y2="${y + 5}" stroke="#0284c7" stroke-width="2.8" />
      <text x="${x + 22}" y="${y + 4}" text-anchor="start" fill="#0284c7" font-size="11.5" font-weight="600">${safeLbl}</text>
    `;
  }
  if (t.includes('bob') || t.includes('induc')) {
    return `
      <rect x="${x - 24}" y="${y - 10}" width="48" height="20" fill="var(--bg-panel)" />
      <path d="M${x - 24} ${y} q6 -12 12 0 q6 -12 12 0 q6 -12 12 0 q6 -12 12 0" fill="none" stroke="#059669" stroke-width="2.3" />
      <text x="${x}" y="${y - 18}" text-anchor="middle" fill="#059669" font-size="11.5" font-weight="600">${safeLbl}</text>
    `;
  }
  if (t.includes('inter') || t.includes('switch')) {
    return `
      <rect x="${x - 16}" y="${y - 10}" width="32" height="20" fill="var(--bg-panel)" />
      <circle cx="${x - 14}" cy="${y}" r="3" fill="var(--text-muted)" />
      <circle cx="${x + 14}" cy="${y}" r="3" fill="var(--text-muted)" />
      <line x1="${x - 12}" y1="${y}" x2="${x + 12}" y2="${y - 12}" stroke="var(--text-main)" stroke-width="2.2" />
      <text x="${x}" y="${y + 22}" text-anchor="middle" fill="var(--text-muted)" font-size="11" font-weight="600">${safeLbl}</text>
    `;
  }
  return horizontal ? `
    <rect x="${x - 26}" y="${y - 11}" width="52" height="22" rx="3" fill="var(--bg-card)" stroke="#d97706" stroke-width="2.2" />
    <text x="${x}" y="${y + 4}" text-anchor="middle" fill="#d97706" font-size="11" font-weight="700">${safeLbl}</text>
  ` : `
    <rect x="${x - 11}" y="${y - 24}" width="22" height="48" rx="3" fill="var(--bg-card)" stroke="#d97706" stroke-width="2.2" />
    <text x="${x + 18}" y="${y + 4}" text-anchor="start" fill="#d97706" font-size="11" font-weight="700">${safeLbl}</text>
  `;
}

function renderCircuitSvg(cfg = {}, uid = 'c1') {
  const comps = Array.isArray(cfg.components) && cfg.components.length
    ? cfg.components.slice(0, 4)
    : ['generator:E', 'resistor:R', 'capacitor:C', 'switch:K'];
  const currentLbl = escapeSvgText(cfg.current_label || 'I');
  const slots = [
    { x: 130, y: 150, h: false },
    { x: 320, y: 74, h: true },
    { x: 510, y: 150, h: false },
    { x: 320, y: 226, h: true }
  ];

  const itemsSvg = comps.map((raw, idx) => {
    const [rawType, rawLbl] = String(raw).split(':');
    const slot = slots[idx];
    return renderCircuitComponent(rawType, rawLbl || rawType, slot.x, slot.y, slot.h);
  }).join('');

  return `
    <svg viewBox="0 0 640 280" width="100%" height="260" role="img" aria-label="Schéma électrique" style="display:block; max-width:100%;">
      <defs>
        <marker id="curr-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Z" fill="#dc2626" /></marker>
      </defs>
      <rect x="130" y="74" width="380" height="152" rx="4" fill="none" stroke="var(--text-main)" stroke-width="2.4" />
      <line x1="175" y1="74" x2="235" y2="74" stroke="#dc2626" stroke-width="2.6" marker-end="url(#curr-${uid})" />
      <text x="202" y="61" fill="#dc2626" font-size="12.5" font-weight="700">${currentLbl}</text>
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
      return 0.85 * (1 - Math.exp(-3.4 * tNorm)) + 0.06;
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
  const y0 = 232;
  const w = 470;
  const h = 180;
  const xLabel = escapeSvgText(cfg.x_label || 'x');
  const yLabel = escapeSvgText(cfg.y_label || 'y');
  const annotation = escapeSvgText(cfg.annotation || '');

  let pathD = '';
  if (Array.isArray(cfg.points) && cfg.points.length >= 2) {
    const xs = cfg.points.map(p => Number(p.x) || 0);
    const ys = cfg.points.map(p => Number(p.y) || 0);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs) === minX ? minX + 1 : Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys) === minY ? minY + 1 : Math.max(...ys);
    pathD = cfg.points
      .map((p, idx) => {
        const px = x0 + ((Number(p.x) - minX) / (maxX - minX)) * (w - 20);
        const py = y0 - ((Number(p.y) - minY) / (maxY - minY)) * (h - 20);
        return `${idx === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
      })
      .join(' ');
  } else {
    const pts = [];
    for (let i = 0; i <= 40; i += 1) {
      const t = i / 40;
      const val = evaluateCurveFn(cfg.fn, t);
      const px = x0 + 10 + t * (w - 30);
      const py = y0 - val * (h - 16);
      pts.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
    }
    pathD = pts.join(' ');
  }

  const gridLines = [1, 2, 3, 4].map(k => {
    const gx = x0 + (k * w) / 5;
    const gy = y0 - (k * h) / 4;
    return `
      <line x1="${gx.toFixed(1)}" y1="${y0}" x2="${gx.toFixed(1)}" y2="${y0 - h}" stroke="var(--border-strong)" stroke-width="0.8" stroke-dasharray="3 3" opacity="0.45" />
      <line x1="${x0}" y1="${gy.toFixed(1)}" x2="${x0 + w}" y2="${gy.toFixed(1)}" stroke="var(--border-strong)" stroke-width="0.8" stroke-dasharray="3 3" opacity="0.45" />
    `;
  }).join('');

  let highlightSvg = '';
  let annX = 370;
  if (cfg.highlight_point && (cfg.highlight_point.x_norm !== undefined || cfg.highlight_point.y_norm !== undefined)) {
    const xn = Math.max(0.05, Math.min(0.95, Number(cfg.highlight_point.x_norm) || 0.5));
    const yn = Math.max(0.05, Math.min(0.95, Number(cfg.highlight_point.y_norm) || 0.5));
    const hx = x0 + 10 + xn * (w - 30);
    const hy = y0 - yn * (h - 16);
    const hLbl = escapeSvgText(String(cfg.highlight_point.label || 'Point critique').slice(0, 26));
    const lblAnchor = hx > 430 ? 'end' : 'start';
    const lblX = hx > 430 ? hx - 8 : hx + 8;
    if (hx > 300 && hy < 95) annX = 104;
    highlightSvg = `
      <line x1="${hx.toFixed(1)}" y1="${y0}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="#dc2626" stroke-width="1.3" stroke-dasharray="4 3" />
      <line x1="${x0}" y1="${hy.toFixed(1)}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="#dc2626" stroke-width="1.3" stroke-dasharray="4 3" />
      <circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="5" fill="#dc2626" stroke="var(--bg-card)" stroke-width="1.5" />
      <text x="${lblX.toFixed(1)}" y="${Math.max(24, hy - 10).toFixed(1)}" text-anchor="${lblAnchor}" fill="#dc2626" font-size="11.5" font-weight="700">${hLbl}</text>
    `;
  }

  return `
    <svg viewBox="0 0 640 280" width="100%" height="260" role="img" aria-label="Courbe graphique" style="display:block; max-width:100%;">
      <defs>
        <marker id="ax-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Z" fill="var(--text-main)" /></marker>
      </defs>
      ${gridLines}
      <line x1="${x0}" y1="${y0}" x2="${x0 + w + 18}" y2="${y0}" stroke="var(--text-main)" stroke-width="2" marker-end="url(#ax-${uid})" />
      <line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 - h - 18}" stroke="var(--text-main)" stroke-width="2" marker-end="url(#ax-${uid})" />
      <text x="${x0 + w + 22}" y="${y0 + 5}" fill="var(--text-main)" font-size="12" font-weight="700">${xLabel}</text>
      <text x="${x0}" y="${y0 - h - 24}" text-anchor="middle" fill="var(--text-main)" font-size="12" font-weight="700">${yLabel}</text>
      <path d="${pathD}" fill="none" stroke="#2563eb" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
      ${highlightSvg}
      ${annotation ? `<rect x="${annX}" y="18" width="215" height="26" rx="6" fill="var(--green-soft)" stroke="#059669" /><text x="${annX + 107}" y="35" text-anchor="middle" fill="#059669" font-size="11.5" font-weight="600">${annotation}</text>` : ''}
    </svg>
  `;
}

function renderGeometrySvg(cfg = {}) {
  const pts = Array.isArray(cfg.points) && cfg.points.length >= 2
    ? cfg.points.slice(0, 8)
    : [
        { x: 170, y: 220, label: 'A' },
        { x: 470, y: 220, label: 'B' },
        { x: 290, y: 70, label: 'C' }
      ];
  const polyPoints = pts.map(p => `${Number(p.x) || 100},${Number(p.y) || 100}`).join(' ');
  const cxAvg = pts.reduce((s, p) => s + Number(p.x || 0), 0) / pts.length;
  const cyAvg = pts.reduce((s, p) => s + Number(p.y || 0), 0) / pts.length;

  const verticesSvg = pts.map(p => {
    const px = Number(p.x) || 100;
    const py = Number(p.y) || 100;
    const dx = px >= cxAvg ? 14 : -14;
    const dy = py >= cyAvg ? 16 : -10;
    return `
      <circle cx="${px}" cy="${py}" r="4.5" fill="#dc2626" />
      <text x="${px + dx}" y="${py + dy}" text-anchor="middle" fill="var(--text-main)" font-size="13" font-weight="700">${escapeSvgText(p.label || '')}</text>
    `;
  }).join('');

  const cSpec = cfg.circle && cfg.circle.r
    ? `<circle cx="${Number(cfg.circle.cx) || 320}" cy="${Number(cfg.circle.cy) || 145}" r="${Number(cfg.circle.r)}" fill="none" stroke="#059669" stroke-width="2" stroke-dasharray="5 4" />
       <text x="${(Number(cfg.circle.cx) || 320) + Number(cfg.circle.r) + 10}" y="${Number(cfg.circle.cy) || 145}" fill="#059669" font-size="11.5" font-weight="600">${escapeSvgText(cfg.circle.label || '')}</text>`
    : '';

  return `
    <svg viewBox="0 0 640 280" width="100%" height="260" role="img" aria-label="Figure géométrique" style="display:block; max-width:100%;">
      ${cSpec}
      <polygon points="${polyPoints}" fill="var(--accent-soft)" stroke="#2563eb" stroke-width="2.4" stroke-linejoin="round" />
      ${verticesSvg}
    </svg>
  `;
}

function renderProcessFlowSvg(cfg = {}, uid = 'p1') {
  const steps = Array.isArray(cfg.steps) && cfg.steps.length
    ? cfg.steps.slice(0, 4)
    : [
        { title: '1. Données & SI', detail: 'Hypothèses vérifiées' },
        { title: '2. Loi directrice', detail: 'Expression littérale' },
        { title: '3. Application', detail: 'Calcul & Conclusion' }
      ];
  const count = steps.length;
  const gap = 26;
  const boxW = Math.floor((580 - gap * (count - 1)) / count);
  const startX = Math.floor((640 - (boxW * count + gap * (count - 1))) / 2);

  const itemsSvg = steps.map((st, idx) => {
    const x = startX + idx * (boxW + gap);
    const col = SAFE_PALETTE[idx % SAFE_PALETTE.length];
    const arrow = idx < count - 1
      ? `<line x1="${x + boxW}" y1="130" x2="${x + boxW + gap - 2}" y2="130" stroke="var(--text-muted)" stroke-width="2.2" marker-end="url(#pf-${uid})" />`
      : '';
    return `
      <rect x="${x}" y="82" width="${boxW}" height="96" rx="10" fill="var(--bg-card)" stroke="${col}" stroke-width="2" />
      <text x="${x + boxW / 2}" y="116" text-anchor="middle" fill="${col}" font-size="12.5" font-weight="700">${escapeSvgText(String(st.title || '').slice(0, 22))}</text>
      <text x="${x + boxW / 2}" y="142" text-anchor="middle" fill="var(--text-muted)" font-size="11">${escapeSvgText(String(st.detail || '').slice(0, 26))}</text>
      ${arrow}
    `;
  }).join('');

  return `
    <svg viewBox="0 0 640 240" width="100%" height="215" role="img" aria-label="Enchaînement méthodologique" style="display:block; max-width:100%;">
      <defs>
        <marker id="pf-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Z" fill="var(--text-muted)" /></marker>
      </defs>
      ${itemsSvg}
    </svg>
  `;
}

function renderConceptMapSvg(cfg = {}) {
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
  const cy = 140;
  const rx = 215;
  const ry = 95;

  const nodesSvg = nodes.map((nd, idx) => {
    const theta = (idx / nodes.length) * 2 * Math.PI - Math.PI / 2;
    const nx = cx + rx * Math.cos(theta);
    const ny = cy + ry * Math.sin(theta);
    const col = SAFE_PALETTE[idx % SAFE_PALETTE.length];
    return `
      <line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="${col}" stroke-width="1.8" stroke-dasharray="4 3" />
      <rect x="${(nx - 78).toFixed(1)}" y="${(ny - 24).toFixed(1)}" width="156" height="48" rx="9" fill="var(--bg-card)" stroke="${col}" stroke-width="1.8" />
      <text x="${nx.toFixed(1)}" y="${(ny - 3).toFixed(1)}" text-anchor="middle" fill="${col}" font-size="11.5" font-weight="700">${escapeSvgText(String(nd.label || '').slice(0, 22))}</text>
      <text x="${nx.toFixed(1)}" y="${(ny + 14).toFixed(1)}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5">${escapeSvgText(String(nd.detail || '').slice(0, 25))}</text>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 640 280" width="100%" height="260" role="img" aria-label="Carte conceptuelle" style="display:block; max-width:100%;">
      ${nodesSvg}
      <rect x="${cx - 90}" y="${cy - 26}" width="180" height="52" rx="26" fill="#2563eb" />
      <text x="${cx}" y="${cy + 5}" text-anchor="middle" fill="#ffffff" font-size="12.5" font-weight="700">${centerLabel}</text>
    </svg>
  `;
}

function renderComparisonMatrixSvg(cfg = {}) {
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

  const colW = [165, 225, 225];
  const colX = [12, 177, 402];
  const headerY = 14;
  const rowH = 44;

  const headerSvg = headers.map((h, i) => {
    const col = i === 0 ? 'var(--text-main)' : SAFE_PALETTE[i === 1 ? 0 : 2];
    const fill = i === 0 ? 'var(--bg-muted)' : (i === 1 ? 'var(--accent-soft)' : 'var(--green-soft)');
    return `
      <rect x="${colX[i]}" y="${headerY}" width="${colW[i] - 4}" height="34" rx="7" fill="${fill}" stroke="var(--border-strong)" stroke-width="1.2" />
      <text x="${colX[i] + (colW[i] - 4) / 2}" y="${headerY + 21}" text-anchor="middle" fill="${col}" font-size="12" font-weight="700">${escapeSvgText(String(h).slice(0, 26))}</text>
    `;
  }).join('');

  const rowsSvg = rows.map((vals, rIdx) => {
    const ry = headerY + 42 + rIdx * (rowH + 6);
    const bg = rIdx % 2 === 0 ? 'var(--bg-card)' : 'var(--bg-muted)';
    return vals.map((cell, cIdx) => `
      <rect x="${colX[cIdx]}" y="${ry}" width="${colW[cIdx] - 4}" height="${rowH}" rx="6" fill="${bg}" stroke="var(--border)" stroke-width="1" />
      <text x="${colX[cIdx] + 10}" y="${ry + 26}" fill="${cIdx === 0 ? 'var(--text-main)' : 'var(--text-muted)'}" font-size="11.5" font-weight="${cIdx === 0 ? '700' : '500'}">${escapeSvgText(String(cell || '').slice(0, cIdx === 0 ? 22 : 30))}</text>
    `).join('');
  }).join('');

  const totalH = Math.max(200, headerY + 48 + rows.length * (rowH + 6) + 8);
  return `
    <svg viewBox="0 0 640 ${totalH}" width="100%" height="${totalH}" role="img" aria-label="Tableau comparatif visuel" style="display:block; max-width:100%;">
      ${headerSvg}
      ${rowsSvg}
    </svg>
  `;
}

function renderTimelineCycleSvg(cfg = {}, uid = 'tc1') {
  const steps = Array.isArray(cfg.steps) && cfg.steps.length
    ? cfg.steps.slice(0, 5)
    : [
        { title: '1. Observer', detail: 'Grandeurs & repère' },
        { title: '2. Modéliser', detail: 'Bilan & équation' },
        { title: '3. Résoudre', detail: 'Littéral puis SI' },
        { title: '4. Contrôler', detail: 'Signe & ordre grandeur' }
      ];
  const isCycle = cfg.cycle === true;
  const count = steps.length;
  const gap = 18;
  const boxW = Math.floor((600 - gap * (count - 1)) / count);
  const startX = Math.floor((640 - (boxW * count + gap * (count - 1))) / 2);

  const itemsSvg = steps.map((st, idx) => {
    const x = startX + idx * (boxW + gap);
    const col = SAFE_PALETTE[idx % SAFE_PALETTE.length];
    const arrow = idx < count - 1
      ? `<line x1="${x + boxW}" y1="115" x2="${x + boxW + gap - 2}" y2="115" stroke="var(--text-muted)" stroke-width="2" marker-end="url(#tc-${uid})" />`
      : '';
    return `
      <circle cx="${x + boxW / 2}" cy="52" r="14" fill="${col}" />
      <text x="${x + boxW / 2}" y="57" text-anchor="middle" fill="#ffffff" font-size="12" font-weight="700">${idx + 1}</text>
      <rect x="${x}" y="76" width="${boxW}" height="82" rx="10" fill="var(--bg-card)" stroke="${col}" stroke-width="1.8" />
      <text x="${x + boxW / 2}" y="106" text-anchor="middle" fill="${col}" font-size="11.5" font-weight="700">${escapeSvgText(String(st.title || '').slice(0, 18))}</text>
      <text x="${x + boxW / 2}" y="128" text-anchor="middle" fill="var(--text-muted)" font-size="10.5">${escapeSvgText(String(st.detail || '').slice(0, 22))}</text>
      ${arrow}
    `;
  }).join('');

  const lastX = startX + (count - 1) * (boxW + gap) + boxW / 2;
  const firstX = startX + boxW / 2;
  const returnArc = isCycle
    ? `<path d="M ${lastX} 162 Q 320 218 ${firstX} 162" fill="none" stroke="#059669" stroke-width="2" stroke-dasharray="5 3" marker-end="url(#tc-ret-${uid})" />
       <text x="320" y="210" text-anchor="middle" fill="#059669" font-size="11" font-weight="600">${escapeSvgText(String(cfg.cycle_label || 'Boucle de rétroaction'))}</text>`
    : '';

  return `
    <svg viewBox="0 0 640 ${isCycle ? 235 : 195}" width="100%" height="${isCycle ? 220 : 185}" role="img" aria-label="Frise et cycle méthodologique" style="display:block; max-width:100%;">
      <defs>
        <marker id="tc-${uid}" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,1 L7,3.5 L0,6 Z" fill="var(--text-muted)" /></marker>
        <marker id="tc-ret-${uid}" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,1 L7,3.5 L0,6 Z" fill="#059669" /></marker>
      </defs>
      ${itemsSvg}
      ${returnArc}
    </svg>
  `;
}

function renderFormulaTriangleSvg(cfg = {}) {
  const top = escapeSvgText(String(cfg.top || 'F').slice(0, 14));
  const left = escapeSvgText(String(cfg.left || 'm').slice(0, 14));
  const right = escapeSvgText(String(cfg.right || 'a').slice(0, 14));
  const topUnit = escapeSvgText(String(cfg.top_unit || 'N').slice(0, 12));
  const leftUnit = escapeSvgText(String(cfg.left_unit || 'kg').slice(0, 12));
  const rightUnit = escapeSvgText(String(cfg.right_unit || 'm/s²').slice(0, 12));
  const labelMain = escapeSvgText(String(cfg.relation || `${cfg.top || 'F'} = ${cfg.left || 'm'} · ${cfg.right || 'a'}`).slice(0, 32));

  return `
    <svg viewBox="0 0 640 245" width="100%" height="230" role="img" aria-label="Triangle mnémotechnique de formule" style="display:block; max-width:100%;">
      <polygon points="180,26 46,214 314,214" fill="var(--bg-card)" stroke="#2563eb" stroke-width="2.6" stroke-linejoin="round" />
      <line x1="108" y1="126" x2="252" y2="126" stroke="var(--text-main)" stroke-width="2" />
      <line x1="180" y1="126" x2="180" y2="214" stroke="var(--text-main)" stroke-width="2" />
      <text x="180" y="92" text-anchor="middle" fill="#2563eb" font-size="22" font-weight="800">${top}</text>
      <text x="180" y="112" text-anchor="middle" fill="var(--text-muted)" font-size="11">(${topUnit})</text>
      <text x="126" y="176" text-anchor="middle" fill="#059669" font-size="19" font-weight="700">${left}</text>
      <text x="126" y="196" text-anchor="middle" fill="var(--text-muted)" font-size="11">(${leftUnit})</text>
      <text x="234" y="176" text-anchor="middle" fill="#d97706" font-size="19" font-weight="700">${right}</text>
      <text x="234" y="196" text-anchor="middle" fill="var(--text-muted)" font-size="11">(${rightUnit})</text>
      <circle cx="180" cy="172" r="9" fill="var(--bg-muted)" stroke="var(--border-strong)" />
      <text x="180" y="176" text-anchor="middle" fill="var(--text-main)" font-size="12" font-weight="700">×</text>

      <rect x="350" y="28" width="268" height="44" rx="8" fill="var(--accent-soft)" stroke="#2563eb" stroke-width="1.5" />
      <text x="484" y="55" text-anchor="middle" fill="#2563eb" font-size="14" font-weight="700">${labelMain}</text>

      <rect x="350" y="88" width="268" height="42" rx="8" fill="var(--bg-card)" stroke="#059669" stroke-width="1.5" />
      <text x="484" y="114" text-anchor="middle" fill="var(--text-main)" font-size="13" font-weight="600">${left} = ${top} / ${right}</text>

      <rect x="350" y="144" width="268" height="42" rx="8" fill="var(--bg-card)" stroke="#d97706" stroke-width="1.5" />
      <text x="484" y="170" text-anchor="middle" fill="var(--text-main)" font-size="13" font-weight="600">${right} = ${top} / ${left}</text>

      <text x="484" y="212" text-anchor="middle" fill="var(--text-muted)" font-size="11.5">Cache la grandeur cherchée pour lire l’opération</text>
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

  let pts = [];
  if (Array.isArray(cfg.points) && cfg.points.length >= 3) {
    const xs = cfg.points.map(p => Number(p.x) || 0);
    const ys = cfg.points.map(p => Number(p.y) || 0);
    const minX = Math.min(0, ...xs);
    const maxX = Math.max(...xs) === minX ? minX + 1 : Math.max(...xs);
    const minY = Math.min(0, ...ys);
    const maxY = Math.max(...ys) === minY ? minY + 1 : Math.max(...ys);
    pts = cfg.points.map(p => ({
      x: ox + ((Number(p.x) - minX) / (maxX - minX)) * (maxW - 30),
      y: oy - ((Number(p.y) - minY) / (maxY - minY)) * (maxH - 28)
    }));
  } else if (mode === 'circular') {
    const cx = ox + 210;
    const cy = oy - 96;
    const rad = 76;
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
    for (let i = 0; i <= 32; i += 1) {
      const u = i / 32;
      const px = ox + u * 410;
      const py = oy - 165 * (4 * u * (1 - u));
      pts.push({ x: px, y: py });
    }
  }

  const pathD = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const sampleIdx = mode === 'circular' ? 6 : Math.floor(pts.length * 0.34);
  const pSample = pts[Math.max(1, Math.min(pts.length - 2, sampleIdx))];
  const pNext = pts[Math.min(pts.length - 1, sampleIdx + 2)];
  const dxTan = pNext.x - pSample.x;
  const dyTan = pNext.y - pSample.y;
  const normTan = Math.hypot(dxTan, dyTan) || 1;
  const vx2 = pSample.x + (dxTan / normTan) * 66;
  const vy2 = pSample.y + (dyTan / normTan) * 66;

  const pApex = pts.reduce((best, p) => (p.y < best.y ? p : best), pts[0]);
  const v0Rad = (angleDeg * Math.PI) / 180;
  const v0EndX = ox + 78 * Math.cos(v0Rad);
  const v0EndY = oy - 78 * Math.sin(v0Rad);

  const launchOverlay = mode === 'parabola'
    ? `
      <line x1="${ox}" y1="${oy}" x2="${v0EndX.toFixed(1)}" y2="${v0EndY.toFixed(1)}" stroke="#2563eb" stroke-width="2.6" marker-end="url(#mt-v0-${uid})" />
      <text x="${(v0EndX + 8).toFixed(1)}" y="${(v0EndY - 2).toFixed(1)}" fill="#2563eb" font-size="12.5" font-weight="700">${v0Lbl}</text>
      <path d="M ${ox + 34} ${oy} A 34 34 0 0 0 ${(ox + 34 * Math.cos(v0Rad)).toFixed(1)} ${(oy - 34 * Math.sin(v0Rad)).toFixed(1)}" fill="none" stroke="#d97706" stroke-width="1.8" />
      <text x="${ox + 44}" y="${oy - 10}" fill="#d97706" font-size="11.5" font-weight="700">α=${angleDeg}°</text>
      <line x1="${pApex.x.toFixed(1)}" y1="${pApex.y.toFixed(1)}" x2="${pApex.x.toFixed(1)}" y2="${oy}" stroke="var(--border-strong)" stroke-dasharray="3 3" />
      <line x1="${ox}" y1="${pApex.y.toFixed(1)}" x2="${pApex.x.toFixed(1)}" y2="${pApex.y.toFixed(1)}" stroke="var(--border-strong)" stroke-dasharray="3 3" />
      <text x="${ox - 6}" y="${pApex.y.toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="10.5">y max</text>
      <text x="${pts[pts.length - 1].x.toFixed(1)}" y="${oy + 15}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5">x max</text>
    `
    : '';

  return `
    <svg viewBox="0 0 640 285" width="100%" height="265" role="img" aria-label="Trajectoire cinématique et équations paramétriques" style="display:block; max-width:100%;">
      <defs>
        <marker id="mt-ax-${uid}" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,1 L7,3.5 L0,6 Z" fill="var(--text-main)" /></marker>
        <marker id="mt-v0-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Z" fill="#2563eb" /></marker>
        <marker id="mt-vt-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Z" fill="#059669" /></marker>
        <marker id="mt-g-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Z" fill="#dc2626" /></marker>
      </defs>

      <!-- Repère orthonormé -->
      <line x1="48" y1="${oy}" x2="592" y2="${oy}" stroke="var(--text-main)" stroke-width="2" marker-end="url(#mt-ax-${uid})" />
      <line x1="${ox}" y1="264" x2="${ox}" y2="30" stroke="var(--text-main)" stroke-width="2" marker-end="url(#mt-ax-${uid})" />
      <text x="582" y="${oy + 18}" text-anchor="end" fill="var(--text-main)" font-size="12" font-weight="600">${xLbl}</text>
      <text x="${ox - 10}" y="28" text-anchor="end" fill="var(--text-main)" font-size="12" font-weight="600">${yLbl}</text>
      <text x="${ox - 12}" y="${oy + 14}" fill="var(--text-muted)" font-size="11.5">O</text>

      <!-- Courbe de trajectoire -->
      <path d="${pathD}" fill="none" stroke="#2563eb" stroke-width="2.4" stroke-dasharray="6 4" />
      ${launchOverlay}

      <!-- Solide mobile M(t) + vecteurs v(t) et g -->
      <line x1="${pSample.x.toFixed(1)}" y1="${pSample.y.toFixed(1)}" x2="${vx2.toFixed(1)}" y2="${vy2.toFixed(1)}" stroke="#059669" stroke-width="2.5" marker-end="url(#mt-vt-${uid})" />
      <text x="${(vx2 + 6).toFixed(1)}" y="${(vy2 - 6).toFixed(1)}" fill="#059669" font-size="12" font-weight="700">${vLbl}</text>
      <line x1="${pSample.x.toFixed(1)}" y1="${pSample.y.toFixed(1)}" x2="${pSample.x.toFixed(1)}" y2="${Math.min(oy - 8, pSample.y + 52).toFixed(1)}" stroke="#dc2626" stroke-width="2.3" marker-end="url(#mt-g-${uid})" />
      <text x="${(pSample.x + 8).toFixed(1)}" y="${Math.min(oy - 10, pSample.y + 44).toFixed(1)}" fill="#dc2626" font-size="12" font-weight="700">${aLbl}</text>
      <circle cx="${pSample.x.toFixed(1)}" cy="${pSample.y.toFixed(1)}" r="10.5" fill="var(--bg-card)" stroke="#0f766e" stroke-width="2.5" />
      <text x="${pSample.x.toFixed(1)}" y="${(pSample.y - 15).toFixed(1)}" text-anchor="middle" fill="var(--text-main)" font-size="12" font-weight="700">${bodyLbl}</text>

      <!-- Encart équations paramétriques -->
      <rect x="412" y="18" width="212" height="58" rx="8" fill="var(--accent-soft)" stroke="#2563eb" stroke-width="1.3" />
      <text x="424" y="37" fill="#2563eb" font-size="11" font-weight="700">Équations horaires</text>
      <text x="424" y="53" fill="var(--text-main)" font-size="11.5" font-weight="600">${xEq}</text>
      <text x="424" y="69" fill="var(--text-main)" font-size="11.5" font-weight="600">${yEq}</text>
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
    });
  }

  const parts = shapes.map((s, idx) => {
    const kind = String(s?.kind || 'rect').toLowerCase();
    const color = sanitizeSafeColor(s?.color, idx);
    const fill = s?.fill === 'soft' ? 'var(--accent-soft)' : (s?.fill === 'none' ? 'none' : 'var(--bg-card)');
    const label = escapeSvgText(String(s?.label || '').slice(0, 42));

    if (kind === 'circle') {
      const cx = clampCoord(s.cx ?? s.x, 24, 616, 320);
      const cy = clampCoord(s.cy ?? s.y, 24, 266, 145);
      const r = clampCoord(s.r, 8, 120, 32);
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${color}" stroke-width="2" />`
        + (label ? `<text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="var(--text-main)" font-size="11.5" font-weight="600">${label}</text>` : '');
    }

    if (kind === 'ellipse') {
      const cx = clampCoord(s.cx ?? s.x, 30, 610, 320);
      const cy = clampCoord(s.cy ?? s.y, 30, 260, 145);
      const rx = clampCoord(s.rx, 14, 220, 70);
      const ry = clampCoord(s.ry, 12, 120, 40);
      return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${color}" stroke-width="2" />`
        + (label ? `<text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="var(--text-main)" font-size="11.5" font-weight="600">${label}</text>` : '');
    }

    if (kind === 'arrow' || kind === 'line') {
      const x1 = clampCoord(s.x1, 16, 624, 120);
      const y1 = clampCoord(s.y1, 16, 274, 145);
      const x2 = clampCoord(s.x2, 16, 624, 320);
      const y2 = clampCoord(s.y2, 16, 274, 145);
      const dash = s?.dashed ? ' stroke-dasharray="5 3"' : '';
      const marker = kind === 'arrow' ? ` marker-end="url(#sc-arr-${uid}-${idx % SAFE_PALETTE.length})"` : '';
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 8;
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="2.2"${dash}${marker} />`
        + (label ? `<text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" text-anchor="middle" fill="${color}" font-size="11" font-weight="700">${label}</text>` : '');
    }

    if (kind === 'curve') {
      const x1 = clampCoord(s.x1, 16, 624, 90);
      const y1 = clampCoord(s.y1, 16, 274, 210);
      const cx = clampCoord(s.cx, 16, 624, 320);
      const cy = clampCoord(s.cy, 16, 274, 40);
      const x2 = clampCoord(s.x2, 16, 624, 540);
      const y2 = clampCoord(s.y2, 16, 274, 210);
      const marker = s?.arrow ? ` marker-end="url(#sc-arr-${uid}-${idx % SAFE_PALETTE.length})"` : '';
      return `<path d="M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="2.3"${marker} />`
        + (label ? `<text x="${cx}" y="${Math.max(18, cy - 6)}" text-anchor="middle" fill="${color}" font-size="11" font-weight="700">${label}</text>` : '');
    }

    if (kind === 'text') {
      const x = clampCoord(s.x, 16, 620, 320);
      const y = clampCoord(s.y, 18, 278, 145);
      const anchor = s.align === 'start' || s.align === 'end' ? s.align : 'middle';
      return `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${s?.muted ? 'var(--text-muted)' : 'var(--text-main)'}" font-size="${s?.bold ? '13' : '11.5'}" font-weight="${s?.bold ? '700' : '500'}">${label}</text>`;
    }

    // Default: rect
    const x = clampCoord(s.x, 12, 580, 120);
    const y = clampCoord(s.y, 12, 240, 100);
    const w = clampCoord(s.w, 28, 360, 130);
    const h = clampCoord(s.h, 24, 180, 56);
    const sub = escapeSvgText(String(s?.detail || '').slice(0, 38));
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${fill}" stroke="${color}" stroke-width="2" />`
      + (label ? `<text x="${x + w / 2}" y="${y + (sub ? 22 : h / 2 + 4)}" text-anchor="middle" fill="var(--text-main)" font-size="12" font-weight="700">${label}</text>` : '')
      + (sub ? `<text x="${x + w / 2}" y="${y + 40}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5">${sub}</text>` : '');
  }).join('');

  const markers = SAFE_PALETTE.map((col, idx) =>
    `<marker id="sc-arr-${uid}-${idx}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Z" fill="${col}" /></marker>`
  ).join('');

  return `
    <svg viewBox="0 0 640 290" width="100%" height="270" role="img" aria-label="Schéma visuel multi-disciplines" style="display:block; max-width:100%;">
      <defs>${markers}</defs>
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

  return `<figure class="board-diagram-card">${titre}${svg}${legende}</figure>`;
}
