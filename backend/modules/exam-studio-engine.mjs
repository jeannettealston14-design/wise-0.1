// Moteur Studio Épreuves Normées (APC MINESEC/OBC, MINEDUB, GCE, Université LMD Bloom, Domaines Libres)
// Inclut : ciblage anti-sommaire, validateur/gatekeeper 20/20, recherche d'annales réelles en ligne, import URL sécurisé et corrigé "Tableau Humain" ultra-détaillé.

import dns from 'node:dns/promises';
import net from 'node:net';
import { store } from '../db.mjs';
import { appelerServiceIA, classifyPageRole, normForMatch } from '../ia.mjs';
import { findExamPrototype, resolveCountryExamContext } from '../epreuves-officielles.mjs';
import {
  ensureBrainCollections,
  buildSemanticCacheKey,
  getSemanticCacheEntry,
  setSemanticCacheEntry
} from '../brain-engine.mjs';

function isTocTextStrict(text) {
  const raw = String(text || '');
  const norm = normForMatch(raw);
  if (/(?:\.\s*){4,}\d{1,3}\b/.test(raw)) return true;
  if (/\b(?:table des matieres|sommaire|table of contents)\b/.test(norm.slice(0, 320))) return true;
  return false;
}

function safeParseDiagramSpec(rawType, rawTitle, rawLegend, rawConfigJson) {
  const allowed = new Set([
    'vectors_forces', 'circuit', 'graph_curve', 'geometry', 'process_flow', 'concept_map',
    'comparison_matrix', 'timeline_cycle', 'formula_triangle', 'motion_trajectory', 'scene_canvas'
  ]);
  const type = allowed.has(String(rawType || '').trim()) ? String(rawType).trim() : null;
  if (!type) return null;

  let config = {};
  if (rawConfigJson && typeof rawConfigJson === 'string') {
    try {
      const parsed = JSON.parse(rawConfigJson);
      if (parsed && typeof parsed === 'object') config = parsed;
    } catch {
      config = {};
    }
  } else if (rawConfigJson && typeof rawConfigJson === 'object') {
    config = rawConfigJson;
  }

  return {
    type,
    titre: String(rawTitle || 'Schéma scientifique annoté').trim().slice(0, 110),
    legende: String(rawLegend || '').trim().slice(0, 220),
    config
  };
}

/** Sélectionne uniquement de vraies pages de cours/exercices en excluant 100 % du sommaire (toc). */
export function selectCompliantCourseContext({ userId, cours, notionIds = [], modeCiblage = 'faibles' }) {
  ensureBrainCollections();
  const pages = Array.isArray(cours?.pages) ? cours.pages : [];
  const allNotions = store.data.notions.filter(n => Number(n.cours_id) === Number(cours?.id));

  const roleByPage = new Map();
  const excludedTocPages = [];
  for (const p of pages) {
    const pNum = Number(p.page);
    const role = isTocTextStrict(p.text) ? 'toc' : classifyPageRole(p.text, pNum);
    roleByPage.set(pNum, role);
    if (role === 'toc') excludedTocPages.push(pNum);
  }

  const lessonPages = pages.filter(p => roleByPage.get(Number(p.page)) === 'lesson');
  const usablePages = lessonPages.length
    ? lessonPages
    : pages.filter(p => roleByPage.get(Number(p.page)) !== 'toc');

  const usablePageSet = new Set(usablePages.map(p => Number(p.page)));

  // Score de fragilité par notion basé sur maîtrise Cerveau + erreurs ouvertes
  const scoreWeakness = notion => {
    const prog = store.data.progression_notions.find(
      pr => pr.utilisateur_id === userId && Number(pr.notion_id) === Number(notion.id)
    );
    const errCount = store.data.mes_erreurs.filter(
      e => e.utilisateur_id === userId && !e.resolue && Number(e.notion_id) === Number(notion.id)
    ).length;
    const mastery = prog ? Number(prog.maitrise || 0) : 0.25;
    return mastery - Math.min(0.45, errCount * 0.15);
  };

  // Garde les notions qui couvrent au moins 1 page non-TOC
  const cleanNotions = allNotions.filter(n => {
    if (isTocTextStrict(n.titre) || isTocTextStrict(n.resume)) return false;
    const start = Number(n.page_debut || 1);
    const end = Math.max(start, Number(n.page_fin || start));
    for (let p = start; p <= end; p += 1) {
      if (usablePageSet.has(p)) return true;
    }
    return false;
  });

  const explicitIds = Array.isArray(notionIds) ? notionIds.map(Number).filter(Boolean) : [];
  let chosenNotions = [];

  if (modeCiblage === 'chapitres' && explicitIds.length) {
    chosenNotions = cleanNotions.filter(n => explicitIds.includes(Number(n.id)));
  } else if (modeCiblage === 'faibles' && cleanNotions.length) {
    chosenNotions = [...cleanNotions].sort((a, b) => scoreWeakness(a) - scoreWeakness(b)).slice(0, 4);
  } else if (cleanNotions.length) {
    const step = Math.max(1, Math.floor(cleanNotions.length / 4));
    for (let i = 0; i < cleanNotions.length && chosenNotions.length < 4; i += step) {
      chosenNotions.push(cleanNotions[i]);
    }
  }

  let selectedPages = [];
  if (chosenNotions.length && modeCiblage !== 'tout') {
    const seenP = new Set();
    for (const n of chosenNotions) {
      const start = Number(n.page_debut || 1);
      const end = Math.min(Number(n.page_fin || start), start + 4);
      for (const p of usablePages) {
        const pNum = Number(p.page);
        if (pNum >= start && pNum <= end && !seenP.has(pNum)) {
          seenP.add(pNum);
          selectedPages.push(p);
        }
      }
    }
  }

  if (selectedPages.length < 3 && usablePages.length) {
    const seenP = new Set(selectedPages.map(p => Number(p.page)));
    const stride = Math.max(1, Math.floor(usablePages.length / 6));
    for (let i = 0; i < usablePages.length && selectedPages.length < 6; i += stride) {
      const p = usablePages[i];
      if (!seenP.has(Number(p.page))) {
        seenP.add(Number(p.page));
        selectedPages.push(p);
      }
    }
  }

  const sliceText = selectedPages
    .slice(0, 8)
    .map(p => `[Page PDF ${p.page}]\n${String(p.text || '').trim()}`)
    .join('\n\n')
    .slice(0, 28000);

  return {
    chosenNotions,
    selectedPages,
    sliceText,
    excludedTocPages
  };
}

