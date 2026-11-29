// Implémentation FSRS-6 (Free Spaced Repetition Scheduler v6 — 21 paramètres par défaut, modèle DSR)
// Remplace l'ancien algorithme SM-2 tout en restant 100 % rétrocompatible avec les cartes existantes.

export const FSRS6_DEFAULT_WEIGHTS = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194,
  0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629,
  1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542
];

const RATING_MAP = {
  a_revoir: 1,
  difficile: 2,
  bien: 3,
  facile: 4
};

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function addDaysISO(baseDateStr, days) {
  const d = new Date(`${baseDateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetweenISO(olderStr, newerStr) {
  const d1 = new Date(`${olderStr}T00:00:00Z`).getTime();
  const d2 = new Date(`${newerStr}T00:00:00Z`).getTime();
  if (!Number.isFinite(d1) || !Number.isFinite(d2)) return 0;
  return Math.max(0, Math.round((d2 - d1) / 86400000));
}

export function computeRetrievabilityFSRS6(elapsedDays, stability, w = FSRS6_DEFAULT_WEIGHTS) {
  const decay = -w[20];
  const factor = Math.pow(0.9, 1 / decay) - 1;
  const s = Math.max(0.1, stability);
  return Math.pow(1 + factor * (Math.max(0, elapsedDays) / s), decay);
}

export function reviewCardFSRS6(carte, choix, todayStr = new Date().toISOString().slice(0, 10)) {
  const w = FSRS6_DEFAULT_WEIGHTS;
  const grade = typeof choix === 'number' ? clamp(Math.round(choix), 1, 4) : (RATING_MAP[choix] || 3);

  const hasPriorFSRS = typeof carte.stability === 'number' && carte.stability > 0 && (carte.reps || 0) > 0;
  const legacyDays = Number(carte.intervalle_jours) || 0;

  // Amorçage propre si la carte provient de l'ancien format SM-2
  let stability = hasPriorFSRS ? carte.stability : (legacyDays > 0 ? Math.max(0.5, legacyDays) : 0);
  let difficulty = typeof carte.difficulty === 'number'
    ? clamp(carte.difficulty, 1, 10)
    : clamp(5.5 - ((Number(carte.facilite) || 2.5) - 2.5) * 3, 1, 10);
  let reps = Number(carte.reps) || (legacyDays > 0 ? 1 : 0);
  let lapses = Number(carte.lapses) || 0;

  const initDifficulty = g => clamp(w[4] - Math.exp(w[5] * (g - 1)) + 1, 1, 10);

  let intervalDays = 0;
  let retrievability = 1;

  if (reps === 0 || stability <= 0) {
    stability = Math.max(0.1, w[grade - 1]);
    difficulty = initDifficulty(grade);
    reps = 1;
    if (grade === 1) {
      lapses += 1;
      intervalDays = 0;
    } else if (grade === 2) {
      intervalDays = 1;
    } else if (grade === 3) {
      intervalDays = Math.max(1, Math.round(stability));
    } else {
      intervalDays = Math.max(2, Math.round(stability));
    }
    retrievability = computeRetrievabilityFSRS6(0, stability, w);
  } else {
    const elapsedDays = carte.last_review
      ? daysBetweenISO(carte.last_review, todayStr)
      : Math.max(1, legacyDays || 1);

    retrievability = computeRetrievabilityFSRS6(elapsedDays, stability, w);

    const deltaD = -w[6] * (grade - 3);
    const nextDRaw = difficulty + deltaD * ((10 - difficulty) / 9);
    const d0Easy = initDifficulty(4);
    const nextDifficulty = clamp(w[7] * d0Easy + (1 - w[7]) * nextDRaw, 1, 10);

    if (grade === 1) {
      // Oubli (Lapse) -> réinitialisation prudente de la stabilité
      const forgetStability = w[11]
        * Math.pow(difficulty, -w[12])
        * (Math.pow(stability + 1, w[13]) - 1)
        * Math.exp(w[14] * (1 - retrievability));
      stability = clamp(forgetStability, 0.1, stability);
      lapses += 1;
      intervalDays = 0;
    } else {
      const hardPenalty = grade === 2 ? w[15] : 1;
      const easyBonus = grade === 4 ? w[16] : 1;
      const growthFactor = 1
        + Math.exp(w[8])
        * (11 - difficulty)
        * Math.pow(stability, -w[9])
        * (Math.exp(w[10] * (1 - retrievability)) - 1)
        * hardPenalty
        * easyBonus;
      stability = Math.max(0.1, stability * growthFactor);
      intervalDays = clamp(Math.round(stability), grade === 4 ? 2 : 1, 365);
    }

    difficulty = nextDifficulty;
    reps += 1;
  }

  carte.fsrs_version = 'FSRS-6';
  carte.stability = Number(stability.toFixed(4));
  carte.difficulty = Number(difficulty.toFixed(4));
  carte.retrievability = Number(retrievability.toFixed(4));
  carte.reps = reps;
  carte.lapses = lapses;
  carte.last_review = todayStr;
  carte.intervalle_jours = intervalDays;
  carte.prochaine_revision = intervalDays === 0 ? todayStr : addDaysISO(todayStr, intervalDays);
  carte.facilite = Number(clamp(3.0 - (difficulty - 1) * 0.16, 1.3, 3.0).toFixed(2));

  return carte;
}
