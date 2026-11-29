// Module Exercices Progressifs, Quiz Multi-Formats (QCM / QRC / Cloze) & Carnet d'Erreurs
import { store, classifyProgression } from '../db.mjs';
import { appelerServiceIA, normForMatch, tokenizeFr, evaluateCompositionLocally } from '../ia.mjs';
import { ensureBrainCollections, recordLearningEvent, assessOpenAnswerLocally } from '../brain-engine.mjs';

function pickSentenceForNotion(cours, notion, indexOffset = 0) {
  const pageObj = (cours.pages || []).find(p => p.page === (notion?.page_debut || 1))
    || cours.pages?.[indexOffset % Math.max(1, cours.pages?.length || 1)]
    || { page: 1, text: cours.texte_nettoye || '' };

  const sentences = String(pageObj.text || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map(s => s.trim().replace(/^Ñ\s*/, ''))
    .filter(s => s.length > 28 && s.length < 220 && !/^(chapitre|table des mati|sommaire|\d+\s+\d+$)/i.test(s));

  return { page: pageObj.page, sentences };
}

function buildLocalQrcQuestion(idx, n, page, sentences) {
  const target = sentences[idx % Math.max(1, sentences.length)] || n.resume || n.titre;
  const keyTokens = tokenizeFr(target).filter(w => w.length >= 4).slice(0, 5);
  const formulaHint = sentences.find(s => /[=∑Δ²∧]|cos|sin|→/i.test(s));
  const unitMatch = target.match(/\b(m\/s²|m\/s|kg|newton|joule|tesla|volt|ohm|watt|hertz|mol|kelvin|bar|pascal)\b/i);

  return {
    id: idx + 1,
    type: 'qrc',
    format_label: 'QRC • Réponse courte rédigée',
    enonce: `Explique avec tes propres mots et en 1 à 2 phrases précises le mécanisme ou la loi établie dans « ${n.titre} » (Page ${page}) en précisant les grandeurs clés${unitMatch ? ` et son unité (${unitMatch[1]})` : ''}.`,
    choix: [],
    bonne_reponse: target.slice(0, 190),
    mots_cles: keyTokens.length ? keyTokens : tokenizeFr(n.titre).slice(0, 4),
    unite_attendue: unitMatch ? unitMatch[1] : '',
    indice_1: `Repère d’abord les grandeurs impliquées dans « ${n.titre} » (Page ${page}).`,
    indice_2: formulaHint ? `Pense à la relation du cours : ${formulaHint.slice(0, 90)}` : `Relie la cause à l’effet dans le passage de la page ${page}.`,
    explication: `Réponse attendue (Page ${page}) : ${target.slice(0, 190)}`,
    notion_id: n.id || null,
    notion_titre: n.titre,
    page_source: page,
    difficulte: 2
  };
}

function buildLocalClozeQuestion(idx, n, page, sentences) {
  const sourceLine = sentences.find(s => s.length > 36 && s.length < 185) || n.resume || `${n.titre} relie les grandeurs fondamentales du chapitre.`;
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

  return {
    id: idx + 1,
    type: 'cloze',
    format_label: 'Texte à trous • Rappel exact',
    enonce: `Complète exactement l’énoncé du cours (Page ${page}) :\n« ${blanked} »`,
    choix: [],
    bonne_reponse: expectedWord,
    mots_cles: [normForMatch(expectedWord)],
    indice_1: `Le mot manquant comporte ${expectedWord.length} lettres et commence par « ${expectedWord.slice(0, 2)}… ».`,
    indice_2: `Contexte : notion « ${n.titre} » à la page ${page}.`,
    explication: `Terme exact du document (Page ${page}) : « ${expectedWord} ». Phrase complète : ${sourceLine}`,
    notion_id: n.id || null,
    notion_titre: n.titre,
    page_source: page,
    difficulte: 1
  };
}

function buildLocalQcmQuestion(idx, n, page, sentences, pool) {
  const truth = sentences[idx % Math.max(1, sentences.length)] || n.resume || `Concept clé étudié à la page ${page}.`;
  const otherNotions = pool.filter(x => x.id !== n.id);
  const d1 = otherNotions[0]?.resume
    ? `Cette propriété est valable sans aucune condition de référentiel ni conservation : ${otherNotions[0].titre}.`
    : 'La grandeur étudiée reste constante quelle que soit la sollicitation extérieure appliquée.';
  const d2 = 'La relation est toujours indépendante des unités SI, des hypothèses initiales et du signe algébrique.';
  const d3 = 'Le phénomène inverse spontanément son sens de variation sans aucun apport extérieur.';
  const bonne = truth.slice(0, 155);
  const choix = [bonne, d1.slice(0, 155), d2, d3].sort((a, b) => a.localeCompare(b));

  return {
    id: idx + 1,
    type: 'qcm',
    format_label: 'QCM • Choix diagnostique',
    enonce: `D'après le cours sur « ${n.titre} » (Page ${page}), quelle affirmation correspond exactement au document ?`,
    choix,
    bonne_reponse: bonne,
    mots_cles: [],
    indice_1: `Élimine les affirmations qui ignorent les conditions de validité ou les unités.`,
    indice_2: `Relis la définition centrale à la page ${page}.`,
    explication: `Ce point est explicitement établi à la page ${page} dans « ${n.titre} ».`,
    notion_id: n.id || null,
    notion_titre: n.titre,
    page_source: page,
    difficulte: (idx % 3) + 1
  };
}

/** Génère un quiz local rigoureux respectant le format choisi ('qcm' | 'qrc' | 'cloze' | 'mixte'). */
export function generateLocalMultiFormatQuestions(cours, notions, count = 6, format = 'qcm') {
  const pool = notions.length ? notions : [{ id: null, titre: cours.titre, resume: '', page_debut: 1 }];
  const out = [];
  const mixCycle = ['qcm', 'qrc', 'cloze'];

  for (let i = 0; i < count; i++) {
    const n = pool[i % pool.length];
    const { page, sentences } = pickSentenceForNotion(cours, n, i);
    const fmt = format === 'mixte' ? mixCycle[i % mixCycle.length] : format;

    if (fmt === 'qrc') out.push(buildLocalQrcQuestion(i, n, page, sentences));
    else if (fmt === 'cloze') out.push(buildLocalClozeQuestion(i, n, page, sentences));
    else out.push(buildLocalQcmQuestion(i, n, page, sentences, pool));
  }
  return out;
}

/** Valide et normalise les questions retournées par Gemini sans écraser QRC/Cloze. */
export function validateMultiFormatQuestions(rawQuestions, cours, notions, count, format = 'qcm') {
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

    if (type === 'qcm') {
      const uniqueChoices = [...new Set((q.choix || []).map(c => String(c).trim()).filter(Boolean))];
      const bonne = String(q.bonne_reponse).trim();
      if (uniqueChoices.length !== 4 || !uniqueChoices.includes(bonne)) continue;
      valid.push({
        id: valid.length + 1,
        type: 'qcm',
        format_label: 'QCM • Choix diagnostique',
        enonce: String(q.enonce).trim(),
        choix: uniqueChoices,
        bonne_reponse: bonne,
        mots_cles: [],
        indice_1: String(q.indice_1 || `Vérifie les hypothèses à la page ${page}.`).trim(),
        indice_2: String(q.indice_2 || `Compare chaque option à la loi du cours (Page ${page}).`).trim(),
        explication: String(q.explication || `Référence : Page ${page}.`).trim(),
        notion_id: notion?.id || null,
        notion_titre: notion?.titre || cours.titre,
        page_source: page,
        difficulte: Number(q.difficulte) || 2
      });
    } else {
      const bonne = String(q.bonne_reponse).trim();
      const kw = Array.isArray(q.mots_cles) && q.mots_cles.length
        ? q.mots_cles.map(k => normForMatch(k)).filter(Boolean)
        : tokenizeFr(bonne).slice(0, 5);
      valid.push({
        id: valid.length + 1,
        type,
        format_label: type === 'cloze' ? 'Texte à trous • Rappel exact' : 'QRC • Réponse courte rédigée',
        enonce: String(q.enonce).trim(),
        choix: [],
        bonne_reponse: bonne,
        mots_cles: kw,
        unite_attendue: String(q.unite_attendue || '').trim(),
        indice_1: String(q.indice_1 || `Repère les grandeurs et lois de « ${notion?.titre || cours.titre} » (p. ${page}).`).trim(),
        indice_2: String(q.indice_2 || `Réponse attendue liée au passage exact de la page ${page}.`).trim(),
        explication: String(q.explication || `Réponse de référence (Page ${page}) : ${bonne}`).trim(),
        notion_id: notion?.id || null,
        notion_titre: notion?.titre || cours.titre,
        page_source: page,
        difficulte: Number(q.difficulte) || (type === 'qrc' ? 2 : 1)
      });
    }
  }

  if (valid.length < count) {
    const fallback = generateLocalMultiFormatQuestions(cours, notions, count - valid.length, format);
    fallback.forEach(item => valid.push({ ...item, id: valid.length + 1 }));
  }

  return valid.slice(0, count);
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

  // QRC (Question à Réponse Courte) : anti-charabia + couverture des mots-clés scientifiques + unité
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
  const matchedKw = expectedKw.filter(k => k && normRep.includes(normForMatch(k)));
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

  // Contrôle anti-charabia local immédiat avant tout appel coûteux
  const localCheck = assessOpenAnswerLocally(`${enonce} ${critere} ${solutionDetaillee}`, cleanAns);
  let result;

  if (localCheck.note_sur_20 === 0) {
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
