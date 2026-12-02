// Système d'icônes vectorielles haute précision (esthétique Apple SF Symbols / Lucide)
// Zéro emoji de clavier : uniquement des tracés vectoriels nets (stroke 1.75px, cap/join arrondis)
// avec enrichissement optionnel via le CDN officiel Lucide lorsqu'en ligne.

const SVG_PATHS = {
  brandLayers: `
    <polygon points="12 2.5 20.5 7.5 12 12.5 3.5 7.5" />
    <path d="M4.5 12.2L12 16.7l7.5-4.5" />
    <path d="M5.5 16.8L12 20.8l6.5-4" />
  `,
  home: `
    <path d="M3 10.5L12 3l9 7.5" />
    <path d="M5.5 9.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5" />
    <path d="M9.5 21v-6a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v6" />
  `,
  bookOpen: `
    <path d="M2 4.5h6.5a3.5 3.5 0 0 1 3.5 3.5v12.5a2.8 2.8 0 0 0-2.8-2.5H2V4.5z" />
    <path d="M22 4.5h-6.5A3.5 3.5 0 0 0 12 8v12.5a2.8 2.8 0 0 1 2.8-2.5H22V4.5z" />
  `,
  library: `
    <rect x="3" y="4" width="4" height="16" rx="1" />
    <rect x="9.5" y="4" width="4" height="16" rx="1" />
    <path d="M16.2 4.4l3.8 14.8a1 1 0 0 1-.7 1.2l-1.9.5a1 1 0 0 1-1.2-.7L12.4 5.4" />
  `,
  clock: `
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3.2 2" />
  `,
  calendar: `
    <rect x="3" y="4.5" width="18" height="16.5" rx="2.5" />
    <path d="M16 2.8v3.4M8 2.8v3.4M3 9.5h18" />
  `,
  brain: `
    <path d="M9.5 3a3.5 3.5 0 0 0-3.3 4.6A3.8 3.8 0 0 0 4 11.2c0 1.5.9 2.8 2.1 3.4A3.5 3.5 0 0 0 9.5 20h1.5V3H9.5z" />
    <path d="M14.5 3a3.5 3.5 0 0 1 3.3 4.6 3.8 3.8 0 0 1 2.2 3.6c0 1.5-.9 2.8-2.1 3.4A3.5 3.5 0 0 1 14.5 20H13V3h1.5z" />
  `,
  sliders: `
    <path d="M4 6h9M17 6h3M15 4v4" />
    <path d="M4 12h3M11 12h9M9 10v4" />
    <path d="M4 18h11M19 18h1M17 16v4" />
  `,
  sidebarLeft: `
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <path d="M9 4v16" />
    <path d="M5.5 8h1.5M5.5 11.5h1.5M5.5 15h1.5" />
  `,
  plus: `
    <path d="M12 5v14M5 12h14" />
  `,
  minus: `
    <path d="M5 12h14" />
  `,
  uploadCloud: `
    <path d="M16 16l-4-4-4 4M12 12v9" />
    <path d="M20.4 18.4A4.5 4.5 0 0 0 18 10h-1.3A7 7 0 1 0 4 16.3" />
  `,
  fileText: `
    <path d="M14 2.5H6.5A2.5 2.5 0 0 0 4 5v14a2.5 2.5 0 0 0 2.5 2.5h11A2.5 2.5 0 0 0 20 19V8.5L14 2.5z" />
    <path d="M14 2.5V8.5h6M8 13h8M8 17h5.5M8 9h2.5" />
  `,
  sparkles: `
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
    <path d="M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16z" />
  `,
  layers: `
    <rect x="5" y="3.5" width="14" height="17" rx="2.5" />
    <path d="M8.5 8.5h7M8.5 12.5h7M8.5 16.5h4" />
  `,
  layoutGrid: `
    <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
    <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
    <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
    <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
  `,
  checkCircle: `
    <circle cx="12" cy="12" r="9" />
    <path d="M8.5 12.3l2.4 2.4 4.8-5" />
  `,
  alertTriangle: `
    <path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    <path d="M12 9v4.5M12 17h.01" />
  `,
  phone: `
    <path d="M21 16.4v2.8a1.9 1.9 0 0 1-2.1 1.9 18.8 18.8 0 0 1-8.2-2.9 18.5 18.5 0 0 1-5.7-5.7A18.8 18.8 0 0 1 2.1 4.2 1.9 1.9 0 0 1 4 2.1h2.8a1.9 1.9 0 0 1 1.9 1.6c.1.9.4 1.8.7 2.6a1.9 1.9 0 0 1-.4 2l-1.2 1.2a15.2 15.2 0 0 0 5.7 5.7l1.2-1.2a1.9 1.9 0 0 1 2-.4c.8.3 1.7.6 2.6.7A1.9 1.9 0 0 1 21 16.4z" />
  `,
  waveform: `
    <path d="M3 12h2M7.5 7.5v9M12 4v16M16.5 8.5v7M21 12h-2" />
  `,
  mic: `
    <rect x="9" y="2.5" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3.5M8.5 21.5h7" />
  `,
  pause: `
    <rect x="6.5" y="5" width="3.8" height="14" rx="1" />
    <rect x="13.7" y="5" width="3.8" height="14" rx="1" />
  `,
  play: `
    <polygon points="7 4.5 19 12 7 19.5 7 4.5" />
  `,
  rotateCcw: `
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3.5V8h4.5" />
  `,
  x: `
    <path d="M18 6L6 18M6 6l12 12" />
  `,
  arrowUp: `
    <path d="M12 19V5M6 11l6-6 6 6" />
  `,
  arrowUpRight: `
    <path d="M7 17L17 7M8 7h9v9" />
  `,
  arrowDownRight: `
    <path d="M7 7l10 10M17 8v9H8" />
  `,
  chevronLeft: `
    <path d="M15 18l-6-6 6-6" />
  `,
  chevronRight: `
    <path d="M9 18l6-6-6-6" />
  `,
  zoomIn: `
    <circle cx="11" cy="11" r="7.5" />
    <path d="M20 20l-3.8-3.8M11 8v6M8 11h6" />
  `,
  zoomOut: `
    <circle cx="11" cy="11" r="7.5" />
    <path d="M20 20l-3.8-3.8M8 11h6" />
  `,
  search: `
    <circle cx="11" cy="11" r="7.5" />
    <path d="M20.5 20.5l-4-4" />
  `,
  volume2: `
    <polygon points="11 5 6 9 2.5 9 2.5 15 6 15 11 19 11 5" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7M18.8 5.5a9 9 0 0 1 0 13" />
  `,
  volumeX: `
    <polygon points="11 5 6 9 2.5 9 2.5 15 6 15 11 19 11 5" />
    <path d="M22 9l-6 6M16 9l6 6" />
  `,
  sunMoon: `
    <circle cx="12" cy="12" r="4.2" />
    <path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
  `,
  printer: `
    <path d="M6 9V3.5h12V9" />
    <path d="M6 18H4a2 2 0 0 1-2-2v-4.5A2.5 2.5 0 0 1 4.5 9h15A2.5 2.5 0 0 1 22 11.5V16a2 2 0 0 1-2 2h-2" />
    <rect x="6" y="14" width="12" height="7" rx="1" />
  `,
  camera: `
    <path d="M14.5 4h-5L7.5 6.5H4A2 2 0 0 0 2 8.5v9A2 2 0 0 0 4 19.5h16a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2h-3.5L14.5 4z" />
    <circle cx="12" cy="12.5" r="3.5" />
  `,
  key: `
    <circle cx="7.5" cy="15.5" r="4.5" />
    <path d="M10.8 12.2L21 2M17 6l3 3M14 9l2.5 2.5" />
  `,
  activity: `
    <polyline points="22 12 18 12 15 20 9 4 6 12 2 12" />
  `,
  creditCard: `
    <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
    <path d="M2.5 10h19M6.5 15h3.5" />
  `,
  shieldCheck: `
    <path d="M12 2.5l7.5 3.2v5.6c0 5-3.2 8.8-7.5 10.2-4.3-1.4-7.5-5.2-7.5-10.2V5.7L12 2.5z" />
    <path d="M8.8 12.2l2.2 2.2 4.4-4.5" />
  `,
  crosshair: `
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="2.5" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
  `,
  graduationCap: `
    <path d="M22 10L12 5 2 10l10 5 10-5z" />
    <path d="M6 12.2v4.6c0 1.6 2.7 3.2 6 3.2s6-1.6 6-3.2v-4.6M22 10v6" />
  `,
  soccerBall: `
    <circle cx="12" cy="12" r="9.2" />
    <polygon points="12 7.5 16.2 10.5 14.6 15.4 9.4 15.4 7.8 10.5 12 7.5" />
    <path d="M12 2.8v4.7M20.7 9.2l-4.5 1.3M17.4 19.4l-2.8-4M6.6 19.4l2.8-4M3.3 9.2l4.5 1.3" />
  `,
  lightbulb: `
    <path d="M9 18h6M10 21h4" />
    <path d="M15.1 14c.5-.9 1.2-1.6 1.9-2.5A6.5 6.5 0 1 0 7 11.5c.7.9 1.4 1.6 1.9 2.5" />
  `,
  globe: `
    <circle cx="12" cy="12" r="9.2" />
    <path d="M2.8 12h18.4" />
    <path d="M12 2.8a14.2 14.2 0 0 1 0 18.4 14.2 14.2 0 0 1 0-18.4z" />
  `,
  orbit: `
    <circle cx="12" cy="12" r="3.2" />
    <ellipse cx="12" cy="12" rx="9.5" ry="4.2" transform="rotate(-28 12 12)" />
    <circle cx="18.8" cy="7.5" r="1.3" />
  `,
  microscope: `
    <path d="M6 18h8M3 21h18M14 21a7 7 0 0 0 0-14h-1" />
    <path d="M9 14h2M9 12a2 2 0 0 1-2-2V6h6v4a2 2 0 0 1-2 2Z" />
    <path d="M12 6V3a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v3" />
  `,
  flame: `
    <path d="M12 2.5c.6 3.2 3.8 5 4.8 8.3a5.8 5.8 0 0 1-11.2 1.8c-.4-2.1.6-4.3 2.2-5.7.2 1.6 1.1 2.5 2.1 2.8-.4-2.4.4-5.1 2.1-7.2z" />
  `,
  gitBranch: `
    <circle cx="6" cy="6" r="2.5" />
    <circle cx="18" cy="8" r="2.5" />
    <circle cx="6" cy="18" r="2.5" />
    <path d="M6 8.5v7M18 10.5c0 4-3.5 5-12 5" />
  `,
  listChecks: `
    <path d="M10 6h10M10 12h10M10 18h10" />
    <path d="M3.5 6l1.5 1.5 3-3M3.5 12l1.5 1.5 3-3M3.5 18l1.5 1.5 3-3" />
  `,
  zap: `
    <polygon points="13 2.5 4 14 11.5 14 10.5 21.5 20 10 12.5 10 13 2.5" />
  `,
  functionSquare: `
    <rect x="3" y="3" width="18" height="18" rx="3" />
    <path d="M9 17c1.8 0 2.4-1.2 2.8-5s1-5 2.8-5M8.5 11.5h5.5" />
  `,
  award: `
    <circle cx="12" cy="8.5" r="5.5" />
    <path d="M9 13.5L7.5 21l4.5-2.5L16.5 21 15 13.5" />
  `
};

export function icon(name, size = 16, extraClass = '') {
  const paths = SVG_PATHS[name] || SVG_PATHS.sparkles;
  const cls = extraClass ? `svg-ico ${extraClass}` : 'svg-ico';
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export function badgeIcon(name, tone = 'blue', size = 15) {
  return `<span class="apple-ico-badge tone-${tone}">${icon(name, size)}</span>`;
}

// Nettoie tout éventuel ancien sticker/emoji Unicode enregistré dans l'historique local
export function stripKeyboardEmojis(text) {
  return String(text ?? '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}
