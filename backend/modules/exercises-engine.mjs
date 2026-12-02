// Module Exercices Progressifs, Quiz Multi-Formats (QCM / QRC / Cloze) & Carnet d'Erreurs
import { store, classifyProgression } from '../db.mjs';
import { appelerServiceIA, normForMatch, tokenizeFr, evaluateCompositionLocally } from '../ia.mjs';
import { ensureBrainCollections, recordLearningEvent, assessOpenAnswerLocally } from '../brain-engine.mjs';
import { areAlgebraicallyEquivalent } from './cas-engine.mjs';

export function cleanExerciseText(raw = '') {
  return String(raw || '')
    .replace(/\u0304/g, '')
    .replace(/\u2212/g, '-')
    .replace(/\u00a0/g, ' ')
    .replace(/^[Ñ•\-\s]+/, '')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function trimSentenceCleanly(raw = '', maxLen = 180) {
  const s = cleanExerciseText(raw);
  if (s.length <= maxLen) return s;
  const cut = s.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace > Math.floor(maxLen * 0.55) ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[,;:\s]+$/, '')}…`;
}

export function resolveQuizLevelMeta(niveauRaw, type = 'qcm', fallbackDiff = 1) {
  const n = Number(niveauRaw) || (type === 'qcm' ? 1 : Number(fallbackDiff) >= 3 ? 3 : 2);
  if (n <= 1) return { niveau_quiz: 1, niveau_label: 'Niveau 1 • Compréhension & Notions' };
  if (n === 2) return { niveau_quiz: 2, niveau_label: 'Niveau 2 • Formules & Calculs guidés' };
  return { niveau_quiz: 3, niveau_label: 'Niveau 3 • Calculs & Problèmes' };
}

function pickSentenceForNotion(cours, notion, indexOffset = 0) {
  const pageObj = (cours.pages || []).find(p => p.page === (notion?.page_debut || 1))
    || cours.pages?.[indexOffset % Math.max(1, cours.pages?.length || 1)]
    || { page: 1, text: cours.texte_nettoye || '' };

  const sentences = String(pageObj.text || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map(s => cleanExerciseText(s))
    .filter(s => s.length > 28 && s.length < 240 && !/^(chapitre|table des mati|sommaire|\d+\s+\d+$)/i.test(s) && !/(?:\.\s*){4,}\d+/.test(s));

  return { page: pageObj.page, sentences };
}

function buildLocalQrcQuestion(idx, n, page, sentences, niveauQuiz = 2) {
  const target = sentences[idx % Math.max(1, sentences.length)] || cleanExerciseText(n.resume || n.titre);
  const keyTokens = tokenizeFr(target).filter(w => w.length >= 4).slice(0, 5);
  const formulaHint = sentences.find(s => /[=∑Δ²∧]|cos|sin|→/i.test(s));
  const unitMatch = target.match(/\b(m\/s²|m\/s|kg|newton|joule|tesla|volt|ohm|watt|hertz|mol|kelvin|bar|pascal)\b/i);
  const lvl = resolveQuizLevelMeta(niveauQuiz, 'qrc', 2);

  return {
    id: idx + 1,
    type: 'qrc',
    ...lvl,
    format_label: `${lvl.niveau_label} • QRC rédigée`,
    enonce: `Explique avec tes propres mots et en 1 à 2 phrases précises le mécanisme ou la relation établie dans « ${cleanExerciseText(n.titre)} » (Page ${page}) en précisant les grandeurs clés${unitMatch ? ` et son unité ($${unitMatch[1]}$)` : ''}.`,
    choix: [],
    bonne_reponse: trimSentenceCleanly(target, 190),
    mots_cles: keyTokens.length ? keyTokens : tokenizeFr(n.titre).slice(0, 4),
    unite_attendue: unitMatch ? unitMatch[1] : '',
    indice_1: `Repère d’abord les grandeurs impliquées dans « ${cleanExerciseText(n.titre)} » (Page ${page}).`,
    indice_2: formulaHint ? `Pense à la relation du cours : ${trimSentenceCleanly(formulaHint, 95)}` : `Relie la cause à l’effet dans le passage de la page ${page}.`,
    explication: `Réponse attendue (Page ${page}) : ${trimSentenceCleanly(target, 190)}`,
    notion_id: n.id || null,
    notion_titre: cleanExerciseText(n.titre),
    page_source: page,
    difficulte: lvl.niveau_quiz
  };
}

function buildLocalClozeQuestion(idx, n, page, sentences, niveauQuiz = 2) {
  const sourceLine = sentences.find(s => s.length > 36 && s.length < 185) || cleanExerciseText(n.resume || `${n.titre} relie les grandeurs fondamentales du chapitre.`);
  const candidates = sourceLine
    .split(/\s+/)
    .map(w => w.replace(/^[^a-zA-ZÀ-ÿ0-9]+|[^a-zA-ZÀ-ÿ0-9]+$/g, ''))
    .filter(w => w.length >= 4);

  const missing = candidates[Math.min(candidates.length - 1, Math.floor(candidates.length / 2))] || '';
  let blanked = '';
  let expectedWord = missing;
  if (missing && sourceLine.includes(missing)) {
    blanked = sourceLine.replace(missing, '[________]');
  } else {
    const rawTokens = sourceLine.split(/\s+/).filter(Boolean);
    const chosen = rawTokens[Math.max(0, rawTokens.length - 1)] || 'concept';
    expectedWord = chosen.replace(/^[^a-zA-ZÀ-ÿ0-9]+|[^a-zA-ZÀ-ÿ0-9]+$/g, '') || chosen;
    blanked = sourceLine.includes(chosen)
      ? sourceLine.replace(chosen, '[________]')
      : `${sourceLine} ([________])`;
  }
  const lvl = resolveQuizLevelMeta(niveauQuiz, 'cloze', 2);

  return {
    id: idx + 1,
    type: 'cloze',
    ...lvl,
    format_label: `${lvl.niveau_label} • Texte à trous`,
    enonce: `Complète exactement l’énoncé du cours (Page ${page}) :\n« ${blanked} »`,
    choix: [],
    bonne_reponse: expectedWord,
    mots_cles: [normForMatch(expectedWord)],
    indice_1: `Le mot manquant comporte ${expectedWord.length} lettres et commence par « ${expectedWord.slice(0, 2)}… ».`,
    indice_2: `Contexte : notion « ${cleanExerciseText(n.titre)} » à la page ${page}.`,
    explication: `Terme exact du document (Page ${page}) : « ${expectedWord} ». Phrase complète : ${sourceLine}`,
    notion_id: n.id || null,
    notion_titre: cleanExerciseText(n.titre),
    page_source: page,
    difficulte: lvl.niveau_quiz
  };
}

function buildLocalQcmQuestion(idx, n, page, sentences, pool, niveauQuiz = 1) {
  const truth = sentences[idx % Math.max(1, sentences.length)] || cleanExerciseText(n.resume || `Concept clé étudié à la page ${page}.`);
  const otherNotions = pool.filter(x => x.id !== n.id);
  const d1 = otherNotions[0]?.resume
    ? `Cette propriété est valable sans aucune condition de référentiel ni conservation : ${cleanExerciseText(otherNotions[0].titre)}.`
    : 'La grandeur étudiée reste constante quelle que soit la sollicitation extérieure appliquée.';
  const d2 = 'La relation est toujours indépendante des unités SI, des hypothèses initiales et du signe algébrique.';
  const d3 = 'Le phénomène inverse spontanément son sens de variation sans aucun apport extérieur.';
  const bonne = trimSentenceCleanly(truth, 155);
  const choix = [bonne, trimSentenceCleanly(d1, 155), d2, d3].sort((a, b) => a.localeCompare(b));
  const lvl = resolveQuizLevelMeta(niveauQuiz, 'qcm', 1);

  return {
    id: idx + 1,
    type: 'qcm',
    ...lvl,
    format_label: `${lvl.niveau_label} • QCM`,
    enonce: `D'après le cours sur « ${cleanExerciseText(n.titre)} » (Page ${page}), quelle affirmation correspond exactement au document ?`,
    choix,
    bonne_reponse: bonne,
    mots_cles: [],
    indice_1: `Élimine les affirmations qui ignorent les conditions de validité ou les unités.`,
    indice_2: `Relis la définition centrale à la page ${page}.`,
    explication: `Ce point est explicitement établi à la page ${page} dans « ${cleanExerciseText(n.titre)} ».`,
    notion_id: n.id || null,
    notion_titre: cleanExerciseText(n.titre),
    page_source: page,
    difficulte: lvl.niveau_quiz
  };
}