/** Audite mathématiquement et structurellement la conformité d'une épreuve avant livraison. */
export function validateExamCompliance(examObj = {}, proto = null) {
  const targetProto = proto || findExamPrototype(examObj.prototype_id);
  const fullText = String(examObj.enonce_complet || examObj.enonce || '').trim();
  const normFull = normForMatch(fullText);
  const sections = Array.isArray(examObj.sections) ? examObj.sections : [];

  const verifications = [];
  const blocages = [];

  // 1) Blocs structurels obligatoires du référentiel
  const reqKeywords = Array.isArray(targetProto.sections_obligatoires) ? targetProto.sections_obligatoires : [];
  const missingKeywords = reqKeywords.filter(kw => !normFull.includes(normForMatch(kw)));
  const okSections = missingKeywords.length === 0;
  verifications.push({
    label: `Structure officielle (${targetProto.code_officiel})`,
    ok: okSections,
    detail: okSections
      ? 'Toutes les parties réglementaires sont présentes.'
      : `Éléments manquants : ${missingKeywords.join(', ')}`
  });
  if (!okSections) {
    blocages.push(`Il manque des sections officielles obligatoires (${missingKeywords.join(', ')}).`);
  }

  // 2) Calcul et contrôle du barème total sur 20 (ou 40 OBC ramené /20)
  let totalPoints = 0;
  if (sections.length) {
    totalPoints = sections.reduce((sum, sec) => sum + (Number(sec.points_partie) || 0), 0);
  }
  if (totalPoints === 0 && Array.isArray(examObj.bareme_detaille)) {
    for (const line of examObj.bareme_detaille) {
      const m = String(line).match(/(\d+(?:[.,]\d+)?)\s*(?:pts?|points?|marks?)/i);
      if (m) totalPoints += Number(m[1].replace(',', '.'));
    }
  }
  if (totalPoints === 0) {
    const partHeaderMatches = [...fullText.matchAll(/(?:PARTIE|VOLET|PAPER|SECTION)\s+[A-Z0-9][^(\n]{0,60}\((\d+(?:[.,]\d+)?)\s*(?:pts?|points?|marks?)\)/gi)];
    for (const m of partHeaderMatches) {
      totalPoints += Number(m[1].replace(',', '.'));
    }
  }
  totalPoints = Number(totalPoints.toFixed(2));
  const okBareme20 = (totalPoints >= 19.5 && totalPoints <= 20.5) || (totalPoints >= 39 && totalPoints <= 41);
  verifications.push({
    label: 'Somme exacte du barème (20/20)',
    ok: okBareme20,
    detail: totalPoints > 0 ? `Total détecté : ${totalPoints} pts` : 'Aucun total de points exploitable détecté'
  });
  if (!okBareme20) {
    blocages.push(`La somme des points détectée vaut ${totalPoints} au lieu de 20 points exacts.`);
  }

  // 3) Zéro contamination par sommaire / table des matières
  const hasTocPollution = /(?:table des mati[eè]res|\bsommaire\b|(?:\.\s*){4,}\d+)/i.test(fullText);
  verifications.push({
    label: 'Exclusion stricte du sommaire PDF',
    ok: !hasTocPollution,
    detail: hasTocPollution ? 'Contamination détectée (table des matières / points de conduite).' : 'Ancrage exclusif sur les pages de cours.'
  });
  if (hasTocPollution) {
    blocages.push('Le sujet contient des fragments de sommaire / table des matières.');
  }

  // 4) Zéro question générique paresseuse / remplissage
  const hasLazyFiller = /explique le principe fondamental mobilis[eé]|résous une application concrète en justifiant les étapes/i.test(fullText);
  verifications.push({
    label: 'Absence de questions génériques creuses',
    ok: !hasLazyFiller,
    detail: hasLazyFiller ? 'Formulations génériques détectées.' : 'Consignes disciplinaires précises.'
  });
  if (hasLazyFiller) {
    blocages.push('Des consignes génériques non contextualisées subsistent.');
  }

  // 5) Pondérations explicites question par question + profondeur réaliste
  const pointMentions = (fullText.match(/\d+(?:[.,]\d+)?\s*(?:pts?|points?|marks?)/gi) || []).length;
  const okDepth = fullText.length >= 420 && pointMentions >= 3;
  verifications.push({
    label: 'Barème détaillé par question & complétude',
    ok: okDepth,
    detail: `${fullText.length} caractères • ${pointMentions} pondération(s) explicite(s).`
  });
  if (!okDepth) {
    blocages.push('Énoncé trop court ou pondérations par question insuffisantes (< 3).');
  }

  const passedCount = verifications.filter(v => v.ok).length;
  const score_conformite = Math.round((passedCount / verifications.length) * 100);
  const conforme = blocages.length === 0 && score_conformite >= 80;

  return {
    conforme,
    score_conformite,
    total_points_detecte: totalPoints,
    verifications,
    blocages
  };
}

function buildSectionPointsSuggestion(proto) {
  return proto.structure_officielle.map(s => {
    const m = s.partie.match(/(\d+(?:[.,]\d+)?)\s*(?:pts?|points?|marks?)/i);
    return { partie: s.partie, points: m ? Number(m[1].replace(',', '.')) : 10, detail: s.detail };
  });
}

function buildOfflineCompliantExam({ cours, proto, chosenNotions, selectedPages, classeNiveau, excludedTocPages }) {
  const parts = buildSectionPointsSuggestion(proto);
  const lessonSnippets = selectedPages.slice(0, 4).map(p => ({
    page: p.page,
    lines: String(p.text || '')
      .split(/\n+/)
      .map(l => l.trim())
      .filter(l => l.length > 24 && !isTocTextStrict(l) && !/^(page|chapitre)\s+\d+/i.test(l))
      .slice(0, 4)
  }));

  const notionNames = chosenNotions.map(n => n.titre).slice(0, 3);
  const levelLabel = classeNiveau ? `${classeNiveau} • ` : '';
  const bodySections = [];
  const baremeDetaille = [];

  parts.forEach((p, idx) => {
    const snippetBlock = lessonSnippets[idx % Math.max(1, lessonSnippets.length)];
    const refText = snippetBlock?.lines?.join(' ') || `Notions ciblées : ${notionNames.join(', ') || cours.titre}`;
    const refPage = snippetBlock?.page || 1;
    const isCompPart = /competenc|integration|cas|section c|paper 2/i.test(p.partie);

    if (idx === 0 && !isCompPart) {
      const q1 = Number((p.points * 0.4).toFixed(1));
      const q2 = Number((p.points - q1).toFixed(1));
      bodySections.push({
        titre_partie: p.partie,
        points_partie: p.points,
        contenu:
          `Exercice 1 — Vérification des savoirs (${q1} pts)\n` +
          `Appuie-toi sur les notions clés étudiées dans « ${notionNames[0] || cours.titre} » (Page PDF ${refPage}).\n` +
          `1. Définis rigoureusement les grandeurs principales et précise leurs unités SI. (${Number((q1 / 2).toFixed(1))} pts)\n` +
          `2. Énonce la loi ou le théorème central du passage : « ${refText.slice(0, 170)}… » et précise ses conditions d’application. (${Number((q1 / 2).toFixed(1))} pts)\n\n` +
          `Exercice 2 — Application directe (${q2} pts)\n` +
          `Considérons un système étudié dans le cadre du chapitre « ${notionNames[1] || notionNames[0] || cours.titre} ».\n` +
          `1. Écris l’expression littérale liant les grandeurs caractéristiques. (${Number((q2 * 0.4).toFixed(1))} pts)\n` +
          `2. Effectue le calcul complet en détaillant les conversions et encadre le résultat avec son unité. (${Number((q2 * 0.6).toFixed(1))} pts)`
      });
      baremeDetaille.push(`${p.partie} — Ex 1 & Ex 2 : ${p.points} pts`);
    } else if (isCompPart) {
      const tPts = Number((p.points / 3).toFixed(2));
      bodySections.push({
        titre_partie: p.partie,
        points_partie: p.points,
        contenu:
          `Situation-problème contextualisée (Page PDF de référence : ${refPage})\n` +
          `Contexte réel : Dans le cadre d’un projet technique s’appuyant sur « ${notionNames.join(' / ') || cours.titre} », on souhaite vérifier la conformité d’un dispositif à partir des lois du cours (« ${refText.slice(0, 160)}… »).\n` +
          `Note : mode hors-ligne actif — reconnecte Gemini pour générer automatiquement un jeu de données numériques complet sur mesure.\n\n` +
          `Tâche 1 : Modélise la situation en identifiant la loi adaptée et les grandeurs utiles. (${tPts} pts)\n` +
          `Tâche 2 : Mène la résolution méthodique étape par étape en justifiant chaque équation. (${tPts} pts)\n` +
          `Tâche 3 : Critique le résultat obtenu (cohérence, ordres de grandeur, limites) et formule une conclusion pratique. (${Number((p.points - 2 * tPts).toFixed(2))} pts)\n` +
          `Critères d’évaluation : Pertinence • Utilisation correcte des outils • Cohérence.`
      });
      baremeDetaille.push(`${p.partie} — Situation-problème (3 tâches) : ${p.points} pts`);
    } else {
      bodySections.push({
        titre_partie: p.partie,
        points_partie: p.points,
        contenu:
          `Questions d’approfondissement et de rigueur (${p.points} pts)\n` +
          `1. Compare les paramètres clés du chapitre « ${notionNames[idx % Math.max(1, notionNames.length)] || cours.titre} » et vérifie l’homogénéité. (${p.points} pts)`
      });
      baremeDetaille.push(`${p.partie} : ${p.points} pts`);
    }
  });

  const enonceComplet = [
    `${proto.en_tete_modele || proto.titre}`,
    `${levelLabel}Document source : ${cours.titre} (Pages leçon : ${selectedPages.map(p => p.page).join(', ') || 1} — Sommaire exclu : ${excludedTocPages.length} page(s))`,
    '',
    ...bodySections.map(s => `${s.titre_partie}\n${s.contenu}`)
  ].join('\n\n');

  return {
    entete_officiel: proto.en_tete_modele,
    titre: `${proto.code_officiel} — ${levelLabel}${cours.titre}`.slice(0, 140),
    duree_minutes: proto.duree_recommandee_min,
    sections: bodySections,
    bareme_detaille: baremeDetaille,
    schema_diagram: null,
    enonce_complet: enonceComplet
  };
}

/** Génère une épreuve normée (APC Sciences/Maths, MINEDUB, GCE, LMD, Domaine libre), l'audite et la répare automatiquement si non conforme. */
export async function generateCompliantExam({
  user,
  cours,
  prototypeId = 'proto_minesec_apc_sciences',
  notionIds = [],
  modeCiblage = 'faibles',
  classeNiveau = '',
  pays = '',
  langue = 'fr'
}) {
  const proto = findExamPrototype(prototypeId);
  const countryCtx = resolveCountryExamContext(pays || user?.pays || 'Cameroun');
  const { chosenNotions, selectedPages, sliceText, excludedTocPages } = selectCompliantCourseContext({
    userId: user.id,
    cours,
    notionIds,
    modeCiblage
  });

  const protoGuide = proto.structure_officielle.map(s => `- ${s.partie} : ${s.detail}`).join('\n');
  const rulesList = (proto.regles_redaction || []).map((r, i) => `${i + 1}. ${r}`).join('\n');

  const examSchema = {
    type: 'OBJECT',
    properties: {
      entete_officiel: { type: 'STRING' },
      titre: { type: 'STRING' },
      duree_minutes: { type: 'INTEGER' },
      sections: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            titre_partie: { type: 'STRING' },
            points_partie: { type: 'NUMBER' },
            contenu: { type: 'STRING' }
          },
          required: ['titre_partie', 'points_partie', 'contenu']
        }
      },
      bareme_detaille: { type: 'ARRAY', items: { type: 'STRING' } },
      schema_type: { type: 'STRING' },
      schema_titre: { type: 'STRING' },
      schema_legende: { type: 'STRING' },
      schema_config_json: { type: 'STRING' },
      enonce_complet: { type: 'STRING' }
    },
    required: ['entete_officiel', 'titre', 'duree_minutes', 'sections', 'bareme_detaille', 'enonce_complet']
  };

  const baseRole = `Tu es président de jury et inspecteur pédagogique officiel (${countryCtx.pays} : ${countryCtx.ministere_principal} | Norme : ${proto.ministere}).
TA MISSION : Rédiger une VRAIE épreuve d'examen 100 % conforme aux standards du programme officiel de ${countryCtx.pays} (${countryCtx.approche_pedagogique}), directement utilisable par un enseignant en classe — JAMAIS une suite floue de questions génériques.
EXIGENCES NON NÉGOCIABLES :
${rulesList}
- La somme des \`points_partie\` dans \`sections\` doit valoir STRICTEMENT ${proto.total_points || 20} points.
- \`sections[].titre_partie\` et \`enonce_complet\` doivent reprendre EXACTEMENT les intitulés officiels requis (${(proto.sections_obligatoires || []).join(', ')}).
- Fais apparaître un barème précis par question ex: (1,5 pt), (2 pts).
- Toutes les données numériques, constantes, réactions, courbes ou documents d'appui doivent être COMPLETS afin que l'élève puisse résoudre chaque question de bout en bout.
- Formules propres en LaTeX ($...$ ou $$...$$). ZÉRO emoji. Ne recopie jamais un sommaire.
- Si un schéma d'énoncé aide (forces, circuit, repère géométrique, graphe, comparaison, cycle, triangle de formule), renseigne \`schema_type\` parmi [vectors_forces, circuit, graph_curve, geometry, process_flow, comparison_matrix, timeline_cycle, formula_triangle] et \`schema_config_json\` (JSON valide compact ancré sur les grandeurs EXACTES de l'énoncé). Sinon laisse vide.`;

  const baseTask = `Pays / Système éducatif : ${countryCtx.pays} (${countryCtx.examens_nationaux})
Norme cible : ${proto.titre} (${proto.code_officiel}, ${proto.duree_recommandee_min} min)
En-tête attendu : ${proto.en_tete_modele}
Niveau / Classe / Filière : ${classeNiveau || user.niveau || proto.cycle}
Matière : ${cours.matiere_detectee || 'Disciplinaire'}
Notions ciblées (pages de leçon réelles, sommaire exclu) : ${chosenNotions.map(n => `${n.titre} (p.${n.page_debut})`).join(', ') || cours.titre}

STRUCTURE OFFICIELLE OBLIGATOIRE :
${protoGuide}

Langue impérative de rédaction : ${langue}.`;

  let iaRes = await appelerServiceIA({
    utilisateur: user,
    fonction: 'generation_epreuve_normee',
    roleSysteme: baseRole,
    contexte: sliceText || cours.texte_nettoye.slice(0, 22000),
    tache: baseTask,
    temperature: 0.25,
    jsonSchema: examSchema,
    fallbackFn: () => buildOfflineCompliantExam({ cours, proto, chosenNotions, selectedPages, classeNiveau, excludedTocPages })
  });

  let payload = iaRes.data || {};
  let audit = validateExamCompliance({ ...payload, prototype_id: proto.id }, proto);

  // Passe automatique d'auto-réparation si le modèle en ligne a oublié une partie officielle ou mal sommé /20
  if (iaRes.mode === 'gemini' && (!audit.conforme || audit.score_conformite < 80)) {
    try {
      const repairRes = await appelerServiceIA({
        utilisateur: user,
        fonction: 'reparation_conformite_epreuve',
        roleSysteme: baseRole,
        contexte: sliceText || cours.texte_nettoye.slice(0, 18000),
        tache: `CORRECTION OBLIGATOIRE DE NON-CONFORMITÉ sur ce brouillon d'épreuve :\nBlocages détectés : ${audit.blocages.join(' | ')}\nBrouillon actuel :\n${String(payload.enonce_complet || '').slice(0, 7000)}\n\n${baseTask}\nCorrige immédiatement TOUS les blocages pour obtenir 100 % de conformité et un total exact de ${proto.total_points || 20} points.`,
        temperature: 0.18,
        jsonSchema: examSchema
      });
      if (repairRes?.data?.enonce_complet) {
        const repairedAudit = validateExamCompliance({ ...repairRes.data, prototype_id: proto.id }, proto);
        if (repairedAudit.score_conformite >= audit.score_conformite) {
          payload = repairRes.data;
          audit = repairedAudit;
          iaRes = repairRes;
        }
      }
    } catch {
      // Conserve le meilleur résultat disponible si la passe de réparation échoue
    }
  }

  const schemaDiagram = safeParseDiagramSpec(
    payload.schema_type,
    payload.schema_titre,
    payload.schema_legende,
    payload.schema_config_json
  );

  const ep = {
    id: store.nextId('epreuve'),
    utilisateur_id: user.id,
    cours_id: cours.id,
    prototype_id: proto.id,
    norme_code: proto.code_officiel,
    niveau_cible: classeNiveau || user.niveau || '',
    matiere: cours.matiere_detectee || 'Cours',
    titre: String(payload.titre || proto.titre).slice(0, 140),
    entete_officiel: String(payload.entete_officiel || proto.en_tete_modele || '').slice(0, 260),
    annee: String(new Date().getFullYear()),
    origine: 'ia_normee_depuis_cours',
    confiance: iaRes.mode === 'gemini'
      ? `Sujet normé ${proto.code_officiel} (${audit.score_conformite}% conforme au cahier des charges)`
      : `Squelette normé local ${proto.code_officiel} (hors connexion Gemini — re-génère en ligne pour sujet complet)`,
    notions_couvertes: chosenNotions.map(n => n.id),
    pages_sources: selectedPages.map(p => Number(p.page)),
    excluded_toc_pages: excludedTocPages,
    duree_recommandee_min: Number(payload.duree_minutes) || proto.duree_recommandee_min,
    sections: Array.isArray(payload.sections) ? payload.sections : [],
    bareme_detaille: Array.isArray(payload.bareme_detaille) ? payload.bareme_detaille : [],
    schema_diagram: schemaDiagram,
    audit_conformite: audit,
    enonce: String(payload.enonce_complet || '').trim(),
    mode_ia: iaRes.mode,
    cree_le: new Date().toISOString()
  };

  store.data.epreuves.unshift(ep);
  store.save();

  return { epreuve: ep, prototype: proto, audit, mode_ia: iaRes.mode };
}

