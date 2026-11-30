// Compagnon Chouette WISE à 8 états réactifs (ES Module SVG vectoriel pur, zéro dépendance)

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

/** Génère le SVG expressif du compagnon WISE selon l'un des 8 états visuels. */
export function renderWiseOwlSvg(stateName = 'idle', size = 34) {
  const st = MASCOT_STATES[stateName] ? stateName : 'idle';
  const sz = Math.max(20, Number(size) || 34);
  const uid = `wo_${st}_${sz}`;

  // Yeux : regard spécifique par état
  let eyesSvg = `
    <circle cx="24" cy="30" r="8.2" fill="#ffffff" stroke="#1e40af" stroke-width="1.3"/>
    <circle cx="40" cy="30" r="8.2" fill="#ffffff" stroke="#1e40af" stroke-width="1.3"/>
    <circle cx="25" cy="30.5" r="4.1" fill="#0f172a"/>
    <circle cx="41" cy="30.5" r="4.1" fill="#0f172a"/>
    <circle cx="26.4" cy="28.7" r="1.5" fill="#ffffff"/>
    <circle cx="42.4" cy="28.7" r="1.5" fill="#ffffff"/>
  `;

  if (st === 'reading') {
    eyesSvg = `
      <circle cx="24" cy="30" r="8.2" fill="#ffffff" stroke="#1e40af" stroke-width="1.3"/>
      <circle cx="40" cy="30" r="8.2" fill="#ffffff" stroke="#1e40af" stroke-width="1.3"/>
      <circle cx="21.6" cy="32.4" r="4" fill="#0f172a"/>
      <circle cx="37.6" cy="32.4" r="4" fill="#0f172a"/>
      <circle cx="23" cy="30.8" r="1.4" fill="#ffffff"/>
      <circle cx="39" cy="30.8" r="1.4" fill="#ffffff"/>
    `;
  } else if (st === 'thinking') {
    eyesSvg = `
      <circle cx="24" cy="30" r="8.2" fill="#ffffff" stroke="#1e40af" stroke-width="1.3"/>
      <circle cx="40" cy="30" r="8.2" fill="#ffffff" stroke="#1e40af" stroke-width="1.3"/>
      <circle cx="25.8" cy="28.2" r="3.9" fill="#0f172a"/>
      <circle cx="41.8" cy="28.2" r="3.9" fill="#0f172a"/>
      <circle cx="27" cy="26.8" r="1.4" fill="#ffffff"/>
      <circle cx="43" cy="26.8" r="1.4" fill="#ffffff"/>
    `;
  } else if (st === 'bravo') {
    eyesSvg = `
      <path d="M18.5 31.5 Q24 24.5 29.5 31.5" fill="none" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M34.5 31.5 Q40 24.5 45.5 31.5" fill="none" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round"/>
    `;
  }

  let overlaySvg = '';
  let wingsSvg = `
    <path d="M12.5 33 C9.5 36 10.5 45 15 47 C16.5 45 16.5 38 15 34 Z" fill="#1d4ed8"/>
    <path d="M51.5 33 C54.5 36 53.5 45 49 47 C47.5 45 47.5 38 49 34 Z" fill="#1d4ed8"/>
  `;

  if (st === 'reading') {
    overlaySvg = `
      <polygon points="10,48 31,37 33,44 14,58" fill="#38bdf8" opacity="0.38"/>
      <line x1="12" y1="52" x2="29" y2="41" stroke="#0284c7" stroke-width="1.6" stroke-linecap="round" opacity="0.8"/>
    `;
  } else if (st === 'thinking') {
    overlaySvg = `
      <ellipse cx="32" cy="34" rx="28" ry="9" transform="rotate(-14 32 34)" fill="none" stroke="#38bdf8" stroke-width="2" stroke-dasharray="42 18" opacity="0.85"/>
      <circle cx="57" cy="26" r="2.6" fill="#38bdf8"/>
    `;
  } else if (st === 'speaking') {
    overlaySvg = `
      <g class="wise-owl-eq">
        <line x1="5" y1="30" x2="5" y2="39" stroke="#38bdf8" stroke-width="2.4" stroke-linecap="round"/>
        <line x1="9" y1="26" x2="9" y2="43" stroke="#f59e0b" stroke-width="2.4" stroke-linecap="round"/>
        <line x1="55" y1="26" x2="55" y2="43" stroke="#f59e0b" stroke-width="2.4" stroke-linecap="round"/>
        <line x1="59" y1="30" x2="59" y2="39" stroke="#38bdf8" stroke-width="2.4" stroke-linecap="round"/>
      </g>
    `;
  } else if (st === 'guiding') {
    wingsSvg = `
      <path d="M12.5 34 C9.5 37 10.5 45 15 47 Z" fill="#1d4ed8"/>
      <path d="M51 32 C56 26 58 21 54 19 C50 18 48 25 48 33 Z" fill="#2563eb"/>
    `;
    overlaySvg = `
      <path d="M55 10 L56.6 14 L60.6 15.6 L56.6 17.2 L55 21.2 L53.4 17.2 L49.4 15.6 L53.4 14 Z" fill="#f59e0b"/>
    `;
  } else if (st === 'listening') {
    overlaySvg = `
      <circle cx="32" cy="34" r="26" fill="none" stroke="#38bdf8" stroke-width="1.6" opacity="0.55" class="wise-owl-listen-ring"/>
      <circle cx="32" cy="34" r="30.5" fill="none" stroke="#3b82f6" stroke-width="1.2" opacity="0.35" class="wise-owl-listen-ring"/>
    `;
  } else if (st === 'bravo') {
    overlaySvg = `
      <circle cx="10" cy="18" r="2.2" fill="#f59e0b"/>
      <circle cx="54" cy="17" r="2.2" fill="#059669"/>
      <circle cx="13" cy="49" r="1.9" fill="#38bdf8"/>
      <circle cx="52" cy="47" r="2" fill="#f59e0b"/>
      <path d="M32 7 L33.2 10 L36.2 11.2 L33.2 12.4 L32 15.4 L30.8 12.4 L27.8 11.2 L30.8 10 Z" fill="#f59e0b"/>
    `;
  } else if (st === 'hint') {
    overlaySvg = `
      <ellipse cx="32" cy="54" rx="18" ry="6.5" fill="#f59e0b" opacity="0.45"/>
      <circle cx="32" cy="51" r="6" fill="#fef3c7" opacity="0.5"/>
    `;
  }

  return `
    <svg class="wise-owl-svg wise-owl-${st}" viewBox="0 0 64 64" width="${sz}" height="${sz}" role="img" aria-label="Compagnon WISE : ${MASCOT_STATES[st].label}">
      <defs>
        <radialGradient id="${uid}" cx="38%" cy="30%" r="70%">
          <stop offset="0%" stop-color="#60a5fa"/>
          <stop offset="58%" stop-color="#2563eb"/>
          <stop offset="100%" stop-color="#1e3a8a"/>
        </radialGradient>
      </defs>
      ${st === 'listening' || st === 'hint' ? overlaySvg : ''}
      <!-- Oreilles / aigrettes -->
      <path d="M19 16 C16 10 21 10 25 14 Z" fill="#1d4ed8"/>
      <path d="M45 16 C48 10 43 10 39 14 Z" fill="#1d4ed8"/>
      ${wingsSvg}
      <!-- Corps rond -->
      <circle cx="32" cy="34" r="20.5" fill="url(#${uid})" stroke="#1d4ed8" stroke-width="1.2"/>
      <!-- Ventre clair subtil -->
      <ellipse cx="32" cy="42.5" rx="11.5" ry="9" fill="#93c5fd" opacity="0.24"/>
      ${eyesSvg}
      <!-- Bec doré -->
      <path d="M32 34 L35.5 38.2 L32 42 L28.5 38.2 Z" fill="#f59e0b" stroke="#d97706" stroke-width="0.8" stroke-linejoin="round"/>
      ${st !== 'listening' && st !== 'hint' ? overlaySvg : ''}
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