/** Génère un quiz local rigoureux respectant le format choisi ('qcm' | 'qrc' | 'cloze' | 'mixte') et une progression par niveau (1 -> 2 -> 3). */
export function generateLocalMultiFormatQuestions(cours, notions, count = 6, format = 'qcm', niveauQuiz = null) {
  const pool = notions.length ? notions : [{ id: null, titre: cours.titre, resume: '', page_debut: 1 }];
  const out = [];
  const mixCycle = ['qcm', 'qrc', 'cloze'];

  for (let i = 0; i < count; i++) {
    const n = pool[i % pool.length];
    const { page, sentences } = pickSentenceForNotion(cours, n, i);
    let fmt = format === 'mixte' ? mixCycle[i % mixCycle.length] : format;
    let itemLevel = Number(niveauQuiz) || 1;
    if (!Number(niveauQuiz) && niveauQuiz === 'progressif') {
      const third = Math.max(1, Math.ceil(count / 3));
      if (i < third) {
        itemLevel = 1;
        if (format === 'mixte') fmt = 'qcm';
      } else if (i < third * 2) {
        itemLevel = 2;
        if (format === 'mixte') fmt = i % 2 === 0 ? 'cloze' : 'qrc';
      } else {
        itemLevel = 3;
        if (format === 'mixte') fmt = 'qrc';
      }
    } else if (!niveauQuiz) {
      itemLevel = fmt === 'qcm' ? 1 : (fmt === 'cloze' ? 2 : 3);
    }

    if (fmt === 'qrc') out.push(buildLocalQrcQuestion(i, n, page, sentences, itemLevel));
    else if (fmt === 'cloze') out.push(buildLocalClozeQuestion(i, n, page, sentences, itemLevel));
    else out.push(buildLocalQcmQuestion(i, n, page, sentences, pool, itemLevel));
  }
  return out;
}