/** Recherche PRIORITAIRE de vraies épreuves officielles vérifiées en ligne selon le pays choisi (institutions nationales, Google / Google Scholar / archives officielles). */
export async function searchOnlineRealExams({
  user,
  matiere = 'Physique',
  niveau = 'Terminale C/D',
  theme = '',
  norme = '',
  pays = '',
  langue = 'fr'
}) {
  const countryCtx = resolveCountryExamContext(pays || user?.pays || 'Cameroun');
  const normLabel = norme || countryCtx.approche_pedagogique;

  const iaRes = await appelerServiceIA({
    utilisateur: user,
    fonction: 'recherche_annales_en_ligne',
    useWebSearch: true,
    requireWebSearch: true,
    temperature: 0.15,
    roleSysteme: `Tu es un archiviste académique officiel (${countryCtx.pays} : ${countryCtx.ministere_principal}) connecté au web via Google Search.
MISSION PRIORITAIRE ABSOLUE : Rechercher d'abord de VRAIES épreuves officielles, examens blancs, devoirs séquentiels et concours publiés à la fois sur les portails officiels ET sur les dépôts communautaires/pédagogiques indépendants reconnus (${countryCtx.sites_annales_recommandes}, micro-portails d'enseignants, fascicules partagés, Scribd, archives universitaires, Google Scholar) ainsi que tout site équivalent du pays demandé.
RÈGLES STRICTES :
1. NE FABRIQUE PAS un faux exercice généré si on te demande une épreuve officielle : cherche en ligne une VRAIE épreuve / annale / devoir séquentiel / concours (${countryCtx.examens_nationaux}) sur ces portails nationaux ou micro-sites spécialisés du pays, et restitue son énoncé EXACT et fidèle tel qu'il figure sur l'annale (\`est_officielle_verifiee: true\`).
2. Si des corrigés, éléments de réponse, barèmes ou consignes de méthodologie APC (Évaluation des Ressources + Compétences / Situation-problème) sont disponibles sur la source, extrais-les fidèlement dans \`corrige_pro_apercu\` et \`methodologie_apc\`.
3. Si tu ne trouves AUCUNE véritable épreuve vérifiable sur ce thème précis dans ${countryCtx.pays}, retourne une liste \`epreuves_en_ligne\` VIDE (\`[]\`) et mets \`aucune_officielle_trouvee: true\` — l'outil basculera alors explicitement vers son générateur conforme de secours.
4. Quand une vraie épreuve est trouvée, remplis : \`titre\`, \`type_epreuve\` (officielle/sequentielle/concours), \`source_nom\` (institution/site), \`annee_session\`, \`niveau\`, \`pays\`, \`methodologie_apc\`, \`corrige_pro_apercu\`, \`lien_source\` (UNIQUEMENT l'URL exacte retournée par Google Search, sinon ""), et \`enonce_complet\` structuré avec formules LaTeX propres ($...$). Zéro emoji. Langue : ${langue}.`,
    contexte: `Système national cible : ${countryCtx.pays}
Institutions : ${countryCtx.ministere_principal}
Examens & concours : ${countryCtx.examens_nationaux}
Sources prioritaires : ${countryCtx.sites_annales_recommandes}`,
    tache: `Recherche jusqu'à 3 VRAIES épreuves / annales / devoirs séquentiels / concours en ligne (${countryCtx.pays}) pour :
- Matière : ${matiere}
- Niveau / Examen : ${niveau}
- Cadre / Norme : ${normLabel}
- Notion / Chapitre / Thème ciblé : ${theme || 'Programme officiel complet'}
Restitue les énoncés officiels exacts trouvés sans inventer de lien.`,
    jsonSchema: {
      type: 'OBJECT',
      properties: {
        aucune_officielle_trouvee: { type: 'BOOLEAN' },
        epreuves_en_ligne: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              titre: { type: 'STRING' },
              type_epreuve: { type: 'STRING' },
              source_nom: { type: 'STRING' },
              annee_session: { type: 'STRING' },
              pays: { type: 'STRING' },
              niveau: { type: 'STRING' },
              norme: { type: 'STRING' },
              est_officielle_verifiee: { type: 'BOOLEAN' },
              lien_source: { type: 'STRING' },
              duree_minutes: { type: 'INTEGER' },
              methodologie_apc: { type: 'STRING' },
              resume: { type: 'STRING' },
              corrige_pro_apercu: { type: 'STRING' },
              enonce_complet: { type: 'STRING' }
            },
            required: ['titre', 'source_nom', 'annee_session', 'enonce_complet']
          }
        }
      },
      required: ['epreuves_en_ligne']
    },
    fallbackFn: () => ({
      aucune_officielle_trouvee: true,
      epreuves_en_ligne: []
    })
  });

  const webLinks = Array.isArray(iaRes.sourcesWeb) ? iaRes.sourcesWeb : [];
  const rawList = Array.isArray(iaRes.data?.epreuves_en_ligne) ? iaRes.data.epreuves_en_ligne : [];
  const epreuvesEnLigne = rawList
    .filter(item => String(item?.enonce_complet || '').trim().length >= 80)
    .map(item => {
      const claimedUrl = String(item.lien_source || '').trim();
      const verifiedMatch = webLinks.find(w => w.lien === claimedUrl)?.lien || '';
      return {
        titre: String(item.titre || `Annale officielle ${matiere}`).slice(0, 140),
        type_epreuve: String(item.type_epreuve || 'officielle').slice(0, 40),
        source_nom: String(item.source_nom || countryCtx.ministere_principal).slice(0, 90),
        annee_session: String(item.annee_session || 'Session officielle').slice(0, 40),
        pays: String(item.pays || countryCtx.pays).slice(0, 50),
        niveau: String(item.niveau || niveau).slice(0, 60),
        norme: String(item.norme || normLabel).slice(0, 60),
        est_officielle_verifiee: Boolean(webLinks.length > 0 && verifiedMatch && item.est_officielle_verifiee !== false),
        lien_source: verifiedMatch,
        duree_minutes: Number(item.duree_minutes) || 180,
        methodologie_apc: String(item.methodologie_apc || '').slice(0, 320),
        resume: String(item.resume || '').slice(0, 280),
        corrige_pro_apercu: String(item.corrige_pro_apercu || '').slice(0, 360),
        enonce_complet: String(item.enonce_complet || '').trim()
      };
    });

  const officialFound = webLinks.length > 0 && epreuvesEnLigne.some(e => e.est_officielle_verifiee) && !iaRes.data?.aucune_officielle_trouvee;

  return {
    epreuves_en_ligne: epreuvesEnLigne,
    sources_web: webLinks,
    pays_context: countryCtx,
    official_found: officialFound,
    fallback_recommended: !officialFound,
    mode_ia: iaRes.mode
  };
}

