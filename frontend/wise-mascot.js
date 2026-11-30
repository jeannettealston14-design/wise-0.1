// Compagnon Chouette WISE à 8 états vivants et articulés (ES Module SVG vectoriel pur, zéro dépendance)

export const MASCOT_STATES = {
  idle: { label: 'Repos', desc: 'Prêt à t’accompagner' },
  reading: { label: 'Lecture PDF', desc: 'Parcourt le passage du document' },
  thinking: { label: 'Réflexion', desc: 'Analyse et structure les concepts' },
  speaking: { label: 'Explication', desc: 'Explique la notion et ses équations' },
  guiding: { label: 'Guidage', desc: 'Oriente vers la bonne étape ou page' },
  listening: { label: 'Écoute', desc: 'À ton écoute en direct' },
  bravo: { label: 'Bravo', desc: 'Objectif atteint ou réponse juste' },
  hint: { label: 'Indice', desc: 'Débloque la piste clé' }
};

let autoResetTimer = null;
let currentMascotState = 'idle';

export function getWiseMascotState() {
  return currentMascotState;
}

/** Génère le SVG multi-articulé du compagnon WISE selon l'un des 8 états visuels. */
export function renderWiseOwlSvg(stateName = 'idle', size = 34) {
  const st = MASCOT_STATES[stateName] ? stateName : 'idle';
  const sz = Math.max(20, Number(size) || 34);
  const uid = `wo_${st}_${sz}`;

  // Décalage organique du regard (pupilles + reflet) selon l'activité cognitive
  let pxOff = 0.6;
  let pyOff = 0.4;
  if (st === 'reading') {
    pxOff = -2.3;
    pyOff = 2.1;
  } else if (st === 'thinking') {
    pxOff = 1.9;
    pyOff = -2.2;
  } else if (st === 'guiding') {
    pxOff = 2.1;
    pyOff = -1.2;
  } else if (st === 'hint') {
    pxOff = 1.4;
    pyOff = 1.5;
  }

  const eyesSvg = st === 'bravo'
    ? `
      <g class="owl-eyes-group owl-eyes-happy">
        <path d="M18.2 31.8 Q24 23.5 29.8 31.8" fill="none" stroke="#ffffff" stroke-width="3.3" stroke-linecap="round"/>
        <path d="M34.2 31.8 Q40 23.5 45.8 31.8" fill="none" stroke="#ffffff" stroke-width="3.3" stroke-linecap="round"/>
      </g>
    `
    : `
      <g class="owl-eyes-group">
        <!-- Cavités oculaires nacrées avec léger halo -->
        <circle cx="24" cy="30.2" r="8.3" fill="url(#${uid}_sclera)" stroke="#1e40af" stroke-width="1.2"/>
        <circle cx="40" cy="30.2" r="8.3" fill="url(#${uid}_sclera)" stroke="#1e40af" stroke-width="1.2"/>
        <!-- Iris et pupilles orientables -->
        <g class="owl-pupils">
          <circle cx="${(24 + pxOff).toFixed(1)}" cy="${(30.2 + pyOff).toFixed(1)}" r="4.6" fill="#0f172a"/>
          <circle cx="${(40 + pxOff).toFixed(1)}" cy="${(30.2 + pyOff).toFixed(1)}" r="4.6" fill="#0f172a"/>
          <circle cx="${(24 + pxOff + 1.5).toFixed(1)}" cy="${(30.2 + pyOff - 1.6).toFixed(1)}" r="1.65" fill="#ffffff"/>
          <circle cx="${(40 + pxOff + 1.5).toFixed(1)}" cy="${(30.2 + pyOff - 1.6).toFixed(1)}" r="1.65" fill="#ffffff"/>
          <circle cx="${(24 + pxOff - 1.3).toFixed(1)}" cy="${(30.2 + pyOff + 1.5).toFixed(1)}" r="0.7" fill="#93c5fd" opacity="0.85"/>
          <circle cx="${(40 + pxOff - 1.3).toFixed(1)}" cy="${(30.2 + pyOff + 1.5).toFixed(1)}" r="0.7" fill="#93c5fd" opacity="0.85"/>
        </g>
        <!-- Paupières animées pour le clignement naturel -->
        <ellipse class="owl-eyelid owl-eyelid-left" cx="24" cy="24.5" rx="8.3" ry="6.2" fill="#1d4ed8"/>
        <ellipse class="owl-eyelid owl-eyelid-right" cx="40" cy="24.5" rx="8.3" ry="6.2" fill="#1d4ed8"/>
      </g>
    `;

  let leftWingPath = 'M13.2 31.5 C8.5 34.5 8.5 44.5 14.5 47.8 C16.6 46 16.8 37.5 15.2 32 Z';
  let rightWingPath = 'M50.8 31.5 C55.5 34.5 55.5 44.5 49.5 47.8 C47.4 46 47.2 37.5 48.8 32 Z';

  if (st === 'guiding') {
    rightWingPath = 'M49.2 33.5 C55.8 26.5 60.2 19.5 55.6 17 C51.2 14.8 46.8 23.5 47.2 33 Z';
  } else if (st === 'speaking' || st === 'bravo') {
    leftWingPath = 'M14 33 C7.2 27.5 5.6 22 9.4 19.8 C13 17.8 16.4 25 16.2 32.5 Z';
    rightWingPath = 'M50 33 C56.8 27.5 58.4 22 54.6 19.8 C51 17.8 47.6 25 47.8 32.5 Z';
  }

  let backOverlay = '';
  let frontOverlay = '';

  if (st === 'reading') {
    frontOverlay = `
      <g class="owl-beam">
        <polygon points="8,49 28,35 32,42 12,59" fill="url(#${uid}_beam)" opacity="0.72"/>
        <path d="M10 53 L26 42" stroke="#38bdf8" stroke-width="1.5" stroke-linecap="round" opacity="0.85"/>
        <rect x="6" y="51" width="15" height="9" rx="2" transform="rotate(-12 13 55)" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.1"/>
      </g>
    `;
  } else if (st === 'thinking') {
    frontOverlay = `
      <g class="owl-orbit-ring">
        <ellipse cx="32" cy="34" rx="28.5" ry="9.5" transform="rotate(-14 32 34)" fill="none" stroke="#38bdf8" stroke-width="2" stroke-dasharray="44 16" opacity="0.9"/>
        <circle class="owl-orbit-dot" cx="58.5" cy="26.5" r="3" fill="#0ea5e9" stroke="#ffffff" stroke-width="1"/>
      </g>
    `;
  } else if (st === 'speaking') {
    backOverlay = `
      <g class="owl-eq-bars">
        <line class="owl-eq-bar owl-eq-b1" x1="4.2" y1="29" x2="4.2" y2="39" stroke="#38bdf8" stroke-width="2.4" stroke-linecap="round"/>
        <line class="owl-eq-bar owl-eq-b2" x1="8.4" y1="24" x2="8.4" y2="44" stroke="#f59e0b" stroke-width="2.4" stroke-linecap="round"/>
        <line class="owl-eq-bar owl-eq-b3" x1="55.6" y1="24" x2="55.6" y2="44" stroke="#f59e0b" stroke-width="2.4" stroke-linecap="round"/>
        <line class="owl-eq-bar owl-eq-b4" x1="59.8" y1="29" x2="59.8" y2="39" stroke="#38bdf8" stroke-width="2.4" stroke-linecap="round"/>
      </g>
    `;
  } else if (st === 'guiding') {
    frontOverlay = `
      <g class="owl-sparkle-star">
        <path d="M55 8.5 L56.8 13 L61.3 14.8 L56.8 16.6 L55 21.1 L53.2 16.6 L48.7 14.8 L53.2 13 Z" fill="#f59e0b" stroke="#fef3c7" stroke-width="0.6"/>
      </g>
    `;
  } else if (st === 'listening') {
    backOverlay = `
      <g class="owl-sonar">
        <circle class="owl-sonar-1" cx="32" cy="34" r="24.5" fill="none" stroke="#38bdf8" stroke-width="1.8" opacity="0.72"/>
        <circle class="owl-sonar-2" cx="32" cy="34" r="29.5" fill="none" stroke="#2563eb" stroke-width="1.3" opacity="0.45"/>
      </g>
    `;
  } else if (st === 'bravo') {
    frontOverlay = `
      <g class="owl-confetti">
        <circle class="owl-spark-a" cx="9.5" cy="17" r="2.3" fill="#f59e0b"/>
        <circle class="owl-spark-b" cx="54.5" cy="16" r="2.3" fill="#059669"/>
        <circle class="owl-spark-a" cx="12" cy="50" r="2" fill="#38bdf8"/>
        <circle class="owl-spark-b" cx="52.5" cy="48.5" r="2.1" fill="#f59e0b"/>
        <path class="owl-spark-star" d="M32 6 L33.4 9.6 L37 11 L33.4 12.4 L32 16 L30.6 12.4 L27 11 L30.6 9.6 Z" fill="#f59e0b"/>
      </g>
    `;
  } else if (st === 'hint') {
    backOverlay = `
      <g class="owl-hint-halo">
        <ellipse cx="32" cy="53.5" rx="20" ry="7.2" fill="#f59e0b" opacity="0.46"/>
        <circle cx="32" cy="49" r="9" fill="#fef3c7" opacity="0.52"/>
      </g>
    `;
  }

  return `
    <svg class="wise-owl-svg wise-owl-${st}" viewBox="0 0 64 64" width="${sz}" height="${sz}" role="img" aria-label="Compagnon WISE : ${MASCOT_STATES[st].label}">
      <defs>
        <radialGradient id="${uid}_body" cx="36%" cy="28%" r="72%">
          <stop offset="0%" stop-color="#93c5fd"/>
          <stop offset="28%" stop-color="#3b82f6"/>
          <stop offset="70%" stop-color="#2563eb"/>
          <stop offset="100%" stop-color="#1e3a8a"/>
        </radialGradient>
        <linearGradient id="${uid}_wing" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#3b82f6"/>
          <stop offset="100%" stop-color="#1e3a8a"/>
        </linearGradient>
        <radialGradient id="${uid}_sclera" cx="40%" cy="35%" r="70%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="100%" stop-color="#e0f2fe"/>
        </radialGradient>
        <linearGradient id="${uid}_beam" x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#7dd3fc" stop-opacity="0.72"/>
          <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.06"/>
        </linearGradient>
      </defs>
      ${backOverlay}
      <g class="owl-body-rig">
        <!-- Ombre douce au sol / aura de vol -->
        <ellipse class="owl-shadow" cx="32" cy="57.2" rx="13.5" ry="2.6" fill="#0f172a" opacity="0.14"/>
        <!-- Aigrettes souples -->
        <path class="owl-ear owl-ear-left" d="M18.5 16.5 C15 9.5 21 9.5 25.5 14 Z" fill="#1d4ed8"/>
        <path class="owl-ear owl-ear-right" d="M45.5 16.5 C49 9.5 43 9.5 38.5 14 Z" fill="#1d4ed8"/>
        <!-- Ailes articulées -->
        <path class="owl-wing owl-wing-left" d="${leftWingPath}" fill="url(#${uid}_wing)"/>
        <path class="owl-wing owl-wing-right" d="${rightWingPath}" fill="url(#${uid}_wing)"/>
        <!-- Corps sphérique lumineux -->
        <circle cx="32" cy="34" r="20.4" fill="url(#${uid}_body)" stroke="#1d4ed8" stroke-width="1.15"/>
        <!-- Reflet soyeux frontal + ventre nacré -->
        <ellipse cx="26" cy="20" rx="8.5" ry="3.2" transform="rotate(-18 26 20)" fill="#ffffff" opacity="0.22"/>
        <ellipse cx="32" cy="43" rx="11.2" ry="8.4" fill="#dbeafe" opacity="0.26"/>
        ${eyesSvg}
        <!-- Bec doré expressif -->
        <path class="owl-beak" d="M32 34 L35.6 38.2 L32 42.1 L28.4 38.2 Z" fill="#f59e0b" stroke="#d97706" stroke-width="0.85" stroke-linejoin="round"/>
      </g>
      ${frontOverlay}
    </svg>
  `;
}

/** Met à jour tous les emplacements compagnon [data-wise-mascot] dans l'interface avec réinitialisation douce optionnelle. */
export function setWiseMascotState(stateName = 'idle', customLabel = '', autoResetMs = 0) {
  const st = MASCOT_STATES[stateName] ? stateName : 'idle';
  currentMascotState = st;

  if (autoResetTimer) {
    clearTimeout(autoResetTimer);
    autoResetTimer = null;
  }

  document.querySelectorAll('[data-wise-mascot]').forEach(slot => {
    const sz = Number(slot.dataset.size) || 34;
    slot.dataset.wiseMascot = st;
    slot.innerHTML = renderWiseOwlSvg(st, sz);
  });

  const lblEl = document.getElementById('tutor-mascot-label');
  if (lblEl) {
    lblEl.textContent = customLabel || MASCOT_STATES[st].label;
    lblEl.dataset.state = st;
  }

  if (autoResetMs > 0 && st !== 'idle') {
    autoResetTimer = setTimeout(() => {
      setWiseMascotState('idle', MASCOT_STATES.idle.label, 0);
    }, autoResetMs);
  }
}