/** Valide et normalise les questions retournées par Gemini sans écraser QRC/Cloze et en nettoyant les artefacts PDF. */
export function validateMultiFormatQuestions(rawQuestions, cours, notions, count, format = 'qcm', niveauQuiz = null) {
  const maxPage = cours.nb_pages || cours.pages?.length || 1;
  const valid = [];

  for (const q of rawQuestions || []) {
    if (!q || !q.enonce || !q.bonne_reponse) continue;
    const rawType = String(q.type || (format === 'mixte' ? 'qcm' : format)).toLowerCase();
    const type = ['qcm', 'qrc', 'cloze'].includes(rawType) ? rawType : 'qcm';
    const page = Math.min(maxPage, Math.max(1, Number(q.page_source) || 1));
    const notion = notions.find(n => n.id === Number(q.notion_id))
      || notions.find(n => page >= n.page_debut && page <= n.page_fin)
      || notions[0];

    const lvl = resolveQuizLevelMeta(q.niveau_quiz || (Number(niveauQuiz) || null), type, q.difficulte);

    if (type === 'qcm') {
      const uniqueChoices = [...new Set((q.choix || []).map(c => cleanExerciseText(c)).filter(Boolean))];
      const bonne = cleanExerciseText(q.bonne_reponse);
      if (uniqueChoices.length !== 4 || !uniqueChoices.includes(bonne)) continue;
      valid.push({
        id: valid.length + 1,
        type: 'qcm',
        ...lvl,
        format_label: `${lvl.niveau_label} • QCM`,
        enonce: cleanExerciseText(q.enonce),
        choix: uniqueChoices,
        bonne_reponse: bonne,
        mots_cles: [],
        indice_1: cleanExerciseText(q.indice_1 || `Vérifie les hypothèses à la page ${page}.`),
        indice_2: cleanExerciseText(q.indice_2 || `Compare chaque option à la loi du cours (Page ${page}).`),
        explication: cleanExerciseText(q.explication || `Référence : Page ${page}.`),
        notion_id: notion?.id || null,
        notion_titre: cleanExerciseText(notion?.titre || cours.titre),
        page_source: page,
        difficulte: Number(q.difficulte) || lvl.niveau_quiz
      });
    } else {
      const bonne = cleanExerciseText(q.bonne_reponse);
      const kw = Array.isArray(q.mots_cles) && q.mots_cles.length
        ? q.mots_cles.map(k => normForMatch(k)).filter(Boolean)
        : tokenizeFr(bonne).slice(0, 5);
      valid.push({
        id: valid.length + 1,
        type,
        ...lvl,
        format_label: type === 'cloze' ? `${lvl.niveau_label} • Texte à trous` : `${lvl.niveau_label} • Calcul / QRC`,
        enonce: cleanExerciseText(q.enonce),
        choix: [],
        bonne_reponse: bonne,
        mots_cles: kw,
        unite_attendue: cleanExerciseText(q.unite_attendue || ''),
        indice_1: cleanExerciseText(q.indice_1 || `Repère les grandeurs et lois de « ${notion?.titre || cours.titre} » (p. ${page}).`),
        indice_2: cleanExerciseText(q.indice_2 || `Réponse attendue liée au passage exact de la page ${page}.`),
        explication: cleanExerciseText(q.explication || `Réponse de référence (Page ${page}) : ${bonne}`),
        notion_id: notion?.id || null,
        notion_titre: cleanExerciseText(notion?.titre || cours.titre),
        page_source: page,
        difficulte: Number(q.difficulte) || lvl.niveau_quiz
      });
    }
  }

  if (valid.length < count) {
    const fallback = generateLocalMultiFormatQuestions(cours, notions, count - valid.length, format, niveauQuiz);
    fallback.forEach(item => valid.push({ ...item, id: valid.length + 1 }));
  }

  return valid.slice(0, count);
}