export function isBlockedPrivateIp(rawIp) {
  const ip = String(rawIp || '').replace(/^\[|\]$/g, '').split('%')[0].trim().toLowerCase();
  if (!ip) return true;
  if (ip.startsWith('::ffff:')) {
    const v4 = ip.slice(7);
    if (net.isIPv4(v4)) return isBlockedPrivateIp(v4);
    return true;
  }
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    return ip === '::' || ip === '::1' || /^(fc|fd|fe[89ab]|ff)/.test(ip);
  }
  return true;
}

async function assertSafeExternalUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('URL invalide. Utilise un lien complet https://...');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Protocole non autorisé (uniquement http ou https).');
  }
  const hostBare = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostBare || hostBare === 'localhost' || hostBare.endsWith('.local') || hostBare.endsWith('.internal')) {
    throw new Error('Hôte local interdit par sécurité.');
  }
  if (net.isIP(hostBare) && isBlockedPrivateIp(hostBare)) {
    throw new Error('Adresse IP privée interdite.');
  }
  const resolved = await dns.lookup(hostBare, { all: true }).catch(() => []);
  if (!resolved.length) {
    throw new Error('Résolution DNS impossible pour ce lien.');
  }
  if (resolved.some(r => isBlockedPrivateIp(r.address))) {
    throw new Error('Résolution DNS vers adresse privée interdite.');
  }
  return parsed;
}

