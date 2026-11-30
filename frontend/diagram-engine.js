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

  const arrowsSvg = vectors.map((v, i) => {
    const col = sanitizeSafeColor(v.color, i);
    const vRad = (Number(v.angle_deg ?? -90) * Math.PI) / 180;
    const len = Math.max(38, Math.min(115, Number(v.length) || 78));
    const x2 = cx + len * Math.cos(vRad);
    const y2 = cy - len * Math.sin(vRad);
    const lx = cx + (len + 18) * Math.cos(vRad);
    const ly = cy - (len + 18) * Math.sin(vRad) + 4;
    const anchor = Math.cos(vRad) > 0.25 ? 'start' : Math.cos(vRad) < -0.25 ? 'end' : 'middle';
    return `
      <line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${col}" stroke-width="2.6" marker-end="url(#arrow-${uid}-${i})" />
      <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" fill="${col}" font-size="13" font-weight="700" text-anchor="${anchor}">${escapeSvgText(v.label || `F${i + 1}`)}</text>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 640 280" width="100%" height="260" role="img" aria-label="Schéma bilan des forces" style="display:block; max-width:100%;">
      <defs>${defs}
        <marker id="axis-${uid}" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,1 L7,3.5 L0,6 Z" fill="#64748b" /></marker>
      </defs>
      <!-- Axes repère discrets -->
      <line x1="56" y1="240" x2="146" y2="240" stroke="#64748b" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#axis-${uid})" />
      <text x="152" y="244" fill="#64748b" font-size="11.5" font-weight="600">x</text>
      <line x1="56" y1="240" x2="56" y2="165" stroke="#64748b" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#axis-${uid})" />
      <text x="53" y="156" fill="#64748b" font-size="11.5" font-weight="600">y</text>

      <!-- Support / Plan uniquement si nécessaire -->
      ${hasSurface ? `
        <line x1="${gx1.toFixed(1)}" y1="${gy1.toFixed(1)}" x2="${gx2.toFixed(1)}" y2="${gy2.toFixed(1)}" stroke="#475569" stroke-width="3" stroke-linecap="round" />
        ${angleDeg !== 0 ? `
          <line x1="${gx1.toFixed(1)}" y1="${gy1.toFixed(1)}" x2="${(gx1 + 140).toFixed(1)}" y2="${gy1.toFixed(1)}" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="3 3" />
          <text x="${(gx1 + 64).toFixed(1)}" y="${(gy1 - 8).toFixed(1)}" fill="#475569" font-size="11.5" font-weight="600">alpha = ${Math.abs(angleDeg)}°</text>
        ` : ''}
        <g transform="rotate(${-angleDeg} ${cx} ${cy})">
          <rect x="${cx - 24}" y="${cy - 18}" width="48" height="36" rx="6" fill="rgba(37, 99, 235, 0.14)" stroke="#2563eb" stroke-width="2" />
        </g>
      ` : `
        <circle cx="${cx}" cy="${cy}" r="14" fill="rgba(37, 99, 235, 0.14)" stroke="#2563eb" stroke-width="2" />
      `}
      <circle cx="${cx}" cy="${cy}" r="4" fill="#0f172a" />
      <text x="${cx + 12}" y="${cy - 10}" fill="#334155" font-size="11" font-weight="600">${sysLabel}</text>

      ${arrowsSvg}
    </svg>
  `;
}

function renderCircuitComponent(typeStr, label, x, y, horizontal = true) {
  const t = String(typeStr || 'resistor').toLowerCase();
  const safeLbl = escapeSvgText(label || typeStr);
  if (t.includes('gen') || t.includes('source') || t.includes('pile')) {
    return `
      <circle cx="${x}" cy="${y}" r="18" fill="#ffffff" stroke="#2563eb" stroke-width="2.2" />
      <text x="${x}" y="${y + 4}" text-anchor="middle" fill="#2563eb" font-size="12" font-weight="700">G</text>
      <text x="${x}" y="${y - 25}" text-anchor="middle" fill="#1e293b" font-size="11.5" font-weight="600">${safeLbl}</text>
    `;
  }
  if (t.includes('cond') || t.includes('cap')) {
    return horizontal ? `
      <rect x="${x - 10}" y="${y - 14}" width="20" height="28" fill="#ffffff" />
      <line x1="${x - 5}" y1="${y - 14}" x2="${x - 5}" y2="${y + 14}" stroke="#0284c7" stroke-width="2.8" />
      <line x1="${x + 5}" y1="${y - 14}" x2="${x + 5}" y2="${y + 14}" stroke="#0284c7" stroke-width="2.8" />
      <text x="${x}" y="${y - 22}" text-anchor="middle" fill="#0284c7" font-size="11.5" font-weight="600">${safeLbl}</text>
    ` : `
      <rect x="${x - 14}" y="${y - 10}" width="28" height="20" fill="#ffffff" />
      <line x1="${x - 14}" y1="${y - 5}" x2="${x + 14}" y2="${y - 5}" stroke="#0284c7" stroke-width="2.8" />
      <line x1="${x - 14}" y1="${y + 5}" x2="${x + 14}" y2="${y + 5}" stroke="#0284c7" stroke-width="2.8" />
      <text x="${x + 22}" y="${y + 4}" text-anchor="start" fill="#0284c7" font-size="11.5" font-weight="600">${safeLbl}</text>
    `;
  }
  if (t.includes('bob') || t.includes('induc')) {
    return `
      <rect x="${x - 24}" y="${y - 10}" width="48" height="20" fill="#ffffff" />
      <path d="M${x - 24} ${y} q6 -12 12 0 q6 -12 12 0 q6 -12 12 0 q6 -12 12 0" fill="none" stroke="#059669" stroke-width="2.3" />
      <text x="${x}" y="${y - 18}" text-anchor="middle" fill="#059669" font-size="11.5" font-weight="600">${safeLbl}</text>
    `;
  }
  if (t.includes('inter') || t.includes('switch')) {
    return `
      <rect x="${x - 16}" y="${y - 10}" width="32" height="20" fill="#ffffff" />
      <circle cx="${x - 14}" cy="${y}" r="3" fill="#475569" />
      <circle cx="${x + 14}" cy="${y}" r="3" fill="#475569" />
      <line x1="${x - 12}" y1="${y}" x2="${x + 12}" y2="${y - 12}" stroke="#475569" stroke-width="2.2" />
      <text x="${x}" y="${y + 22}" text-anchor="middle" fill="#475569" font-size="11" font-weight="600">${safeLbl}</text>
    `;
  }
  return horizontal ? `
    <rect x="${x - 26}" y="${y - 11}" width="52" height="22" rx="3" fill="#ffffff" stroke="#d97706" stroke-width="2.2" />
    <text x="${x}" y="${y + 4}" text-anchor="middle" fill="#b45309" font-size="11" font-weight="700">${safeLbl}</text>
  ` : `
    <rect x="${x - 11}" y="${y - 24}" width="22" height="48" rx="3" fill="#ffffff" stroke="#d97706" stroke-width="2.2" />
    <text x="${x + 18}" y="${y + 4}" text-anchor="start" fill="#b45309" font-size="11" font-weight="700">${safeLbl}</text>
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
      <rect x="130" y="74" width="380" height="152" rx="4" fill="none" stroke="#334155" stroke-width="2.4" />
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
      <line x1="${gx.toFixed(1)}" y1="${y0}" x2="${gx.toFixed(1)}" y2="${y0 - h}" stroke="#cbd5e1" stroke-width="0.8" stroke-dasharray="3 3" />
      <line x1="${x0}" y1="${gy.toFixed(1)}" x2="${x0 + w}" y2="${gy.toFixed(1)}" stroke="#cbd5e1" stroke-width="0.8" stroke-dasharray="3 3" />
    `;
  }).join('');

  return `
    <svg viewBox="0 0 640 280" width="100%" height="260" role="img" aria-label="Courbe graphique" style="display:block; max-width:100%;">
      <defs>
        <marker id="ax-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Z" fill="#334155" /></marker>
      </defs>
      ${gridLines}
      <line x1="${x0}" y1="${y0}" x2="${x0 + w + 18}" y2="${y0}" stroke="#334155" stroke-width="2" marker-end="url(#ax-${uid})" />
      <line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 - h - 18}" stroke="#334155" stroke-width="2" marker-end="url(#ax-${uid})" />
      <text x="${x0 + w + 22}" y="${y0 + 5}" fill="#1e293b" font-size="12" font-weight="700">${xLabel}</text>
      <text x="${x0}" y="${y0 - h - 24}" text-anchor="middle" fill="#1e293b" font-size="12" font-weight="700">${yLabel}</text>
      <path d="${pathD}" fill="none" stroke="#2563eb" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
      ${annotation ? `<rect x="370" y="34" width="215" height="28" rx="6" fill="rgba(5, 150, 105, 0.12)" stroke="#059669" /><text x="477" y="52" text-anchor="middle" fill="#065f46" font-size="11.5" font-weight="600">${annotation}</text>` : ''}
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
      <text x="${px + dx}" y="${py + dy}" text-anchor="middle" fill="#0f172a" font-size="13" font-weight="700">${escapeSvgText(p.label || '')}</text>
    `;
  }).join('');

  const cSpec = cfg.circle && cfg.circle.r
    ? `<circle cx="${Number(cfg.circle.cx) || 320}" cy="${Number(cfg.circle.cy) || 145}" r="${Number(cfg.circle.r)}" fill="none" stroke="#059669" stroke-width="2" stroke-dasharray="5 4" />
       <text x="${(Number(cfg.circle.cx) || 320) + Number(cfg.circle.r) + 10}" y="${Number(cfg.circle.cy) || 145}" fill="#059669" font-size="11.5" font-weight="600">${escapeSvgText(cfg.circle.label || '')}</text>`
    : '';

  return `
    <svg viewBox="0 0 640 280" width="100%" height="260" role="img" aria-label="Figure géométrique" style="display:block; max-width:100%;">
      ${cSpec}
      <polygon points="${polyPoints}" fill="rgba(37, 99, 235, 0.08)" stroke="#2563eb" stroke-width="2.4" stroke-linejoin="round" />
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
      ? `<line x1="${x + boxW}" y1="130" x2="${x + boxW + gap - 2}" y2="130" stroke="#64748b" stroke-width="2.2" marker-end="url(#pf-${uid})" />`
      : '';
    return `
      <rect x="${x}" y="82" width="${boxW}" height="96" rx="10" fill="rgba(37, 99, 235, 0.06)" stroke="${col}" stroke-width="2" />
      <text x="${x + boxW / 2}" y="116" text-anchor="middle" fill="${col}" font-size="12.5" font-weight="700">${escapeSvgText(String(st.title || '').slice(0, 22))}</text>
      <text x="${x + boxW / 2}" y="142" text-anchor="middle" fill="#475569" font-size="11">${escapeSvgText(String(st.detail || '').slice(0, 26))}</text>
      ${arrow}
    `;
  }).join('');

  return `
    <svg viewBox="0 0 640 240" width="100%" height="215" role="img" aria-label="Enchaînement méthodologique" style="display:block; max-width:100%;">
      <defs>
        <marker id="pf-${uid}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,1 L8,4 L0,7 Z" fill="#64748b" /></marker>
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
      <rect x="${(nx - 78).toFixed(1)}" y="${(ny - 24).toFixed(1)}" width="156" height="48" rx="9" fill="#ffffff" stroke="${col}" stroke-width="1.8" />
      <text x="${nx.toFixed(1)}" y="${(ny - 3).toFixed(1)}" text-anchor="middle" fill="${col}" font-size="11.5" font-weight="700">${escapeSvgText(String(nd.label || '').slice(0, 22))}</text>
      <text x="${nx.toFixed(1)}" y="${(ny + 14).toFixed(1)}" text-anchor="middle" fill="#475569" font-size="10.5">${escapeSvgText(String(nd.detail || '').slice(0, 25))}</text>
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
  else svg = renderProcessFlowSvg(cfg, uid);

  const titre = spec.titre ? `<div class="diagram-title">${escapeSvgText(spec.titre)}</div>` : '';
  const legende = spec.legende ? `<div class="diagram-legend">${escapeSvgText(spec.legende)}</div>` : '';

  return `<figure class="board-diagram-card">${titre}${svg}${legende}</figure>`;
}