const SI_UNIT_MAP_EXACT = {
  'MV': { base: 'V', factor: 1e6 },
  'MW': { base: 'W', factor: 1e6 },
  'MHz': { base: 'Hz', factor: 1e6 },
  'MJ': { base: 'J', factor: 1e6 },
  'MN': { base: 'N', factor: 1e6 },
  'MPa': { base: 'Pa', factor: 1e6 },
  'mV': { base: 'V', factor: 1e-3 },
  'mW': { base: 'W', factor: 1e-3 },
  'mA': { base: 'A', factor: 1e-3 },
  'mJ': { base: 'J', factor: 1e-3 },
  'mT': { base: 'T', factor: 1e-3 },
  'ms': { base: 's', factor: 1e-3 },
  'mm': { base: 'm', factor: 1e-3 },
  'mg': { base: 'kg', factor: 1e-6 },
  'mL': { base: 'm3', factor: 1e-6 },
  'ml': { base: 'm3', factor: 1e-6 },
  'L': { base: 'm3', factor: 1e-3 },
  'l': { base: 'm3', factor: 1e-3 },
  'T': { base: 'T', factor: 1 },
  't': { base: 'kg', factor: 1000 },
  'S': { base: 'S', factor: 1 },
  's': { base: 's', factor: 1 },
  'C': { base: 'C', factor: 1 },
  '°C': { base: 'K', factor: 1 },
  'c': { base: 'C', factor: 1 },
  'nm': { base: 'm', factor: 1e-9 },
  'um': { base: 'm', factor: 1e-6 },
  'eV': { base: 'J', factor: 1.602176634e-19 },
  'rad/s': { base: 'rad/s', factor: 1 },
  'mol/L': { base: 'mol/m3', factor: 1000 },
  'g/mol': { base: 'kg/mol', factor: 1e-3 }
};

const SI_UNIT_MAP = {
  'kg': { base: 'kg', factor: 1 },
  'g': { base: 'kg', factor: 1e-3 },
  'mg': { base: 'kg', factor: 1e-6 },
  'm': { base: 'm', factor: 1 },
  'km': { base: 'm', factor: 1e3 },
  'cm': { base: 'm', factor: 1e-2 },
  'mm': { base: 'm', factor: 1e-3 },
  's': { base: 's', factor: 1 },
  'ms': { base: 's', factor: 1e-3 },
  'min': { base: 's', factor: 60 },
  'h': { base: 's', factor: 3600 },
  'm/s': { base: 'm/s', factor: 1 },
  'm.s^-1': { base: 'm/s', factor: 1 },
  'km/h': { base: 'm/s', factor: 1 / 3.6 },
  'm/s2': { base: 'm/s2', factor: 1 },
  'm/s^2': { base: 'm/s2', factor: 1 },
  'm.s^-2': { base: 'm/s2', factor: 1 },
  'n/kg': { base: 'm/s2', factor: 1 },
  'n.kg^-1': { base: 'm/s2', factor: 1 },
  'j': { base: 'J', factor: 1 },
  'kj': { base: 'J', factor: 1e3 },
  'w': { base: 'W', factor: 1 },
  'kw': { base: 'W', factor: 1e3 },
  'v': { base: 'V', factor: 1 },
  'mv': { base: 'V', factor: 1e-3 },
  'kv': { base: 'V', factor: 1e3 },
  'a': { base: 'A', factor: 1 },
  'ma': { base: 'A', factor: 1e-3 },
  'ua': { base: 'A', factor: 1e-6 },
  'ohm': { base: 'Ohm', factor: 1 },
  'kohm': { base: 'Ohm', factor: 1e3 },
  'c': { base: 'C', factor: 1 },
  'mc': { base: 'C', factor: 1e-3 },
  'uc': { base: 'C', factor: 1e-6 },
  'nc': { base: 'C', factor: 1e-9 },
  't': { base: 'T', factor: 1 },
  'mt': { base: 'T', factor: 1e-3 },
  'hz': { base: 'Hz', factor: 1 },
  'khz': { base: 'Hz', factor: 1e3 },
  'mol': { base: 'mol', factor: 1 },
  'mol/l': { base: 'mol/m3', factor: 1000 },
  'mol.l^-1': { base: 'mol/m3', factor: 1000 },
  'g/mol': { base: 'kg/mol', factor: 1e-3 },
  'n': { base: 'N', factor: 1 },
  'pa': { base: 'Pa', factor: 1 },
  'bar': { base: 'Pa', factor: 1e5 },
  'k': { base: 'K', factor: 1 },
  'ev': { base: 'J', factor: 1.602176634e-19 },
  'rad/s': { base: 'rad/s', factor: 1 },
  'nm': { base: 'm', factor: 1e-9 },
  'um': { base: 'm', factor: 1e-6 },
  'l': { base: 'm3', factor: 1e-3 },
  'ml': { base: 'm3', factor: 1e-6 }
};