/** Importe le texte d'une épreuve depuis une URL publique (avec garde-fou anti-SSRF strict sur redirections & flux). */
export async function importExamFromUrl({ url }) {
  let currentUrl = await assertSafeExternalUrl(url);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    let resp = null;
    for (let hop = 0; hop < 4; hop += 1) {
      resp = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: { 'User-Agent': 'WISE-Study-Importer/1.0' },
        signal: controller.signal
      });
      if ([301, 302, 303, 307, 308].includes(resp.status)) {
        const loc = resp.headers.get('location');
        if (!loc) throw new Error('Redirection invalide.');
        currentUrl = await assertSafeExternalUrl(new URL(loc, currentUrl).toString());
        continue;
      }
      break;
    }
    clearTimeout(timeout);
    if (!resp || !resp.ok) {
      throw new Error(`Impossible d'accéder au lien (HTTP ${resp?.status || 0}).`);
    }
    const ct = String(resp.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('application/pdf') || /\.pdf(?:$|\?)/i.test(currentUrl.toString())) {
      return {
        needs_pdf_upload: true,
        erreur: 'Ce lien pointe vers un fichier PDF binaire : télécharge-le sur ton appareil puis importe-le via le bouton « Envoyer mon épreuve (PDF / Photo) ».'
      };
    }

    const maxBytes = 4 * 1024 * 1024;
    const chunks = [];
    let totalBytes = 0;
    if (resp.body && typeof resp.body.getReader === 'function') {
      const reader = resp.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error('Page trop volumineuse (> 4 Mo).');
        }
        chunks.push(Buffer.from(value));
      }
    } else {
      const ab = await resp.arrayBuffer();
      if (ab.byteLength > maxBytes) throw new Error('Page trop volumineuse (> 4 Mo).');
      chunks.push(Buffer.from(ab));
    }
    const htmlOrText = Buffer.concat(chunks).toString('utf8');
    const titleMatch = htmlOrText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const cleaned = htmlOrText
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, '\n')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();

    if (cleaned.length < 80) {
      throw new Error('Page vide ou protégée : copie-colle directement le texte de l’épreuve dans « Envoyer mon épreuve ».');
    }

    return {
      needs_pdf_upload: false,
      titre: (titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : parsed.hostname).slice(0, 120),
      enonce: cleaned.slice(0, 32000),
      source_url: parsed.toString()
    };
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

