// Cerveau Cognitif Central de WISE (Noyau Unifié Local & Cloud-Ready)
// Relie en boucle fermée : Étude PDF, Fiches/Dossiers, Exercices/Quiz/QRC, Composition, Carnet d'erreurs et Planning FSRS-6.

import crypto from 'node:crypto';
import {
  store,
  todayISO,
  classifyProgression,
  nextRevisionIntervalDays
} from './db.mjs';
import { evaluateCompositionLocally } from './ia.mjs';
import { reviewCardFSRS6, computeRetrievabilityFSRS6 } from './fsrs.mjs';

const SOURCE_WEIGHTS = {
  chat: 0.14,
  flashcard: 0.22,
  exercice: 0.30,
  quiz: 0.30,
  composition: 0.38
};

function addDaysISO(baseDateStr, days) {
  const d = new Date(`${baseDateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Initialise les collections du Cerveau unifié sans casser les anciennes bases SQLite. */
export function ensureBrainCollections() {
  const defaults = {
    learning_events: [],
    visual_sheets: [],
    deep_dossiers: [],
    exo_attempts: [],
    custom_schedules: {},
    semantic_cache: {},
    brain_metrics: { cache_hits: 0, cache_misses: 0, tokens_saved_est: 0 }
  };
  let changed = false;
  for (const [k, v] of Object.entries(defaults)) {
    if (store.data[k] === undefined) {
      store.data[k] = v;
      changed = true;
    }
  }
  if (!Array.isArray(store.data.examens)) {
    store.data.examens = [];
    changed = true;
  }
  if (!Array.isArray(store.data.mes_erreurs)) {
    store.data.mes_erreurs = [];
    changed = true;
  }
  if (changed) store.save();
}

/** Hash court déterministe pour le cache sémantique multi-tenant (réduction des coûts API en SaaS). */
export function buildSemanticCacheKey(namespace, parts = []) {
  const raw = [namespace, ...parts.map(p => String(p ?? ''))].join('::');
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32);
}

export function getSemanticCacheEntry(key, maxAgeMs = 7 * 86400 * 1000) {
  ensureBrainCollections();
  const entry = store.data.semantic_cache[key];
  if (!entry) {
    store.data.brain_metrics.cache_misses = (store.data.brain_metrics.cache_misses || 0) + 1;
    return null;
  }
  if (Date.now() - Number(entry.created_at || 0) > maxAgeMs) {
    delete store.data.semantic_cache[key];
    store.data.brain_metrics.cache_misses = (store.data.brain_metrics.cache_misses || 0) + 1;
    return null;
  }
  store.data.brain_metrics.cache_hits = (store.data.brain_metrics.cache_hits || 0) + 1;
  store.data.brain_metrics.tokens_saved_est = (store.data.brain_metrics.tokens_saved_est || 0) + (entry.tokens_est || 1400);
  entry.hits = (entry.hits || 0) + 1;
  store.save();
  return entry.payload;
}

export function setSemanticCacheEntry(key, payload, tokensEst = 1400) {
  ensureBrainCollections();
  const keys = Object.keys(store.data.semantic_cache);
  if (keys.length >= 90) {
    keys.sort((a, b) => (store.data.semantic_cache[a]?.created_at || 0) - (store.data.semantic_cache[b]?.created_at || 0));
    for (const oldKey of keys.slice(0, 15)) {
      delete store.data.semantic_cache[oldKey];
    }
  }
  store.data.semantic_cache[key] = {
    created_at: Date.now(),
    hits: 0,
    tokens_est: tokensEst,
    payload
  };
  store.save();
}

/** Met à jour la maîtrise d'une notion selon la source pédagogique et unifie le planning sur FSRS-6 DSR. */
export function updateNotionMasteryUnified(userId, notionId, score0to1, sourceType = 'quiz') {
  ensureBrainCollections();
  if (!notionId) return null;
  const today = todayISO();
  const clamped = Math.max(0, Math.min(1, Number(score0to1) || 0));
  const alpha = SOURCE_WEIGHTS[sourceType] ?? 0.25;

  let prog = store.data.progression_notions.find(
    p => p.utilisateur_id === userId && Number(p.notion_id) === Number(notionId)
  );
  if (!prog) {
    prog = {
      id: store.nextId('notion'),
      utilisateur_id: userId,
      notion_id: Number(notionId),
      maitrise: 0,
      nb_observations: 0,
      nb_succes_consecutifs: 0,
      nb_erreurs: 0,
      derniere_revision: today,
      prochaine_revision: today
    };
    store.data.progression_notions.push(prog);
  }

  prog.maitrise = Number(((1 - alpha) * (prog.maitrise || 0) + alpha * clamped).toFixed(4));
  prog.nb_observations = (prog.nb_observations || 0) + 1;
  prog.derniere_revision = today;

  // Unification avec FSRS-6 (Difficulty, Stability, Retrievability)
  const fsrsGrade = clamped < 0.40 ? 1 : clamped < 0.65 ? 2 : clamped < 0.88 ? 3 : 4;
  reviewCardFSRS6(prog, fsrsGrade, today);

  if (clamped >= 0.7) {
    prog.nb_succes_consecutifs = (prog.nb_succes_consecutifs || 0) + 1;
  } else if (clamped < 0.55) {
    prog.nb_succes_consecutifs = 0;
    prog.nb_erreurs = (prog.nb_erreurs || 0) + 1;
    prog.prochaine_revision = today;
  } else {
    prog.prochaine_revision = addDaysISO(today, Math.max(1, Number(prog.intervalle_jours) || 1));
  }
  return prog;
}

/** Enregistre un événement cognitif unifié et déclenche la boucle d'auto-remédiation si échec. */
export function recordLearningEvent(userId, eventData = {}) {
  ensureBrainCollections();
  const {
    type = 'exercice',
    cours_id = null,
    notion_id = null,
    score_01 = null,
    title = '',
    detail = '',
    votre_reponse = '',
    bonne_reponse = '',
    page_source = 1,
    skip_mastery = false
  } = eventData;

  const evt = {
    id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    utilisateur_id: userId,
    type,
    cours_id: cours_id ? Number(cours_id) : null,
    notion_id: notion_id ? Number(notion_id) : null,
    score_01: score_01 != null ? Number(Number(score_01).toFixed(3)) : null,
    title: String(title || '').slice(0, 140),
    detail: String(detail || '').slice(0, 260),
    page_source: Number(page_source) || 1,
    cree_le: new Date().toISOString()
  };

  store.data.learning_events.unshift(evt);
  if (store.data.learning_events.length > 220) {
    store.data.learning_events.length = 220;
  }

  let updatedProg = null;
  if (!skip_mastery && notion_id && score_01 != null) {
    updatedProg = updateNotionMasteryUnified(userId, notion_id, score_01, type);
  }

  // Boucle d'auto-remédiation sur échec réel (< 55 %) : journalise dans mes_erreurs + flashcard ciblée
  if (score_01 != null && Number(score_01) < 0.55 && title) {
    const notionObj = notion_id ? store.data.notions.find(n => Number(n.id) === Number(notion_id)) : null;
    const duplicate = store.data.mes_erreurs.find(
      e => e.utilisateur_id === userId && !e.resolue && e.enonce === title && Number(e.cours_id) === Number(cours_id)
    );
    if (!duplicate) {
      store.data.mes_erreurs.unshift({
        id: Date.now() + Math.floor(Math.random() * 1000),
        utilisateur_id: userId,
        cours_id: cours_id ? Number(cours_id) : null,
        notion_id: notion_id ? Number(notion_id) : null,
        notion_titre: notionObj?.titre || 'Notion à consolider',
        page_source: Number(page_source) || notionObj?.page_debut || 1,
        origine: type,
        enonce: String(title).slice(0, 220),
        votre_reponse: String(votre_reponse || 'Réponse insuffisante ou erronée').slice(0, 220),
        bonne_reponse: String(bonne_reponse || detail || 'Revoir le mécanisme clé et ses conditions de validité.').slice(0, 260),
        explication: String(detail || '').slice(0, 320),
        resolue: false,
        cree_le: new Date().toISOString()
      });
    }

    if (cours_id && notionObj) {
      const targetRecto = `Point bloquant (${notionObj.titre}) : ${String(title).slice(0, 120)}`;
      const existsCard = store.data.cartes.some(
        c => c.utilisateur_id === userId && c.cours_id === Number(cours_id) && c.recto === targetRecto
      );
      if (!existsCard) {
        store.data.cartes.push({
          id: store.nextId('carte'),
          utilisateur_id: userId,
          cours_id: Number(cours_id),
          notion_id: notionObj.id,
          recto: targetRecto,
          verso: String(bonne_reponse || detail || notionObj.resume).slice(0, 240),
          page_source: Number(page_source) || notionObj.page_debut || 1,
          facilite: 2.3,
          intervalle_jours: 0,
          prochaine_revision: todayISO()
        });
      }
    }
  }

  store.save();
  return { evt, updatedProg };
}

/** Évalue sémantiquement la maîtrise montrée lors d'un échange Tuteur PDF sans jamais valider une erreur par faux positif lexical. */
export function inferChatMasterySignal(userText = '', tutorReply = '') {
  const txt = String(userText || '').trim();
  if (txt.length < 12) return null;

  if (/je ne sais pas|je comprends rien|aucune id[eé]e|perdu|je bloque|aide-moi/i.test(txt)) {
    return 0.32;
  }

  // Simple question d'explication sans tentative personnelle -> neutre (pas d'inflation de maîtrise)
  const isPureQuestion = /^(?:explique|c['’]est quoi|qu['’]est[- ]ce|peux[- ]tu|comment|pourquoi|donne|r[eé]sume|fais|montre)\b/i.test(txt)
    && !/(?:je pense|ma r[eé]ponse|j['’]ai trouv[eé]|mon calcul|=)/i.test(txt);
  if (isPureQuestion) return null;

  const reply = String(tutorReply || '').trim();
  if (reply) {
    const hasCorrection = /(?:attention\s*[,!:]|inexact|erreur|c['’]est faux|ce n['’]est pas|tu confonds|pas tout [àa] fait|erreur de signe|tu as oubli[eé]|rectifions|non[, ]+en r[eé]alit[eé])/i.test(reply);
    if (hasCorrection) return 0.38;

    const hasValidation = /(?:c['’]est exact|exactement|tr[èe]s bien|bonne d[eé]marche|raisonnement juste|tout [àa] fait|tu as bien compris|bravo|bien vu|c['’]est correct)/i.test(reply);
    if (hasValidation && txt.length >= 18) return 0.82;
    return null;
  }

  // Fallback legacy si appelé sans la réponse du tuteur : exige une vraie affirmation non-interrogative argumentée
  if (!txt.endsWith('?') && txt.length >= 35 && /(?:parce que|donc|car|d['’]apr[eè]s|signifie|\bloi\b|\bprincipe\b)/i.test(txt)) {
    return 0.72;
  }
  return null;
}

/** Détecte strictement si un texte d'exercice ou de copie est du charabia clavier ou hors-sujet. */
export function assessOpenAnswerLocally(enonce, answerText) {
  const res = evaluateCompositionLocally(enonce, answerText);
  const ratio = Number((res.note_sur_20 / 20).toFixed(3));
  return {
    valide: res.note_sur_20 >= 10,
    score_01: ratio,
    note_sur_20: res.note_sur_20,
    diagnostic: res.commentaires.join(' '),
    erreurs: res.erreurs_types,
    prochaine_etape: res.conseils[0] || 'Vérifie le cours page source avant de reformuler.'
  };
}

let lastSelfCheckAt = 0;

/** Auto-diagnostic & auto-réparation silencieuse du Cerveau Central WISE (cohérence multi-modules sans intervention humaine). */
export function runBrainSelfHealthCheck({ force = false } = {}) {
  const now = Date.now();
  if (!force && now - lastSelfCheckAt < 30000) {
    return { ok: true, throttled: true, repaired_count: 0, checks: {} };
  }
  lastSelfCheckAt = now;
  ensureBrainCollections();

  let repairedCount = 0;
  const checks = {
    expired_compositions_fixed: 0,
    quiz_score_pct_backfilled: 0,
    duplicate_errors_pruned: 0,
    stale_cache_evicted: 0
  };

  for (const comp of (store.data.compositions || [])) {
    if (comp.statut === 'en_cours' && comp.fin_prevue_ms && now > Number(comp.fin_prevue_ms) + 60000) {
      comp.statut = 'a_rendre';
      checks.expired_compositions_fixed += 1;
      repairedCount += 1;
    }
  }

  for (const t of (store.data.tentatives_quiz || [])) {
    if (t.score_pct === undefined || t.score_pct === null) {
      t.score_pct = Math.round((Number(t.score_sur_20 || 0) / 20) * 100);
      checks.quiz_score_pct_backfilled += 1;
      repairedCount += 1;
    }
  }

  const seenErrs = new Set();
  const cleanErrs = [];
  for (const err of (store.data.mes_erreurs || [])) {
    if (!err.resolue) {
      const k = `${err.utilisateur_id}|${err.cours_id || 0}|${String(err.enonce || '').trim().toLowerCase()}`;
      if (seenErrs.has(k)) {
        checks.duplicate_errors_pruned += 1;
        repairedCount += 1;
        continue;
      }
      seenErrs.add(k);
    }
    cleanErrs.push(err);
  }
  if (checks.duplicate_errors_pruned > 0) {
    store.data.mes_erreurs = cleanErrs;
  }

  const cache = store.data.semantic_cache || {};
  for (const [k, entry] of Object.entries(cache)) {
    if (now - Number(entry?.created_at || 0) > 7 * 86400 * 1000) {
      delete cache[k];
      checks.stale_cache_evicted += 1;
      repairedCount += 1;
    }
  }

  if (repairedCount > 0) store.save();
  return { ok: true, repaired_count: repairedCount, checks, checked_at: new Date(now).toISOString() };
}

/** Construit un brief cognitif inter-modules concis injecté dans tous les appels Tuteur (texte, vocal, Live WS). */
export function buildCognitiveOrchestrationBrief(userId, coursId = null) {
  ensureBrainCollections();
  const today = todayISO();
  const user = (store.data.utilisateurs || []).find(u => u.id === userId) || {};
  const cours = coursId
    ? (store.data.cours || []).find(c => c.id === Number(coursId) && c.utilisateur_id === userId)
    : (store.data.cours || []).find(c => c.utilisateur_id === userId && c.statut === 'pret');

  const discipline = String(
    cours?.matiere_detectee
    || cours?.comprehension_globale?.matiere
    || (/svt|bio|cellul|g[eé]n[eé]t|svteehb|m[eé]iose/i.test(cours?.titre || '') ? 'SVT / Biologie' : '')
    || (/math|alg[eè]bre|analyse|g[eé]om/i.test(cours?.titre || '') ? 'Mathématiques' : '')
    || (/chim|organique|acide|titrage/i.test(cours?.titre || '') ? 'Chimie' : '')
    || 'Discipline du document'
  ).trim();

  const cid = cours?.id || null;
  const weakNotions = (store.data.notions || [])
    .filter(n => (!cid || n.cours_id === cid))
    .map(n => {
      const p = (store.data.progression_notions || []).find(x => x.utilisateur_id === userId && x.notion_id === n.id);
      return { titre: n.titre, page: n.page_debut, pct: Math.round(((p?.maitrise ?? 0.25) * 100)) };
    })
    .sort((a, b) => a.pct - b.pct)
    .slice(0, 3);

  const openErrors = (store.data.mes_erreurs || [])
    .filter(e => e.utilisateur_id === userId && !e.resolue && (!cid || !e.cours_id || e.cours_id === cid))
    .slice(0, 3);

  const nextExam = (store.data.examens || [])
    .filter(ex => ex.utilisateur_id === userId && ex.date_examen >= today)
    .sort((a, b) => a.date_examen.localeCompare(b.date_examen))[0];

  return [
    `[CERVEAU CENTRAL WISE — PROFIL & ORCHESTRATION ACTIVE]`,
    `Apprenant : ${user.prenom || 'Élève'} • Niveau : ${user.niveau || 'Secondaire/Supérieur'} • Pays : ${user.pays || 'Cameroun'}`,
    cours ? `Cours actif : « ${cours.titre} » (${cours.nb_pages || cours.pages?.length || '?'} pages) • Discipline exacte : ${discipline}` : `Aucun document actif`,
    `RÈGLE DISCIPLINAIRE STRICTEMENT OBLIGATOIRE : Tu es en « ${discipline} ». Adapte TOUS tes exemples, formules, et schémas \`wise-diagram\` / Tableau Blanc exclusivement à « ${discipline} » (par exemple : \`timeline_cycle\`/\`concept_map\`/\`[SCHEMA_WEB:...]\` en SVT/Biologie, \`graph_curve\`/\`geometry\` en Maths, \`process_flow\` en Chimie). N'utilise JAMAIS de schéma ou d'exemple de physique sur un autre cours sauf si l'apprenant le demande explicitement.`,
    weakNotions.length ? `Notions fragiles à consolider : ${weakNotions.map(w => `${w.titre} (p.${w.page}, ${w.pct}%)`).join(' ; ')}` : '',
    openErrors.length ? `Erreurs récentes du carnet : ${openErrors.map(e => String(e.enonce || '').slice(0, 80)).join(' | ')}` : '',
    nextExam ? `Prochain examen ciblé : ${nextExam.titre || nextExam.matiere} le ${nextExam.date_examen}` : ''
  ].filter(Boolean).join('\n');
}