function stemFrToken(word) {
  let w = normForMatch(word);
  if (w.length < 6) return w;
  w = w.replace(/(?:ement|ments|tions|tion|iques|ique|ales|ale|es|s|x)$/, '');
  return w;
}

/** Extrait valeur numérique signée et unité SI normalisée (fractions 1/2, décimales virgule 0,5, exposants 10^-19, g->kg, km/h->m/s). */
export function parsePhysicalQuantity(rawStr = '') {
  const s0 = String(rawStr || '')
    .replace(/\u2212/g, '-')
    .replace(/⁻¹/g, '^-1')
    .replace(/⁻²/g, '^-2')
    .replace(/⁻³/g, '^-3')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/[·⋅]/g, '.')
    .replace(/[μµ]/g, 'u')
    .replace(/Ω/g, 'Ohm')
    .replace(/\s+/g, ' ')
    .trim();
  const s = s0.includes('=') ? s0.split('=').pop().trim() : s0;

  let value = null;
  let unitTail = '';

  const sciRe = /^(-?\d+(?:[.,]\d+)?)\s*(?:[×x*]\s*10\s*\^?\s*\{?\s*(-?\d+)\s*\}?|e\s*(-?\d+))(?:\s*(.*))?$/i;
  const fracRe = /^(-?\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)(?:\s+([a-zA-Z/^0-9]+))?$/;
  const plainRe = /^(-?\d+(?:[.,]\d+)?)(?:\s*(.*))?$/;

  let m = s.match(sciRe);
  if (m) {
    const mant = Number(m[1].replace(',', '.'));
    const exp = Number(m[2] ?? m[3]);
    if (Number.isFinite(mant) && Number.isFinite(exp)) {
      value = mant * Math.pow(10, exp);
      unitTail = String(m[4] || '').trim();
    }
  } else if ((m = s.match(fracRe))) {
    const num = Number(m[1].replace(',', '.'));
    const den = Number(m[2].replace(',', '.'));
    if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
      value = num / den;
      unitTail = String(m[3] || '').trim();
    }
  } else if ((m = s.match(plainRe))) {
    const num = Number(m[1].replace(',', '.'));
    if (Number.isFinite(num)) {
      value = num;
      unitTail = String(m[2] || '').trim();
    }
  } else {
    return null;
  }

  if (value === null || !Number.isFinite(value)) return null;

  const normUnitTail = unitTail.replace(/\s*\.\s*/g, '.');
  const uMatch = normUnitTail.match(/^(°C|km\/h|rad\/s|mol\/L|mol\.L\^-1|g\/mol|m\.s\^-2|m\.s\^-1|N\.kg\^-1|m\/s\^?2|m\/s|kOhm|Ohm|MHz|kHz|Hz|MV|MW|MJ|MN|MPa|mV|mW|mA|mJ|mT|mL|ml|kJ|kW|kV|kg|mg|km|cm|mm|ms|min|uA|mC|uC|nC|mol|Pa|bar|eV|nm|um|[gmswvancTtLkKhSl])(?:\b|$)/i);
  const exactUnit = uMatch ? uMatch[1] : '';
  const unitInfo = exactUnit ? (SI_UNIT_MAP_EXACT[exactUnit] || SI_UNIT_MAP[exactUnit.toLowerCase()] || null) : null;
  const unitRaw = exactUnit ? exactUnit : '';

  return {
    rawValue: value,
    siValue: unitInfo ? value * unitInfo.factor : value,
    baseUnit: unitInfo ? unitInfo.base : '',
    unitRaw
  };
}