function buildLocalExhaustiveCorrection(epreuve, copieEleve = '') {
  const enonce = String(epreuve?.enonce || '').trim();
  const numMatches = [...enonce.matchAll(/\b([a-zA-ZÀ-ÿ])\s*=\s*(-?\d+(?:[.,]\d+)?(?:\s*[×x*]\s*10\^?[-+]?\d+)?)\s*([a-zA-ZµΩ/²³°]+)?/g)];
  const donnees = numMatches.slice(0, 6).map(m => ({
    grandeur: `Grandeur ${m[1]} relevée dans l’énoncé`,
    symbole_latex: m[1],
    valeur_brute: `${m[2]} ${m[3] || ''}`.trim(),
    valeur_si: `${m[2]} ${m[3] || ''}`.trim(),
    remarque: 'Vérifier le passage exact aux unités du Système International avant application numérique.'
  }));

  if (donnees.length === 0) {
    donnees.push({
      grandeur: 'Données du sujet',
      symbole_latex: '\\mathcal{D}',
      valeur_brute: 'Extraire chaque valeur chiffrée de l’énoncé',
      valeur_si: 'Convertir en unités SI ($\\mathrm{kg}$, $\\mathrm{m}$, $\\mathrm{s}$, $\\mathrm{A}$, $\\mathrm{V}$)',
      remarque: 'L’identification propre des hypothèses évite 80 % des erreurs de signe et d’échelle.'
    });
  }

  const rawBlocks = enonce
    .split(/\n+(?=(?:PARTIE|EXERCICE|SECTION|PAPER|VOLET|T[ÂA]CHE|Question)\b)/i)
    .map(b => b.trim())
    .filter(b => b.length > 20)
    .slice(0, 4);

  const blocks = rawBlocks.length ? rawBlocks : [enonce || 'Sujet fourni'];
  const isPhysics = /force|vitesse|champ|champ magn|circuit|tension|courant|newton|énergie|lorentz|physique|projectile/i.test(enonce);

  const exercices = blocks.map((blk, idx) => {
    const firstLine = blk.split('\n')[0].trim().slice(0, 95);
    const schema = isPhysics && idx === 0
      ? {
          type: 'vectors_forces',
          titre: 'Schéma méthodologique d’analyse',
          legende: 'Repérage du système étudié, du référentiel galiléen et des grandeurs orientées.',
          config: {
            angle_deg: 0,
            system_label: 'Système S',
            vectors: [
              { label: 'P', angle_deg: -90, color: '#dc2626', length: 72 },
              { label: 'F_ext', angle_deg: 25, color: '#2563eb', length: 82 }
            ]
          }
        }
      : {
          type: 'process_flow',
          titre: 'Chaîne déductive de résolution',
          legende: 'Méthode rigoureuse étape par étape du Tableau Humain WISE.',
          config: {
            steps: [
              { title: '1. Cadre & Données', detail: 'Hypothèses + unités SI' },
              { title: '2. Loi directrice', detail: 'Expression littérale exacte' },
              { title: '3. Résolution & Vérif.', detail: 'Application numérique + cohérence' }
            ]
          }
        };

    return {
      code: `Bloc ${idx + 1}`,
      titre: firstLine || `Résolution ${idx + 1}`,
      bareme_points: Number((20 / blocks.length).toFixed(1)),
      enonce_rappel: blk.slice(0, 320),
      schema_diagram: schema,
      donnees_et_conversions: donnees,
      etapes: [
        {
          numero: 1,
          titre_etape: 'Pose du cadre, référentiel et recensement des grandeurs',
          equation_latex: '\\text{Système} \\;\\longrightarrow\\; \\text{Bilan des grandeurs et conditions de validité}',
          calcul_intermediaire_latex: donnees.map(d => `${d.symbole_latex} = \\text{${d.valeur_si}}`).join(', \\quad '),
          resultat_encadre_latex: '\\text{Hypothèses et unités SI vérifiées}',
          explication_methode: 'On commence toujours comme au tableau : préciser le système étudié, le référentiel ou domaine de définition, et convertir immédiatement toutes les données en unités SI.',
          methode_alternative: 'Faire un tableau comparatif « Connu / Inconnu » avant même d’écrire la première équation.',
          piege_a_eviter: 'Ne jamais injecter des cm, km/h, mA ou minutes dans une formule standard sans conversion préalable.'
        },
        {
          numero: 2,
          titre_etape: 'Expression littérale de la loi puis isolation de l’inconnue',
          equation_latex: isPhysics ? '\\sum \\vec{F}_{\\text{ext}} = m\\,\\vec{a}' : 'f(x) = \\text{Relation directrice du programme}',
          calcul_intermediaire_latex: '\\text{Isoler symboliquement la grandeur cherchée avant tout calcul}',
          resultat_encadre_latex: '\\text{Expression littérale prête pour l’A.N.}',
          explication_methode: 'Toujours manipuler les lettres d’abord (calcul littéral) afin de contrôler l’homogénéité des unités. La connexion Gemini en ligne détaillera chaque ligne algébrique spécifique à cet énoncé.',
          methode_alternative: 'Vérifier la dimension physique de la formule trouvée avant d’entrer les nombres.',
          piege_a_eviter: 'Remplacer par des chiffres trop tôt détruit la traçabilité algébrique et fait perdre les points de démarche.'
        },
        {
          numero: 3,
          titre_etape: 'Application numérique, chiffres significatifs et conclusion critique',
          equation_latex: '\\text{A.N. : vérifier l’ordre de grandeur et l’unité}',
          calcul_intermediaire_latex: copieEleve ? '\\text{Comparaison directe avec ta rédaction}' : '\\text{Calcul final détaillé avec unités SI}',
          resultat_encadre_latex: '\\text{Résultat final + Unité + Interprétation}',
          explication_methode: 'Exprime toujours la réponse finale encadrée avec 2 ou 3 chiffres significatifs et rédige une phrase répondant explicitement à la consigne ou à la tâche APC.',
          methode_alternative: 'Tester un cas limite mental (ex. paramètre nul ou très grand) pour confirmer le signe et la tendance.',
          piege_a_eviter: 'Donner un nombre nu sans unité ni conclusion contextualisée fait perdre les points de cohérence.'
        }
      ],
      conclusion_redigee: `Mode hors-ligne actif : le canevas Tableau Humain ci-dessus structure la démarche officielle sur « ${firstLine} ». Active la connexion Gemini pour obtenir la résolution numérique complète calculée au chiffre près.`
    };
  });

  return {
    titre_corrige: `Corrigé détaillé pas-à-pas — ${epreuve?.titre || 'Épreuve'}`,
    niveau_et_norme: epreuve?.norme_code || epreuve?.matiere || 'Méthodologie officielle',
    resume_methodologique: 'Démarche complète au tableau : recensement des données SI, schématisation, expression littérale, calcul sans saut d’étape et contrôle critique.',
    exercices,
    mode_ia: 'hors_ligne_local'
  };
}