/** Synthèse complète en temps réel du Cerveau WISE pour Accueil, Profil Cognitif & Planning. */
export function getBrainDashboardSnapshot(userId) {
  runBrainSelfHealthCheck();
  const today = todayISO();
  const userCours = store.data.cours.filter(c => c.utilisateur_id === userId && c.statut === 'pret');
  const coursIds = new Set(userCours.map(c => c.id));
  const userNotions = store.data.notions.filter(n => coursIds.has(n.cours_id));

  const todayMs = new Date(`${today}T00:00:00Z`).getTime();
  const notionStates = userNotions.map(n => {
    const p = store.data.progression_notions.find(x => x.utilisateur_id === userId && x.notion_id === n.id);
    const st = classifyProgression(p);
    let elapsedDays = 0;
    if (p?.last_review || p?.derniere_revision) {
      const refStr = p.last_review || p.derniere_revision;
      const refMs = new Date(`${refStr}T00:00:00Z`).getTime();
      if (Number.isFinite(refMs)) elapsedDays = Math.max(0, Math.round((todayMs - refMs) / 86400000));
    }
    const stabilityDays = p?.stability ? Number(p.stability) : (p?.nb_observations ? Math.max(0.5, Number(p.intervalle_jours) || 1) : 0);
    const retrievabilityPct = stabilityDays > 0
      ? Math.round(computeRetrievabilityFSRS6(elapsedDays, stabilityDays) * 100)
      : (p?.nb_observations ? Math.round((st.maitrise || 0) * 100) : 0);

    return {
      notion_id: n.id,
      cours_id: n.cours_id,
      titre: n.titre,
      page_debut: n.page_debut,
      maitrise_pct: Math.round((st.maitrise || 0) * 100),
      etat: st.etat,
      label: st.label,
      due: !p?.prochaine_revision || p.prochaine_revision <= today,
      nb_observations: p?.nb_observations || 0,
      stability_days: Number(stabilityDays.toFixed(2)),
      retrievability_pct: retrievabilityPct
    };
  });

  const evaluated = notionStates.filter(n => n.nb_observations > 0);
  const avgMastery = evaluated.length
    ? evaluated.reduce((s, x) => s + x.maitrise_pct, 0) / evaluated.length
    : 22;

  const openErrors = store.data.mes_erreurs.filter(e => e.utilisateur_id === userId && !e.resolue);
  const dueCards = store.data.cartes.filter(
    c => c.utilisateur_id === userId && (!c.prochaine_revision || c.prochaine_revision <= today)
  );
  const gradedComps = store.data.compositions.filter(c => c.utilisateur_id === userId && c.statut === 'corrigee');
  const lastComp = gradedComps[0] || null;
  const lastCompPct = lastComp ? (Number(lastComp.correction?.note_sur_20 || 0) / 20) * 100 : avgMastery;

  const errorPenalty = Math.min(22, openErrors.length * 4);
  const readiness = Math.max(
    5,
    Math.min(99, Math.round(avgMastery * 0.65 + lastCompPct * 0.35 - errorPenalty * 0.5))
  );

  const weakNotions = [...notionStates]
    .sort((a, b) => a.maitrise_pct - b.maitrise_pct)
    .slice(0, 5);

  const upcomingExams = store.data.examens
    .filter(ex => ex.utilisateur_id === userId && ex.date_examen >= today)
    .sort((a, b) => a.date_examen.localeCompare(b.date_examen));

  let recommendedAction = {
    view: 'etude',
    label: 'Approfondir la notion prioritaire dans Étude PDF',
    cours_id: weakNotions[0]?.cours_id || userCours[0]?.id || 1,
    notion_id: weakNotions[0]?.notion_id || null
  };
  if (openErrors.length >= 2) {
    recommendedAction = {
      view: 'exercices',
      submode: 'erreurs',
      label: `Corriger ${openErrors.length} erreur(s) bloquante(s) dans le Carnet d’erreurs`,
      cours_id: openErrors[0].cours_id || userCours[0]?.id || 1,
      notion_id: openErrors[0].notion_id || null
    };
  } else if (dueCards.length >= 4) {
    recommendedAction = {
      view: 'fiches',
      submode: 'fsrs',
      label: `Consolider ${dueCards.length} carte(s) FSRS dues aujourd'hui`,
      cours_id: dueCards[0].cours_id || userCours[0]?.id || 1,
      notion_id: dueCards[0].notion_id || null
    };
  }

  const m = store.data.brain_metrics || { cache_hits: 0, cache_misses: 0, tokens_saved_est: 0 };
  const totalLookups = (m.cache_hits || 0) + (m.cache_misses || 0);
  const hitRatePct = totalLookups > 0 ? Math.round((m.cache_hits / totalLookups) * 100) : 0;

  const fsrsSummary = {
    tracked_notions_count: evaluated.length,
    avg_retrievability_pct: evaluated.length
      ? Math.round(evaluated.reduce((s, x) => s + (x.retrievability_pct || 0), 0) / evaluated.length)
      : 0,
    avg_stability_days: evaluated.length
      ? Number((evaluated.reduce((s, x) => s + (x.stability_days || 0), 0) / evaluated.length).toFixed(1))
      : 0
  };

  return {
    readiness_score: readiness,
    evaluated_notions: evaluated.length,
    total_notions: notionStates.length,
    open_errors_count: openErrors.length,
    due_flashcards_count: dueCards.length,
    graded_compositions_count: gradedComps.length,
    weak_notions: weakNotions,
    upcoming_exams: upcomingExams.slice(0, 4),
    recent_events: store.data.learning_events.filter(e => e.utilisateur_id === userId).slice(0, 12),
    recommended_action: recommendedAction,
    fsrs_summary: fsrsSummary,
    cache_stats: {
      entries: Object.keys(store.data.semantic_cache || {}).length,
      hits: m.cache_hits || 0,
      hit_rate_pct: hitRatePct,
      tokens_saved_est: m.tokens_saved_est || 0
    }
  };
}