/** Vérifie l'équivalence mathématique et physique SI stricte entre réponse élève et référence. */
export function arePhysicallyEquivalent(studentStr, expectedStr) {
  const qStu = parsePhysicalQuantity(studentStr);
  const qExp = parsePhysicalQuantity(expectedStr);
  if (!qStu || !qExp) return { comparable: false, matched: false, signError: false, unitMismatch: false };

  const magExp = Math.abs(qExp.siValue);
  const magStu = Math.abs(qStu.siValue);
  const denom = Math.max(1e-30, magExp);
  const magRelDiff = Math.abs(magStu - magExp) / denom;
  const rawMagRelDiff = Math.abs(Math.abs(qStu.rawValue) - magExp) / denom;

  if (qExp.baseUnit && qStu.baseUnit && qExp.baseUnit !== qStu.baseUnit) {
    // Valeur numérique fausse ET mauvaise unité -> 0 immédiat (jamais 0.45 gratuit)
    if (magRelDiff > 0.08 && rawMagRelDiff > 0.08) {
      return { comparable: true, matched: false, signError: false, unitMismatch: false };
    }
    return { comparable: true, matched: false, signError: false, unitMismatch: true };
  }
  if (qExp.baseUnit && !qStu.baseUnit) {
    if (rawMagRelDiff > 0.08 && magRelDiff > 0.08) {
      return { comparable: true, matched: false, signError: false, unitMismatch: false };
    }
    return { comparable: true, matched: false, signError: false, unitMismatch: true };
  }
  const sameSign = (qStu.siValue === 0 && qExp.siValue === 0) || (Math.sign(qStu.siValue) === Math.sign(qExp.siValue));

  if (!sameSign && magRelDiff <= 0.03) {
    return { comparable: true, matched: false, signError: true, unitMismatch: false };
  }
  const relDiff = Math.abs(qStu.siValue - qExp.siValue) / denom;
  return {
    comparable: true,
    matched: sameSign && relDiff <= 0.025,
    signError: false,
    unitMismatch: false
  };
}

/** Évalue strictement une question QCM, QRC ou Texte à trous (Cloze). */
export function evaluateSingleAssessmentItem(q, rawAnswer) {
  const rep = String(rawAnswer || '').trim();
  if (!rep) {
    return {
      correct: false,
      score_01: 0,
      feedback: 'Aucune réponse fournie.'
    };
  }

  if (q.type === 'qcm') {
    const ok = rep === q.bonne_reponse;
    return {
      correct: ok,
      score_01: ok ? 1 : 0,
      feedback: ok ? 'Exact.' : `Attendu : ${q.bonne_reponse}`
    };
  }

  const normRep = normForMatch(rep);
  const normExpected = normForMatch(q.bonne_reponse);

  if (q.type === 'cloze') {
    const ok = normRep === normExpected || (normExpected.length >= 5 && normRep.includes(normExpected));
    return {
      correct: ok,
      score_01: ok ? 1 : 0,
      feedback: ok ? 'Terme exact retrouvé.' : `Terme exact attendu : « ${q.bonne_reponse} ».`
    };
  }

  // QRC : 1) Equivalence numérique / physique SI directe (ex: 0,5 kg == 500 g, 1/2 == 0.5, 36 km/h == 10 m/s)
  const phys = arePhysicallyEquivalent(rep, q.bonne_reponse);
  if (phys.signError) {
    return {
      correct: false,
      score_01: 0.25,
      feedback: `Erreur de signe détectée ! La valeur absolue correspond, mais le signe algébrique est inversé. Attendu : ${q.bonne_reponse}`
    };
  }
  if (phys.matched) {
    return {
      correct: true,
      score_01: 1,
      feedback: 'Valeur numérique et unité SI équivalentes validées.'
    };
  }
  if (phys.unitMismatch) {
    return {
      correct: false,
      score_01: 0.45,
      feedback: `Unité manquante ou incompatible avec la grandeur attendue (${q.unite_attendue || q.bonne_reponse}).`
    };
  }

  // 1bis) Equivalence algébrique & équationnelle symbolique via moteur CAS (ex: 2(x+1) == 2x+2, F = m*a == a = F/m)
  const alg = areAlgebraicallyEquivalent(rep, q.bonne_reponse);
  if (alg.signError) {
    return {
      correct: false,
      score_01: 0.25,
      feedback: `Erreur de signe algébrique détectée sur l’expression. Attendu : ${q.bonne_reponse}`
    };
  }
  if (alg.matched) {
    return {
      correct: true,
      score_01: 1,
      feedback: 'Équivalence algébrique / symbolique validée (moteur CAS).'
    };
  }

  // 2) Anti-charabia + couverture des mots-clés scientifiques (exact ou racine FR) + unité
  const openCheck = evaluateCompositionLocally(`${q.enonce} ${q.bonne_reponse}`, rep);
  if (openCheck.note_sur_20 === 0) {
    return {
      correct: false,
      score_01: 0,
      feedback: 'Réponse trop courte, hors-sujet ou non exploitable (0 pt).'
    };
  }

  const expectedKw = (q.mots_cles && q.mots_cles.length)
    ? q.mots_cles
    : tokenizeFr(q.bonne_reponse).slice(0, 5);
  const repStems = tokenizeFr(rep).map(stemFrToken);
  const matchedKw = expectedKw.filter(k => {
    const nk = normForMatch(k);
    if (!nk) return false;
    if (normRep.includes(nk)) return true;
    const sk = stemFrToken(nk);
    return sk.length >= 4 && repStems.some(rs => rs === sk || rs.startsWith(sk) || sk.startsWith(rs));
  });
  const kwRatio = expectedKw.length ? matchedKw.length / expectedKw.length : 0.5;
  const hasUnit = !q.unite_attendue || normRep.includes(normForMatch(q.unite_attendue));

  const score01 = Number(Math.min(1, kwRatio * (hasUnit ? 1 : 0.8)).toFixed(2));
  const ok = score01 >= 0.55;
  return {
    correct: ok,
    score_01: score01,
    feedback: ok
      ? `QRC validée (${matchedKw.length}/${expectedKw.length} notions clés présentes).`
      : `Incomplet (${matchedKw.length}/${expectedKw.length} notions clés${!hasUnit ? `, unité attendue : ${q.unite_attendue}` : ''}). Attendu : ${q.bonne_reponse}`
  };
}