/** Génère un corrigé ultra-détaillé façon "Tableau Humain" (grandes équations LaTeX, explications de méthodes à côté, schémas SVG). */
export async function generateExhaustiveStepByStepCorrection({
  user,
  epreuve,
  copieEleve = '',
  langue = 'fr'
}) {
  ensureBrainCollections();
  const enonce = String(epreuve?.enonce || '').trim();
  if (!enonce) {
    throw new Error('Énoncé de l’épreuve introuvable.');
  }

  const cacheKey = buildSemanticCacheKey('corrige_tableau_v5', [
    epreuve.id || 'custom',
    enonce.slice(0, 400),
    String(copieEleve || '').slice(0, 200),
    langue
  ]);
  const cached = getSemanticCacheEntry(cacheKey);
  if (cached) {
    return { corrige: cached, cache: true };
  }

  const corrigeSchema = {
    type: 'OBJECT',
    properties: {
      titre_corrige: { type: 'STRING' },
      niveau_et_norme: { type: 'STRING' },
      resume_methodologique: { type: 'STRING' },
      exercices: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            code: { type: 'STRING' },
            titre: { type: 'STRING' },
            bareme_points: { type: 'NUMBER' },
            enonce_rappel: { type: 'STRING' },
            schema_type: { type: 'STRING' },
            schema_titre: { type: 'STRING' },
            schema_legende: { type: 'STRING' },
            schema_config_json: { type: 'STRING' },
            donnees_et_conversions: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  grandeur: { type: 'STRING' },
                  symbole_latex: { type: 'STRING' },
                  valeur_brute: { type: 'STRING' },
                  valeur_si: { type: 'STRING' },
                  remarque: { type: 'STRING' }
                },
                required: ['grandeur', 'symbole_latex', 'valeur_si']
              }
            },
            etapes: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  numero: { type: 'INTEGER' },
                  titre_etape: { type: 'STRING' },
                  equation_latex: { type: 'STRING' },
                  calcul_intermediaire_latex: { type: 'STRING' },
                  resultat_encadre_latex: { type: 'STRING' },
                  explication_methode: { type: 'STRING' },
                  methode_alternative: { type: 'STRING' },
                  piege_a_eviter: { type: 'STRING' }
                },
                required: ['numero', 'titre_etape', 'equation_latex', 'explication_methode']
              }
            },
            conclusion_redigee: { type: 'STRING' }
          },
          required: ['code', 'titre', 'bareme_points', 'donnees_et_conversions', 'etapes', 'conclusion_redigee']
        }
      }
    },
    required: ['titre_corrige', 'niveau_et_norme', 'resume_methodologique', 'exercices']
  };

  const iaRes = await appelerServiceIA({
    utilisateur: user,
    fonction: 'corrige_tableau_humain_v5',
    temperature: 0.18,
    roleSysteme: `Tu es un professeur agrégé de haut niveau qui rédige un CORRIGÉ AU TABLEAU EXHAUSTIF pour un apprenant exigeant.
RÈGLES D'EXCELLENCE ABSOLUE :
1. ZÉRO saut d'étape algébrique ou logique : montre CHAQUE transformation intermédiaire (mise en équation, isolation, substitution numérique, simplifications, conversions d'unités).
2. FORMATAGE LATEX STRICT (POUR ÉVITER TOUT CARACTÈRE BIZARRE) :
   - Dans \`equation_latex\`, \`calcul_intermediaire_latex\`, \`resultat_encadre_latex\` et \`symbole_latex\` : écris UNIQUEMENT du LaTeX mathématique pur SANS entourer par \`$\` ou \`$$\`, et avec UN SEUL antislash par commande (ex: \`\\frac{v^2}{R}\`, \`\\vec{F}\`, \`\\Delta E_c = \\frac{1}{2} m v^2\`).
   - Dans les champs texte (\`explication_methode\`, \`methode_alternative\`, \`piege_a_eviter\`, \`conclusion_redigee\`), entoure toute expression mathématique de \`$...$\` propres.
3. EXPLICATIONS LATÉRALES PÉDAGOGIQUES : à côté de chaque étape, explique POURQUOI on choisit cette méthode, donne une \`methode_alternative\` quand c'est pertinent (ex: bilan énergétique vs lois de Newton), et signale le \`piege_a_eviter\`.
4. SCHÉMAS SCIENTIFIQUES : pour chaque exercice pertinent, fournis \`schema_type\` parmi [vectors_forces, motion_trajectory, circuit, graph_curve, geometry, process_flow, concept_map, formula_triangle, scene_canvas] et \`schema_config_json\` en JSON compact valide :
   - vectors_forces: {"angle_deg":30,"system_label":"S","vectors":[{"label":"P","angle_deg":-90,"color":"#dc2626","length":75},{"label":"R_N","angle_deg":120,"color":"#2563eb","length":70}]}
   - motion_trajectory: {"trajectory":"parabola","angle_deg":40,"body_label":"M(t)","v0_label":"v₀","g_label":"g","x_eq":"x(t) = (v₀ cos α)·t","y_eq":"y(t) = -½gt² + (v₀ sin α)·t"}
   - scene_canvas (toutes disciplines : biologie, chimie, info, économie...): {"shapes":[{"kind":"ellipse","cx":200,"cy":145,"rx":90,"ry":55,"label":"Cellule / Système"},{"kind":"arrow","x1":295,"y1":145,"x2":415,"y2":145,"label":"Flux"}]}
   - circuit: {"components":["generator:E=12V","resistor:R=100 Ω","inductor:L=0.2 H","capacitor:C"],"current_label":"I(t)"}
   - graph_curve: {"x_label":"t (s)","y_label":"u_C (V)","fn":"exponential_decay","title_curve":"Charge / Décharge","annotation":"tau = RC"}
   - geometry: {"points":[{"x":120,"y":240,"label":"A"},{"x":500,"y":240,"label":"B"},{"x":260,"y":80,"label":"C"}],"circle":{"cx":300,"cy":170,"r":75,"label":"(C)"}}
   - process_flow: {"steps":[{"title":"Étape 1","detail":"..."},{"title":"Étape 2","detail":"..."}]}
5. Zéro emoji. Langue impérative : ${langue}.`,
    contexte: `ÉPREUVE COMPLÈTE :\n${enonce.slice(0, 22000)}${copieEleve ? `\n\nCOPIE / ESSAI DE L'ÉLÈVE :\n${String(copieEleve).slice(0, 5000)}` : ''}`,
    tache: `Produis la résolution complète, exhaustive, étape par étape de TOUS les exercices et tâches de cette épreuve (« ${epreuve.titre} »), avec données SI, calculs détaillés, explications latérales, méthodes alternatives et schémas.`,
    jsonSchema: corrigeSchema,
    fallbackFn: () => buildLocalExhaustiveCorrection(epreuve, copieEleve)
  });

  const raw = iaRes.data || {};
  const exercises = (Array.isArray(raw.exercices) ? raw.exercices : []).map((ex, idx) => ({
    code: String(ex.code || `Exercice ${idx + 1}`),
    titre: String(ex.titre || `Partie ${idx + 1}`),
    bareme_points: Number(ex.bareme_points) || 5,
    enonce_rappel: String(ex.enonce_rappel || '').trim(),
    schema_diagram: ex.schema_diagram || safeParseDiagramSpec(ex.schema_type, ex.schema_titre, ex.schema_legende, ex.schema_config_json),
    donnees_et_conversions: Array.isArray(ex.donnees_et_conversions) ? ex.donnees_et_conversions : [],
    etapes: Array.isArray(ex.etapes) ? ex.etapes : [],
    conclusion_redigee: String(ex.conclusion_redigee || '').trim()
  }));

  const normalized = {
    titre_corrige: String(raw.titre_corrige || `Corrigé détaillé — ${epreuve.titre}`),
    niveau_et_norme: String(raw.niveau_et_norme || epreuve.norme_code || epreuve.matiere || 'Programme officiel'),
    resume_methodologique: String(raw.resume_methodologique || 'Résolution structurée pas-à-pas avec contrôle des unités SI.'),
    exercices: exercises.length ? exercises : buildLocalExhaustiveCorrection(epreuve, copieEleve).exercices,
    mode_ia: iaRes.mode || raw.mode_ia || 'gemini',
    genere_le: new Date().toISOString()
  };

  if (iaRes.mode === 'gemini') {
    setSemanticCacheEntry(cacheKey, normalized, 2600);
  }

  return { corrige: normalized, cache: false };
}

const RESOURCE_TYPE_LABELS = {
  tout: 'Cours complets, épreuves officielles, devoirs séquentiels, concours nationaux, corrigés détaillés et fiches de méthodologie APC',
  cours: 'Cours complets, leçons structurées, définitions, propriétés et théorèmes du programme officiel',
  epreuve_officielle: 'Épreuves officielles nationales (BEPC, Probatoire, Baccalauréat, CEP, GCE) avec barèmes et corrigés',
  epreuve_sequentielle: 'Devoirs surveillés, épreuves séquentielles, compositions et examens blancs des collèges/lycées avec corrigés',
  concours: 'Annales et sujets de concours nationaux d\'entrée aux grandes écoles (ENSP, FMSB, ENS, ESSTIC, IUT, classes préparatoires, CPGE) avec corrigés',
  corrige: 'Corrigés détaillés, éléments de réponse, grilles de correction APC et barèmes commentés',
  methodologie_apc: 'Méthodologie APC (Approche Par les Compétences pour le secondaire : Évaluation des Ressources + Situation-Problème Compétences — Pertinence, Correction/Outils, Cohérence, Perfectionnement)'
};

const VALID_RESOURCE_TYPES = new Set(Object.keys(RESOURCE_TYPE_LABELS));

/**
 * Recherche web ciblée à la demande (sans téléchargement lourd local) de cours, épreuves
 * officielles/séquentielles, concours, corrigés et fiches méthodologie APC adaptés au pays.
 */
export async function searchOnlineCoursesAndResources({
  user,
  query = '',
  matiere = '',
  niveau = '',
  pays = '',
  resourceType = 'tout',
  langue = 'fr'
}) {
  const cleanQuery = String(query || '').trim();
  const cleanMatiere = String(matiere || '').trim();
  const cleanNiveau = String(niveau || '').trim();
  const safeType = VALID_RESOURCE_TYPES.has(resourceType) ? resourceType : 'tout';
  const countryCtx = resolveCountryExamContext(pays || user?.pays || 'Cameroun');
  const typeInstruction = RESOURCE_TYPE_LABELS[safeType];

  const targetText = [cleanQuery, cleanMatiere, cleanNiveau].filter(Boolean).join(' — ');
  if (!targetText || targetText.length < 2) {
    throw new Error('Précise un sujet, une matière ou une notion à rechercher en ligne.');
  }

  const iaRes = await appelerServiceIA({
    utilisateur: user,
    fonction: 'recherche_ressources_pedagogiques_en_ligne',
    useWebSearch: true,
    temperature: 0.15,
    roleSysteme: `Tu es un bibliothécaire pédagogique et inspecteur méthodologique expert (${countryCtx.pays} : ${countryCtx.ministere_principal}) connecté à Google Search.
MISSION : Extraire en ligne des ressources légères, structurées et immédiatement exploitables SANS alourdir la machine locale :
- Portails cibles (${countryCtx.pays}) : ${countryCtx.sites_annales_recommandes}
- Répertoires et micro-portails indépendants / communautaires (sujetexa.com, camerecole.org, epreuvesetcorriges.com, kamerpower.com, samaschool.sn, lechaya.com, houselewa.com, scribd.com, devoir.tn, alloschool.com, sujetdebac.fr, ilemaths.net) : n'hésite JAMAIS à explorer d'autres micro-sites éducatifs, blogs de professeurs et dépôts d'épreuves/cours équivalents pour le pays demandé, même non gouvernementaux, dès lors qu'ils contiennent de vrais cours, exercices, devoirs séquentiels, concours ou corrigés.
RÈGLES STRICTES :
1. Extrais fidèlement CE QUE L'ÉLÈVE DEMANDE : cours complets (notions, définitions, formules), épreuves officielles, devoirs séquentiels, concours, corrigés détaillés et repères de méthodologie APC du secondaire.
2. Si la requête touche le secondaire APC (ou le Cameroun/Afrique francophone), indique clairement dans \`methodologie_apc\` la structure attendue : Partie A Évaluation des Ressources (savoirs + savoir-faire) et Partie B Évaluation des Compétences / Situation-problème (Pertinence, Utilisation correcte des outils, Cohérence, Critère de perfectionnement).
3. Mets dans \`contenu_extrait\` un contenu riche, clair et autonome (résumé structuré du cours OU énoncé fidèle + points clés du corrigé avec LaTeX $...$) prêt à être étudié ou importé dans WISE en 1 clic.
4. Ne mets dans \`lien_source\` QUE des URLs réellement retournées par Google Search (sinon laisse ""). Zéro emoji. Langue : ${langue}.`,
    contexte: `Pays / système cible : ${countryCtx.pays}
Ministère / organisme : ${countryCtx.ministere_principal}
Cadre pédagogique : ${countryCtx.approche_pedagogique}
Examens et concours : ${countryCtx.examens_nationaux}
Portails prioritaires : ${countryCtx.sites_annales_recommandes}`,
    tache: `Recherche jusqu'à 4 ressources pertinentes en ligne :
- Requête principale : ${cleanQuery || cleanMatiere}
- Matière : ${cleanMatiere || 'Auto-détection selon requête'}
- Niveau / Classe : ${cleanNiveau || 'Secondaire / Supérieur selon requête'}
- Type prioritaire : ${safeType} (${typeInstruction})
Inclus à la fois les cours, épreuves, concours, corrigés et la méthodologie APC trouvés.`,
    jsonSchema: {
      type: 'OBJECT',
      properties: {
        synthese_pedagogique: { type: 'STRING' },
        portails_consultes: { type: 'ARRAY', items: { type: 'STRING' } },
        ressources: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              titre: { type: 'STRING' },
              type_ressource: { type: 'STRING' },
              source_nom: { type: 'STRING' },
              site_domaine: { type: 'STRING' },
              annee_session: { type: 'STRING' },
              pays: { type: 'STRING' },
              matiere: { type: 'STRING' },
              niveau: { type: 'STRING' },
              methodologie_apc: { type: 'STRING' },
              a_corrige: { type: 'BOOLEAN' },
              corrige_resume: { type: 'STRING' },
              resume: { type: 'STRING' },
              contenu_extrait: { type: 'STRING' },
              lien_source: { type: 'STRING' }
            },
            required: ['titre', 'type_ressource', 'source_nom', 'contenu_extrait']
          }
        }
      },
      required: ['ressources']
    },
    fallbackFn: () => ({
      synthese_pedagogique: `Recherche directe en ligne indisponible hors connexion pour « ${targetText} » (${countryCtx.pays}). Consulte directement les portails nationaux recommandés : ${countryCtx.sites_annales_recommandes}.`,
      portails_consultes: String(countryCtx.sites_annales_recommandes || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean),
      ressources: []
    })
  });

  const webLinks = Array.isArray(iaRes.sourcesWeb) ? iaRes.sourcesWeb : [];
  const rawItems = Array.isArray(iaRes.data?.ressources) ? iaRes.data.ressources : [];
  const allowedItemTypes = new Set(['cours', 'epreuve_officielle', 'epreuve_sequentielle', 'concours', 'corrige', 'methodologie_apc']);

  const ressources = rawItems
    .filter(item => String(item?.contenu_extrait || item?.resume || '').trim().length >= 25)
    .slice(0, 6)
    .map(item => {
      const claimedUrl = String(item.lien_source || '').trim();
      const verifiedUrl = webLinks.find(w => w.lien === claimedUrl)?.lien || '';
      const rawType = String(item.type_ressource || safeType).toLowerCase().trim();
      const normalizedType = allowedItemTypes.has(rawType) ? rawType : (safeType === 'tout' ? 'cours' : safeType);
      return {
        titre: String(item.titre || `${cleanMatiere || 'Ressource'} — ${cleanQuery}`).slice(0, 140),
        type_ressource: normalizedType,
        source_nom: String(item.source_nom || item.site_domaine || countryCtx.ministere_principal).slice(0, 90),
        site_domaine: String(item.site_domaine || '').slice(0, 80),
        annee_session: String(item.annee_session || 'Programme officiel').slice(0, 50),
        pays: String(item.pays || countryCtx.pays).slice(0, 50),
        matiere: String(item.matiere || cleanMatiere || 'Général').slice(0, 60),
        niveau: String(item.niveau || cleanNiveau || 'Secondaire').slice(0, 60),
        methodologie_apc: String(item.methodologie_apc || '').slice(0, 420),
        a_corrige: Boolean(item.a_corrige || item.corrige_resume),
        corrige_resume: String(item.corrige_resume || '').slice(0, 600),
        resume: String(item.resume || '').slice(0, 300),
        contenu_extrait: String(item.contenu_extrait || '').trim(),
        lien_source: verifiedUrl
      };
    });

  return {
    requete: targetText,
    type_demande: safeType,
    synthese_pedagogique: String(iaRes.data?.synthese_pedagogique || '').trim(),
    portails_pays: countryCtx,
    portails_consultes: Array.isArray(iaRes.data?.portails_consultes) ? iaRes.data.portails_consultes : [],
    ressources,
    sources_web: webLinks,
    mode_ia: iaRes.mode
  };
}