/** Arbitrage sémantique Gemini uniquement sur QRC rédigée ambiguë afin d'accepter les bonnes reformulations. */
export async function evaluateQrcSemanticallyIfAmbiguous({ user, q, rawAnswer, localEval, langue = 'fr' }) {
  const rep = String(rawAnswer || '').trim();
  if (!q || q.type !== 'qrc' || rep.length < 12) return localEval;
  const negRe = /\b(ne|n'|pas|jamais|aucun|aucune|faux|non|impossible|nul)\b/i;
  const hasNegMismatch = negRe.test(rep) !== negRe.test(String(q.bonne_reponse || ''));
  if (!hasNegMismatch && (localEval.score_01 === 0 || localEval.score_01 >= 0.78 || localEval.score_01 <= 0.2)) {
    return localEval;
  }

  try {
    const iaRes = await appelerServiceIA({
      utilisateur: user,
      fonction: 'arbitrage_qrc_semantique',
      temperature: 0.15,
      roleSysteme: `Tu évalues une question à réponse courte (QRC). Accepte les synonymes, reformulations justes et équivalences mathématiques exactes, mais rejette strictement les erreurs de signe, formules fausses ou hors-sujet. Langue : ${langue}.`,
      contexte: `Énoncé : ${q.enonce}\nRéponse attendue : ${q.bonne_reponse}\nExplication : ${q.explication || ''}`,
      tache: `Réponse de l'élève : "${rep}"`,
      jsonSchema: {
        type: 'OBJECT',
        properties: {
          correct: { type: 'BOOLEAN' },
          score_01: { type: 'NUMBER' },
          feedback: { type: 'STRING' }
        },
        required: ['correct', 'score_01', 'feedback']
      },
      fallbackFn: () => localEval
    });
    if (iaRes.mode === 'gemini' && iaRes.data && typeof iaRes.data.score_01 === 'number') {
      const sc = Number(Math.max(0, Math.min(1, iaRes.data.score_01)).toFixed(2));
      return {
        correct: Boolean(iaRes.data.correct) && sc >= 0.55,
        score_01: sc,
        feedback: String(iaRes.data.feedback || localEval.feedback)
      };
    }
  } catch {
    // Repli instantané sur l'évaluation locale
  }
  return localEval;
}

/** Évalue et persiste en SQLite une tentative d'Exercice Progressif (Échelons 1 -> 5) avec zéro fausse validation. */
export async function evaluateProgressiveExercise({
  user,
  coursId,
  notionId = null,
  echelon = 1,
  enonce = '',
  critere = '',
  solutionDetaillee = '',
  reponseEleve = '',
  langue = 'fr'
}) {
  ensureBrainCollections();
  const cleanAns = String(reponseEleve || '').trim();
  if (cleanAns.length < 6) {
    throw new Error('Rédige une vraie réponse d’au moins quelques mots avant d’évaluer.');
  }

  // Contrôle anti-charabia local immédiat avant tout appel coûteux (sans pénaliser les équations/calculs concis)
  const looksScientificFormula = /([=<>≈±]|\\frac|\d+\s*(?:m|s|kg|N|J|W|V|A|Hz|mol|Pa|°C|rad))/i.test(cleanAns) && !/^(.)\1{4,}/.test(cleanAns);
  const localCheck = assessOpenAnswerLocally(`${enonce} ${critere} ${solutionDetaillee}`, cleanAns);
  let result;

  if (localCheck.note_sur_20 === 0 && !looksScientificFormula) {
    result = {
      valide: false,
      score_01: 0,
      diagnostic: 'Réponse non pertinente ou texte aléatoire détecté (aucun raisonnement lié au passage du cours).',
      prochaine_etape: 'Relis d’abord l’indice de médiation puis identifie la grandeur principale.'
    };
  } else {
    const iaRes = await appelerServiceIA({
      utilisateur: user,
      fonction: 'evaluation_exercice_progressif',
      roleSysteme: `Tu es un tuteur diagnostique exigeant et bienveillant (DARPA 4-Sigma & Feuerstein).
RÈGLES STRICTES :
1. Si la réponse est du charabia, hors-sujet ou n'adresse pas le critère, mets STRICTEMENT "valide": false et "score_sur_10": 0 à 2.
2. Sinon évalue honnêtement le raisonnement, les hypothèses et les unités (${langue}), sans emoji.`,
      contexte: `ÉNONCÉ (Échelon ${echelon}) :\n${enonce}\nCritère : ${critere}\nRéférence : ${solutionDetaillee}`,
      tache: `Réponse rédigée par l'apprenant :\n${cleanAns}`,
      jsonSchema: {
        type: 'OBJECT',
        properties: {
          valide: { type: 'BOOLEAN' },
          score_sur_10: { type: 'NUMBER' },
          diagnostic: { type: 'STRING' },
          prochaine_etape: { type: 'STRING' }
        },
        required: ['valide', 'score_sur_10', 'diagnostic', 'prochaine_etape']
      },
      fallbackFn: () => ({
        valide: localCheck.valide,
        score_sur_10: Number((localCheck.note_sur_20 / 2).toFixed(1)),
        diagnostic: localCheck.valide
          ? `Démarche cohérente : ${localCheck.diagnostic}`
          : `Démarche encore incomplète : ${localCheck.diagnostic}`,
        prochaine_etape: localCheck.valide
          ? 'Tu peux passer à l’échelon supérieur pour consolider le transfert.'
          : localCheck.prochaine_etape
      })
    });

    const d = iaRes.data || {};
    const score01 = Math.max(0, Math.min(1, Number(d.score_sur_10 ?? (d.valide ? 7 : 3)) / 10));
    result = {
      valide: Boolean(d.valide) && score01 >= 0.55,
      score_01: Number(score01.toFixed(2)),
      diagnostic: String(d.diagnostic || localCheck.diagnostic),
      prochaine_etape: String(d.prochaine_etape || localCheck.prochaine_etape)
    };
  }

  const attempt = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    utilisateur_id: user.id,
    cours_id: Number(coursId),
    notion_id: notionId ? Number(notionId) : null,
    echelon: Number(echelon) || 1,
    valide: result.valide,
    score_01: result.score_01,
    reponse_eleve: cleanAns.slice(0, 600),
    diagnostic: result.diagnostic,
    prochaine_etape: result.prochaine_etape,
    cree_le: new Date().toISOString()
  };

  store.data.exo_attempts.unshift(attempt);
  if (store.data.exo_attempts.length > 120) store.data.exo_attempts.length = 120;

  const brainRes = recordLearningEvent(user.id, {
    type: 'exercice',
    cours_id: coursId,
    notion_id: notionId,
    score_01: result.score_01,
    title: `Échelon ${echelon} : ${String(enonce).slice(0, 120)}`,
    detail: result.diagnostic,
    votre_reponse: cleanAns,
    bonne_reponse: solutionDetaillee,
    page_source: 1
  });

  const progObj = notionId
    ? store.data.progression_notions.find(p => p.utilisateur_id === user.id && p.notion_id === Number(notionId))
    : null;

  return {
    attempt,
    result,
    progression: progObj ? classifyProgression(progObj) : null,
    evt: brainRes.evt
  };
}

export function resolveErrorEntry(userId, errId) {
  ensureBrainCollections();
  const target = store.data.mes_erreurs.find(
    e => e.utilisateur_id === userId && String(e.id) === String(errId)
  );
  if (!target) return null;
  target.resolue = true;
  target.resolue_le = new Date().toISOString();

  if (target.notion_id) {
    recordLearningEvent(userId, {
      type: 'exercice',
      cours_id: target.cours_id,
      notion_id: target.notion_id,
      score_01: 0.85,
      title: `Erreur corrigée : ${target.notion_titre || ''}`,
      detail: 'Notion reprise et validée depuis le Carnet d’erreurs.',
      page_source: target.page_source || 1
    });
  } else {
    store.save();
  }
  return target;
}
