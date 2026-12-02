// Pont WebSocket temps réel bidirectionnel (RFC 6455 pur Node <-> Gemini 3.8 Live API)
// Permet l'audio continu faible latence, l'interruption naturelle (barge-in),
// l'accès intégral synchrone aux pages du document (lecture texte + image canvas) et les outils tableau temps réel.
import crypto from 'node:crypto';
import {
  classifyPageRole,
  buildCourseSemanticMap,
  selectRelevantChunks,
  normForMatch,
  tokenizeFr
} from '../ia.mjs';
import { buildCognitiveOrchestrationBrief } from '../brain-engine.mjs';
import { searchScientificVisuals } from './scientific-visuals.mjs';
import { searchOnlineCoursesAndResources } from './exam-studio-engine.mjs';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const DOC_TOOL_NAMES = new Set(['point_pdf_page', 'read_pdf_pages', 'search_course_document']);
const ASYNC_WEB_TOOL_NAMES = new Set(['fetch_scientific_visual', 'search_online_courses_and_exams']);

export const LIVE_MODEL_CANDIDATES = [
  'gemini-3.8-live',
  'gemini-3.1-flash-live-preview',
  'gemini-2.5-flash-native-audio-latest',
  'gemini-2.5-flash-native-audio-preview-12-2025'
];
const liveModelCooldownUntil = new Map();

export function getLiveModelHealthSnapshot() {
  const now = Date.now();
  return LIVE_MODEL_CANDIDATES.map(model => {
    const until = liveModelCooldownUntil.get(model) || 0;
    return {
      model,
      healthy: until <= now,
      cooldown_remaining_s: until > now ? Math.ceil((until - now) / 1000) : 0
    };
  });
}

function encodeWsFrame(opcode, payloadBuf = Buffer.alloc(0)) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len <= 0xffff) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function sendWsJson(socket, payload) {
  if (!socket || socket.destroyed || !socket.writable) return false;
  try {
    const buf = Buffer.from(JSON.stringify(payload), 'utf8');
    socket.write(encodeWsFrame(0x1, buf));
    return true;
  } catch {
    return false;
  }
}

function createFrameDecoder(onMessage, onClose, onPing) {
  let buf = Buffer.alloc(0);
  let fragChunks = [];

  return chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buf.length < 4) return;
        payloadLen = buf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buf.length < 10) return;
        const bigLen = buf.readBigUInt64BE(2);
        if (bigLen > 8n * 1024n * 1024n) {
          onClose(1009, 'Frame too large');
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + payloadLen) return;

      const maskKey = masked ? buf.subarray(offset, offset + 4) : null;
      const rawData = buf.subarray(offset + maskLen, offset + maskLen + payloadLen);
      buf = buf.subarray(offset + maskLen + payloadLen);

      const unmasked = Buffer.alloc(payloadLen);
      for (let i = 0; i < payloadLen; i += 1) {
        unmasked[i] = masked ? (rawData[i] ^ maskKey[i % 4]) : rawData[i];
      }

      if (opcode === 0x8) {
        onClose(1000, 'Client closed');
        return;
      }
      if (opcode === 0x9) {
        onPing(unmasked);
        continue;
      }
      if (opcode === 0xa) continue;

      if (opcode === 0x1 || opcode === 0x0) {
        fragChunks.push(unmasked);
        const totalFragBytes = fragChunks.reduce((acc, c) => acc + c.length, 0);
        if (totalFragBytes > 2 * 1024 * 1024) {
          fragChunks = [];
          onClose(1009, 'Frame payload too large');
          return;
        }
        if (fin) {
          const full = Buffer.concat(fragChunks).toString('utf8');
          fragChunks = [];
          onMessage(full);
        }
      }
    }
  };
}

export const LIVE_TUTOR_TOOL_DECLARATIONS = [
  {
    name: 'point_pdf_page',
    description: 'Fait défiler le PDF sur l’écran de l’élève jusqu’à la page demandée ET te renvoie immédiatement le texte intégral de cette page (plus un aperçu de la page suivante et la capture visuelle si besoin) afin que tu puisses lire l’énoncé exact et le corriger.',
    behavior: 'BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        page: { type: 'INTEGER', description: 'Numéro exact de la page physique du PDF (1..total_pages).' },
        excerpt: { type: 'STRING', description: 'Court extrait optionnel à surligner sur la page.' }
      },
      required: ['page']
    }
  },
  {
    name: 'read_pdf_pages',
    description: 'Lit intégralement de 1 à 4 pages consécutives du document actif (énoncés d’exercices complets, démonstrations, formules, tableaux) et fait défiler l’affichage vers la première page lue.',
    behavior: 'BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        start_page: { type: 'INTEGER', description: 'Première page à lire (>= 1).' },
        end_page: { type: 'INTEGER', description: 'Dernière page à lire (au plus start_page + 3).' }
      },
      required: ['start_page']
    }
  },
  {
    name: 'search_course_document',
    description: 'Recherche dans toutes les pages du document actif un numéro d’exercice (ex. "exercice 13"), un mot-clé, un théorème ou un chapitre, puis renvoie les pages et extraits correspondants.',
    behavior: 'BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Terme, notion ou référence d’exercice à localiser (ex. "exercice 13", "lois de Newton").' }
      },
      required: ['query']
    }
  },
  {
    name: 'draw_whiteboard_diagram',
    description: 'Dessine immédiatement un schéma scientifique ou conceptuel interactif à l’écran pendant la parole (toutes disciplines : physique, mécanique, maths, biologie, chimie, économie, informatique...).',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        type: {
          type: 'STRING',
          enum: [
            'motion_trajectory', 'vectors_forces', 'circuit', 'graph_curve', 'geometry',
            'formula_triangle', 'comparison_matrix', 'timeline_cycle', 'concept_map', 'process_flow', 'scene_canvas'
          ]
        },
        titre: { type: 'STRING' },
        legende: { type: 'STRING' },
        config_json: { type: 'STRING', description: 'Objet JSON de configuration du schéma choisi.' }
      },
      required: ['type', 'titre', 'config_json']
    }
  },
  {
    name: 'animate_parametric_motion',
    description: 'Lance une simulation animée en temps réel d’un mobile M(t) suivant des équations paramétriques x(t) et y(t) pendant que le tuteur explique le mouvement.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        x_expr: { type: 'STRING', description: 'Expression mathématique en t (ex: "12*t" ou "8*cos(2*t)")' },
        y_expr: { type: 'STRING', description: 'Expression mathématique en t (ex: "-4.9*t^2 + 10*t" ou "8*sin(2*t)")' },
        t_max: { type: 'NUMBER' },
        x_label: { type: 'STRING' },
        y_label: { type: 'STRING' },
        notes: { type: 'STRING' }
      },
      required: ['title', 'x_expr', 'y_expr']
    }
  },
  {
    name: 'write_equation_step',
    description: 'Écrit une étape de démonstration, un calcul détaillé ou une équation en LaTeX au tableau blanc pendant la conversation pour afficher le corrigé pas à pas.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        step_title: { type: 'STRING' },
        latex: { type: 'STRING', description: 'Formule LaTeX pure sans $ entourant.' },
        explanation: { type: 'STRING' }
      },
      required: ['step_title', 'latex']
    }
  },
  {
    name: 'fetch_scientific_visual',
    description: 'Recherche sur le web académique (Wikimedia Commons, LibreTexts, CNRS, Stanford, Khan Academy, NASA) un schéma scientifique réel (anatomie, biologie, cellule, génétique, physique, chimie, mécanique, optique, maths) illustrant la notion expliquée et l’affiche directement dans le panneau visuel flottant de l’élève.',
    behavior: 'BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Nom précis du schéma ou phénomène scientifique recherché (ex: schéma mitochondrie biologie, coupe neurone synapse, lentille convergente optique).' },
        matiere: { type: 'STRING', description: 'Discipline (ex: SVTEEHB / Biologie, Physique, Chimie, Mathématiques).' },
        langue: { type: 'STRING', description: 'Langue des légendes (fr ou en).' }
      },
      required: ['query']
    }
  },
  {
    name: 'search_online_courses_and_exams',
    description: 'Recherche à la demande sur Google et les portails éducatifs de référence (sujetexa.com, camerecole.org, epreuvesetcorriges.com, scribd.com, grandprof.org, portails officiels du pays) des cours, exercices, épreuves officielles, devoirs séquentiels, concours, corrigés et repères méthodologie APC pour les afficher immédiatement sans alourdir l’appareil.',
    behavior: 'BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Notion, chapitre, examen ou concours recherché (ex: SVTEEHB Terminale D génétique APC Cameroun, Maths Bac D sujetexa).' },
        matiere: { type: 'STRING', description: 'Matière ciblée (ex: SVTEEHB, Physique, Mathématiques).' },
        niveau: { type: 'STRING', description: 'Classe ou examen visé (ex: Terminale D, 3e BEPC, Concours ENSP).' },
        pays: { type: 'STRING', description: 'Pays du programme scolaire (ex: Cameroun, Sénégal, Côte d’Ivoire, France).' },
        resource_type: {
          type: 'STRING',
          description: 'Type de ressource souhaité : tout, cours, epreuve_officielle, epreuve_sequentielle, concours, corrige, ou methodologie_apc.'
        }
      },
      required: ['query']
    }
  }
];

function resolveActiveLiveCourse(store, coursId, userId = null) {
  const rawList = Array.isArray(store?.data?.cours) ? store.data.cours : [];
  const list = userId !== null && userId !== undefined
    ? rawList.filter(c => Number(c.utilisateur_id) === Number(userId))
    : rawList;
  if (!list.length) return null;
  if (coursId !== null && coursId !== undefined) {
    const exact = list.find(c => Number(c.id) === Number(coursId));
    return exact || null;
  }
  const ready = list.filter(c => c.statut === 'pret');
  return ready[ready.length - 1] || list[list.length - 1];
}

function getOrBuildSemanticMap(store, cours) {
  const notions = (store?.data?.notions || []).filter(n => Number(n.cours_id) === Number(cours.id));
  const semMap = buildCourseSemanticMap(cours, notions);
  if (!cours.comprehension_globale?.resume_global) {
    cours.carte_pages = semMap.carte_pages;
    cours.comprehension_globale = {
      resume_global: semMap.digest_texte,
      pages_exercices: semMap.pages_exercices,
      nb_pages: semMap.carte_pages.length
    };
  }
  return { notions, semMap };
}

function clampPage(rawPage, totalPages) {
  const n = Math.floor(Number(rawPage) || 1);
  return Math.max(1, Math.min(Math.max(1, totalPages), n));
}

function isPageLowText(pageObj) {
  return String(pageObj?.text || '').replace(/\s+/g, '').length < 40;
}

/** Construit le contexte initial A -> Z envoyé au modèle Live dès l'ouverture de l'appel. */
export function buildCourseLiveContext(store, coursId, pageVisible = 1, userId = null) {
  const cours = resolveActiveLiveCourse(store, coursId, userId);
  if (!cours) return 'Aucun document chargé pour le moment.';

  const pages = Array.isArray(cours.pages) ? cours.pages : [];
  const totalPages = pages.length || Number(cours.nb_pages) || 1;
  const { notions, semMap } = getOrBuildSemanticMap(store, cours);
  const fullPagesText = pages.map(p => `[PAGE_PDF ${p.page}]\n${String(p.text || '').trim()}`).join('\n\n---\n\n');

  const headerParts = [
    `Cours actif : « ${cours.titre} » (${cours.matiere_detectee || 'Général'}, ${totalPages} pages).`,
    notions.length
      ? `Plan du cours (${notions.length} chapitres/notions) : ${notions.slice(0, 35).map(n => `${n.titre} (p.${n.page_debut}-${n.page_fin || n.page_debut})`).join(' | ')}`
      : '',
    semMap.pages_exercices.length
      ? `Pages contenant des exercices/applications repérées A->Z : pages ${semMap.pages_exercices.join(', ')}.`
      : ''
  ].filter(Boolean);

  if (fullPagesText.length <= 65000 && fullPagesText.length > 0) {
    return [
      ...headerParts,
      `[CONTENU INTÉGRAL DU DOCUMENT DE A À Z (${totalPages} PAGES)]`,
      fullPagesText
    ].join('\n\n');
  }

  const visNum = clampPage(pageVisible, totalPages);
  const neighborNums = [visNum, visNum - 1, visNum + 1].filter((n, idx, arr) => n >= 1 && n <= totalPages && arr.indexOf(n) === idx);
  const neighborBlock = neighborNums
    .map(pNum => pages.find(p => Number(p.page) === pNum))
    .filter(Boolean)
    .map(p => `[PAGE_PDF ${p.page}${Number(p.page) === visNum ? ' (ACTUELLEMENT AFFICHÉE)' : ''}]\n${String(p.text || '').trim()}`)
    .join('\n\n')
    .slice(0, 12000);

  return [
    ...headerParts,
    `[CARTE SÉMANTIQUE GLOBALE A->Z]\n${(cours.comprehension_globale?.resume_global || semMap.digest_texte).slice(0, 12000)}`,
    neighborBlock,
    `ACCÈS COMPLET OUTILS : pour lire à tout moment n'importe quelle page (1..${totalPages}), appelle \`read_pdf_pages\`, \`point_pdf_page\` ou \`search_course_document\`.`
  ].filter(Boolean).join('\n\n');
}

/** Exécute côté serveur les outils d'accès, de lecture et de recherche sur tout le PDF actif. */
export function executeLiveDocumentTool(store, coursId, callName, args = {}, fallbackPage = 1, userId = null) {
  const cours = resolveActiveLiveCourse(store, coursId, userId);
  if (!cours) {
    return {
      response: { ok: false, error: 'Aucun document actif chargé dans WISE.' },
      clientAction: null,
      lowText: false,
      hasOriginalPdf: false,
      targetPage: 1
    };
  }

  const pages = Array.isArray(cours.pages) ? cours.pages : [];
  const totalPages = pages.length || Number(cours.nb_pages) || 1;
  const hasOriginalPdf = Boolean(cours.chemin_fichier);

  if (callName === 'point_pdf_page') {
    const targetPage = clampPage(args.page || fallbackPage, totalPages);
    const pObj = pages.find(p => Number(p.page) === targetPage) || { page: targetPage, text: '' };
    const nextObj = targetPage < totalPages ? pages.find(p => Number(p.page) === targetPage + 1) : null;
    const lowText = isPageLowText(pObj);

    return {
      response: {
        ok: true,
        page: targetPage,
        total_pages: totalPages,
        scrolled: true,
        low_text_scan: lowText,
        content: `[PAGE_PDF ${targetPage}]\n${String(pObj.text || '').slice(0, 8000)}`,
        next_page_preview: nextObj ? `[PAGE_PDF ${targetPage + 1} (suite)]\n${String(nextObj.text || '').slice(0, 1200)}` : ''
      },
      clientAction: {
        type: 'point_pdf_page',
        page: targetPage,
        excerpt: String(args.excerpt || ''),
        captureImage: true
      },
      lowText,
      hasOriginalPdf,
      targetPage
    };
  }

  if (callName === 'read_pdf_pages') {
    const startPage = clampPage(args.start_page || args.page || fallbackPage, totalPages);
    const endPage = Math.max(startPage, Math.min(totalPages, startPage + 3, Number(args.end_page) || startPage));
    const chunks = [];
    let anyLowText = false;

    for (let p = startPage; p <= endPage; p += 1) {
      const pObj = pages.find(x => Number(x.page) === p) || { page: p, text: '' };
      if (isPageLowText(pObj)) anyLowText = true;
      chunks.push(`[PAGE_PDF ${p}]\n${String(pObj.text || '').trim()}`);
    }

    return {
      response: {
        ok: true,
        start_page: startPage,
        end_page: endPage,
        total_pages: totalPages,
        low_text_scan: anyLowText,
        content: chunks.join('\n\n---\n\n').slice(0, 16000)
      },
      clientAction: {
        type: 'point_pdf_page',
        page: startPage,
        excerpt: '',
        captureImage: true
      },
      lowText: anyLowText,
      hasOriginalPdf,
      targetPage: startPage
    };
  }

  if (callName === 'search_course_document') {
    const query = String(args.query || '').trim();
    const normQuery = normForMatch(query);
    const qTokens = tokenizeFr(query);
    const numMatches = [...query.matchAll(/\b(\d{1,3})\b/g)].map(m => m[1]);
    const morceaux = (store?.data?.morceaux || []).filter(m => Number(m.cours_id) === Number(cours.id));

    const scored = [];
    const seenPages = new Set();

    for (const pObj of pages) {
      const pNum = Number(pObj.page);
      const rawText = String(pObj.text || '');
      const normPage = normForMatch(rawText);
      if (!normPage) continue;

      let score = 0;
      if (normQuery && normPage.includes(normQuery)) score += 100;
      for (const n of numMatches) {
        const re = new RegExp(`(?:^|[^0-9])${n}(?:[^0-9]|$)`);
        if (re.test(normPage)) score += 35;
      }
      for (const t of qTokens) {
        if (normPage.includes(t)) score += 8;
      }
      if (score > 0) {
        const role = classifyPageRole(rawText, pNum);
        if (role !== 'toc') score += 4;
        scored.push({ page: pNum, score, snippet: rawText.slice(0, 2400), lowText: isPageLowText(pObj) });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const matches = [];
    for (const item of scored) {
      if (seenPages.has(item.page)) continue;
      seenPages.add(item.page);
      matches.push({ page: item.page, snippet: item.snippet });
      if (matches.length >= 5) break;
    }

    if (matches.length < 5 && query) {
      const hybrid = selectRelevantChunks(cours, morceaux, query, 6);
      for (const ch of hybrid) {
        const pNum = Number(ch.page);
        if (seenPages.has(pNum)) continue;
        seenPages.add(pNum);
        matches.push({ page: pNum, snippet: String(ch.texte || '').slice(0, 2400) });
        if (matches.length >= 5) break;
      }
    }

    const totalClipped = [];
    let usedChars = 0;
    for (const m of matches) {
      if (usedChars >= 12000) break;
      const room = Math.max(400, 12000 - usedChars);
      const snip = m.snippet.slice(0, room);
      totalClipped.push({ page: m.page, snippet: snip });
      usedChars += snip.length;
    }

    const topPage = totalClipped[0]?.page || clampPage(fallbackPage, totalPages);
    const topPageObj = pages.find(x => Number(x.page) === topPage);
    const lowText = Boolean(totalClipped.length && isPageLowText(topPageObj));

    return {
      response: {
        ok: true,
        query,
        total_pages: totalPages,
        matches: totalClipped
      },
      clientAction: totalClipped.length
        ? { type: 'point_pdf_page', page: topPage, excerpt: query.slice(0, 80), captureImage: true }
        : null,
      lowText,
      hasOriginalPdf,
      targetPage: topPage
    };
  }

  return {
    response: { ok: false, error: `Outil document inconnu : ${callName}` },
    clientAction: null,
    lowText: false,
    hasOriginalPdf,
    targetPage: clampPage(fallbackPage, totalPages)
  };
}

/** Exécute côté serveur les outils web asynchrones (schémas scientifiques & cours/épreuves/corrigés en ligne). */
async function executeLiveWebTool(call, { store, activeCoursId, user, lang }) {
  const args = call.args || {};
  const cours = resolveActiveLiveCourse(store, activeCoursId, user?.id);
  try {
    if (call.name === 'fetch_scientific_visual') {
      const query = String(args.query || '').trim();
      if (!query) return { clientAction: null, response: { ok: false, erreur: 'Requête schéma vide.' } };
      const matiere = String(args.matiere || cours?.matiere_detectee || '').trim();
      const vis = await searchScientificVisuals({ user, query, matiere, langue: args.langue || lang, limit: 3 });
      const rawVisuels = Array.isArray(vis?.visuels) ? vis.visuels.slice(0, 3) : [];
      const visuels = rawVisuels.map(v => ({
        titre: v.titre || query,
        source_nom: v.source_nom || v.source || 'Archive académique',
        image_url: v.image_url || v.url_image || '',
        source_url: v.source_url || v.url_page || v.image_url || '',
        legende: v.legende || v.legende_pedagogique || '',
        type_media: v.type_media || 'illustration_scientifique'
      }));
      const sources = Array.isArray(vis?.sources_academiques) ? vis.sources_academiques.slice(0, 5) : [];
      return {
        clientAction: {
          type: 'show_web_visuals',
          query,
          matiere,
          visuels,
          sources
        },
        response: {
          ok: true,
          query,
          matiere,
          nombre_schemas: visuels.length,
          schemas: visuels,
          sources_academiques: sources
        }
      };
    }

    if (call.name === 'search_online_courses_and_exams') {
      const query = String(args.query || '').trim();
      const matiere = String(args.matiere || cours?.matiere_detectee || '').trim();
      const niveau = String(args.niveau || user?.niveau || '').trim();
      const pays = String(args.pays || user?.pays || 'Cameroun').trim();
      const resourceType = String(args.resource_type || 'tout').trim();
      const res = await searchOnlineCoursesAndResources({
        user,
        query: query || `${matiere} ${niveau}`.trim(),
        matiere,
        niveau,
        pays,
        resourceType,
        langue: lang
      });
      const ressources = Array.isArray(res?.ressources) ? res.ressources.slice(0, 4) : [];
      return {
        clientAction: {
          type: 'show_web_resources',
          requete: res.requete,
          type_demande: res.type_demande,
          synthese_pedagogique: res.synthese_pedagogique,
          portails_pays: res.portails_pays,
          ressources,
          sources_web: (res.sources_web || []).slice(0, 6)
        },
        response: {
          ok: true,
          requete: res.requete,
          pays: res.portails_pays?.pays || pays,
          portails_recommandes: res.portails_pays?.sites_annales_recommandes || '',
          synthese_pedagogique: res.synthese_pedagogique,
          nombre_ressources: ressources.length,
          ressources: ressources.map(r => ({
            titre: r.titre,
            type_ressource: r.type_ressource,
            source_nom: r.source_nom,
            annee_session: r.annee_session,
            methodologie_apc: r.methodologie_apc,
            a_corrige: r.a_corrige,
            corrige_resume: r.corrige_resume,
            resume: r.resume,
            contenu_extrait: String(r.contenu_extrait || '').slice(0, 2200),
            lien_source: r.lien_source
          }))
        }
      };
    }

    return { clientAction: null, response: { ok: false, erreur: `Outil web inconnu : ${call.name}` } };
  } catch (err) {
    return {
      clientAction: null,
      response: { ok: false, erreur: err?.message || 'Erreur lors de la recherche web.' }
    };
  }
}

export function attachGeminiLiveWebSocket(httpServer, { loadEnv, store, getAuthUser, getStrictAuthUser, isLoopbackAddress, GEMINI_TTS_VOICES }) {
  httpServer.on('upgrade', (req, socket) => {
    let urlObj;
    try {
      urlObj = new URL(req.url || '/', 'http://wise.internal');
    } catch {
      socket.destroy();
      return;
    }

    if (urlObj.pathname !== '/ws/live-tutor') {
      socket.destroy();
      return;
    }

    const originHeader = String(req.headers.origin || '').trim();
    const hostHeader = String(req.headers.host || '').trim();
    if (originHeader) {
      let originOk = false;
      try {
        const oUrl = new URL(originHeader);
        originOk = oUrl.host === hostHeader || ['localhost:3000', '127.0.0.1:3000'].includes(oUrl.host);
      } catch {
        originOk = false;
      }
      if (!originOk) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    const tokenParam = urlObj.searchParams.get('token') || '';
    const authHeader = tokenParam ? `Bearer ${tokenParam}` : (req.headers.authorization || '');
    const fakeReq = { headers: { ...req.headers, authorization: authHeader }, socket: req.socket };
    const cfg = loadEnv();
    const remote = req.socket?.remoteAddress || '';
    const strictFn = typeof getStrictAuthUser === 'function' ? getStrictAuthUser : getAuthUser;
    const user = (cfg.MODE_DEV === 'true' && isLoopbackAddress(remote) && !tokenParam)
      ? getAuthUser(fakeReq)
      : strictFn(fakeReq);

    const wsKey = req.headers['sec-websocket-key'];
    if (!wsKey || !user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = crypto.createHash('sha1').update(`${wsKey}${WS_GUID}`).digest('base64');
    socket.write([
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '\r\n'
    ].join('\r\n'));

    let upstreamWs = null;
    let initialized = false;
    let activeCoursId = null;
    let activePageVisible = 1;
    const pendingFrameWaiters = new Map();

    const resolveFrameWaiter = page => {
      const key = Number(page);
      if (pendingFrameWaiters.has(key)) {
        const w = pendingFrameWaiters.get(key);
        pendingFrameWaiters.delete(key);
        clearTimeout(w.timer);
        w.resolve(true);
        return;
      }
      for (const [k, w] of pendingFrameWaiters.entries()) {
        pendingFrameWaiters.delete(k);
        clearTimeout(w.timer);
        w.resolve(true);
        break;
      }
    };

    const waitForPageFrame = (page, timeoutMs = 1800) => {
      const key = Number(page) || 1;
      return new Promise(resolve => {
        if (pendingFrameWaiters.has(key)) {
          const prev = pendingFrameWaiters.get(key);
          clearTimeout(prev.timer);
          prev.resolve(false);
        }
        const timer = setTimeout(() => {
          pendingFrameWaiters.delete(key);
          resolve(false);
        }, timeoutMs);
        pendingFrameWaiters.set(key, { resolve, timer });
      });
    };

    let cleanup = () => {
      for (const w of pendingFrameWaiters.values()) {
        clearTimeout(w.timer);
        w.resolve(false);
      }
      pendingFrameWaiters.clear();
      if (upstreamWs) {
        try {
          if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
            upstreamWs.close();
          }
        } catch {}
        upstreamWs = null;
      }
      if (!socket.destroyed) {
        try { socket.end(encodeWsFrame(0x8)); } catch {}
        socket.destroy();
      }
    };

    const handleClientMessage = rawJson => {
      let msg;
      try {
        msg = JSON.parse(rawJson);
      } catch {
        return;
      }

      if (msg.type === 'init' && !initialized) {
        initialized = true;
        activeCoursId = msg.cours_id ?? null;
        activePageVisible = Number(msg.page_visible) || 1;

        const freshCfg = loadEnv();
        const apiKey = (freshCfg.GOOGLE_API_KEY || '').trim();
        if (!apiKey || apiKey.includes('votre_cle')) {
          sendWsJson(socket, { type: 'error', error: 'CLE_API_MANQUANTE' });
          return;
        }

        const allowedVoices = new Set((GEMINI_TTS_VOICES || []).map(v => v.id));
        const reqVoice = String(msg.voice || 'Sulafat').replace(/^gemini:/i, '').trim();
        const safeVoice = allowedVoices.has(reqVoice) ? reqVoice : 'Sulafat';
        const allowedLangs = new Set(['fr', 'en', 'es', 'de', 'pt', 'ar', 'auto']);
        const rawLang = String(msg.langue || user.langue || 'fr').toLowerCase().trim();
        const lang = allowedLangs.has(rawLang) ? rawLang : 'fr';
        const ctxText = buildCourseLiveContext(store, activeCoursId, activePageVisible, user.id);
        const brainLiveBrief = buildCognitiveOrchestrationBrief(user.id, activeCoursId);

        const nowMs = Date.now();
        const availableLiveModels = LIVE_MODEL_CANDIDATES.filter(m => (liveModelCooldownUntil.get(m) || 0) <= nowMs);
        const candidateLiveModels = availableLiveModels.length
          ? availableLiveModels
          : ['gemini-2.5-flash-native-audio-latest', 'gemini-2.5-flash-native-audio-preview-12-2025'];

        const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
        let upstreamSetupDone = false;
        let clientClosed = false;

        const origCleanup = cleanup;
        cleanup = () => {
          clientClosed = true;
          origCleanup();
        };

        const connectUpstreamModel = (candidateIdx = 0) => {
          if (clientClosed || socket.destroyed) return;
          const liveModel = candidateLiveModels[candidateIdx];
          if (!liveModel) {
            sendWsJson(socket, { type: 'error', error: 'TOUS_MODELES_LIVE_INDISPONIBLES' });
            sendWsJson(socket, { type: 'closed', code: 1011, reason: 'Live quota exhausted' });
            cleanup();
            return;
          }

          let curWs;
          try {
            curWs = new WebSocket(wsUrl);
          } catch (err) {
            liveModelCooldownUntil.set(liveModel, Date.now() + 5 * 60 * 1000);
            if (candidateIdx + 1 < candidateLiveModels.length) {
              connectUpstreamModel(candidateIdx + 1);
            } else {
              sendWsJson(socket, { type: 'error', error: err.message || 'WS_INIT_FAILED' });
            }
            return;
          }
          upstreamWs = curWs;
          upstreamSetupDone = false;

          curWs.onopen = () => {
            const setupPayload = {
              setup: {
                model: `models/${liveModel}`,
                generationConfig: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName: safeVoice }
                    }
                  }
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                systemInstruction: {
                  parts: [{
                    text: `Tu es WISE, mentor intellectuel chaleureux en appel vocal temps réel avec tableau blanc interactif et accès complet au document de l'apprenant.
${brainLiveBrief}
Parle de manière naturelle, fluide et humaine dans la langue « ${lang} » (zéro emoji, zéro LaTeX lu brut à voix haute).
ACCÈS INTÉGRAL AU DOCUMENT (TEXTE + IMAGE DES PAGES) :
- Tu as une vue d'ensemble complète de toutes les pages du document et tu disposes des outils synchrones \`read_pdf_pages\`, \`point_pdf_page\` et \`search_course_document\` qui lisent n'importe quelle page (1..N) et déclenchent l'affichage visuel de la page.
- INTERDICTION ABSOLUE de dire que tu n'as pas accès à une page, que tu ne peux pas voir le document ou que tu peux seulement scroller, et ne demande JAMAIS à l'apprenant de te dicter l'énoncé d'un exercice présent dans son fichier.
- Dès qu'il cite une page (ex. page 31, page 11), une notion ou un numéro d'exercice, appelle aussitôt \`point_pdf_page\` / \`read_pdf_pages\` (ou \`search_course_document\`), fais défiler son document, lis l'énoncé exact retourné et explique la résolution à voix haute tout en affichant les schémas/étapes avec \`write_equation_step\` et \`draw_whiteboard_diagram\` dans sa VRAIE discipline.
ACCÈS WEB & SCHÉMAS SCIENTIFIQUES EN DIRECT (SANS ALOURDIR LA MACHINE) :
- Dès que la discussion aborde un concept de biologie (SVTEEHB), chimie, physique, géométrie ou sciences nécessitant un vrai schéma annoté, appelle \`fetch_scientific_visual\` pour chercher le schéma sur Wikimedia/bases académiques et l'afficher instantanément.
- Dès que l'élève demande un cours, une épreuve officielle ou séquentielle, un concours, un corrigé ou la méthodologie APC (ex. depuis sujetexa.com, camerecole.org, epreuvesetcorriges.com, scribd.com), appelle \`search_online_courses_and_exams\` ou Google Search pour tirer les éléments utiles en direct sans alourdir l'appareil local.
Outils tableau temps réel :
- \`draw_whiteboard_diagram\` pour tracer tout schéma adapté à la matière active (\`timeline_cycle\`, \`concept_map\`, \`process_flow\`, \`comparison_matrix\`, \`graph_curve\`, \`geometry\`, \`scene_canvas\`, etc.),
- \`animate_parametric_motion\` uniquement si la question porte sur une trajectoire cinématique x(t), y(t),
- \`write_equation_step\` pour poser les calculs, formules ou définitions clés au tableau blanc.

Contexte du cours de ${user.prenom} (${user.pays}, niveau ${user.niveau}) :\n${ctxText}`
                  }]
                },
                tools: [
                  { googleSearch: {} },
                  { functionDeclarations: LIVE_TUTOR_TOOL_DECLARATIONS }
                ]
              }
            };
            curWs.send(JSON.stringify(setupPayload));
          };

          curWs.onmessage = async ev => {
            if (curWs !== upstreamWs) return;
            let rawStr = '';
            try {
              if (typeof ev.data === 'string') rawStr = ev.data;
              else if (ev.data instanceof Blob || typeof ev.data?.text === 'function') rawStr = await ev.data.text();
              else rawStr = Buffer.from(ev.data).toString('utf8');
            } catch {
              return;
            }

            let data;
            try {
              data = JSON.parse(rawStr);
            } catch {
              return;
            }

            if (data.setupComplete) {
              upstreamSetupDone = true;
              sendWsJson(socket, { type: 'setup_complete', model: liveModel, voice: safeVoice });
              return;
            }

            if (data.serverContent) {
              const sc = data.serverContent;
              const audioParts = [];
              for (const part of (sc.modelTurn?.parts || [])) {
                if (part.inlineData?.data) {
                  audioParts.push({
                    mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                    data: part.inlineData.data
                  });
                }
              }
              const groundingChunks = sc.groundingMetadata?.groundingChunks || [];
              if (groundingChunks.length) {
                const webSources = groundingChunks
                  .filter(c => c.web?.uri)
                  .map(c => ({ titre: c.web.title || 'Source web', lien: c.web.uri }))
                  .slice(0, 8);
                if (webSources.length) {
                  sendWsJson(socket, { type: 'web_sources', sources: webSources });
                }
              }
              sendWsJson(socket, {
                type: 'server_content',
                audioParts,
                inputTranscription: sc.inputTranscription?.text || '',
                outputTranscription: sc.outputTranscription?.text || '',
                interrupted: Boolean(sc.interrupted),
                turnComplete: Boolean(sc.turnComplete)
              });
            }

            if (data.toolCall?.functionCalls?.length) {
              const docCalls = [];
              const webCalls = [];
              const boardCalls = [];
              for (const call of data.toolCall.functionCalls) {
                if (DOC_TOOL_NAMES.has(call.name)) docCalls.push(call);
                else if (ASYNC_WEB_TOOL_NAMES.has(call.name)) webCalls.push(call);
                else boardCalls.push(call);
              }

              if (boardCalls.length) {
                sendWsJson(socket, { type: 'tool_call', functionCalls: boardCalls });
              }

              if (docCalls.length || webCalls.length) {
                const actions = [];
                const serverResponses = [];
                const lowTextTargets = [];

                for (const call of docCalls) {
                  const execRes = executeLiveDocumentTool(
                    store,
                    activeCoursId,
                    call.name,
                    call.args || {},
                    activePageVisible,
                    user.id
                  );
                  if (execRes.clientAction) {
                    actions.push(execRes.clientAction);
                    activePageVisible = execRes.targetPage;
                  }
                  if (execRes.lowText && execRes.hasOriginalPdf) {
                    lowTextTargets.push(execRes);
                  }
                  serverResponses.push({
                    id: call.id,
                    name: call.name,
                    response: execRes.response
                  });
                }

                if (webCalls.length) {
                  const webResults = await Promise.all(
                    webCalls.map(call => executeLiveWebTool(call, { store, activeCoursId, user, lang }))
                  );
                  webCalls.forEach((call, idx) => {
                    const resItem = webResults[idx];
                    if (resItem?.clientAction) actions.push(resItem.clientAction);
                    serverResponses.push({
                      id: call.id,
                      name: call.name,
                      response: resItem?.response || { ok: false, erreur: 'Résultat indisponible.' }
                    });
                  });
                }

                if (actions.length) {
                  sendWsJson(socket, { type: 'client_action', actions });
                }

                if (lowTextTargets.length) {
                  const gotFrame = await waitForPageFrame(lowTextTargets[0].targetPage, 1800);
                  if (gotFrame) {
                    for (const resp of serverResponses) {
                      if (resp.response && typeof resp.response === 'object') {
                        resp.response.visual_frame_sent = true;
                      }
                    }
                  }
                }

                if (upstreamWs && upstreamWs.readyState === WebSocket.OPEN) {
                  upstreamWs.send(JSON.stringify({
                    toolResponse: { functionResponses: serverResponses }
                  }));
                }
              }
            }

            if (data.goAway) {
              sendWsJson(socket, { type: 'go_away', timeLeft: data.goAway.timeLeft || '' });
            }
          };

          curWs.onerror = () => {
            if (curWs !== upstreamWs || clientClosed) return;
            if (!upstreamSetupDone && candidateIdx + 1 < candidateLiveModels.length) {
              liveModelCooldownUntil.set(liveModel, Date.now() + 10 * 60 * 1000);
              return;
            }
            sendWsJson(socket, { type: 'error', error: 'LIVE_UPSTREAM_WS_ERROR' });
          };

          curWs.onclose = ev => {
            if (curWs !== upstreamWs || clientClosed) return;
            if (!upstreamSetupDone && ev.code !== 1000) {
              liveModelCooldownUntil.set(liveModel, Date.now() + 30 * 60 * 1000);
              if (candidateIdx + 1 < candidateLiveModels.length) {
                connectUpstreamModel(candidateIdx + 1);
                return;
              }
              sendWsJson(socket, {
                type: 'error',
                code: ev.code,
                error: ev.reason || `Session Live fermée (${ev.code})`
              });
            }
            sendWsJson(socket, { type: 'closed', code: ev.code, reason: ev.reason || '' });
            cleanup();
          };
        };

        connectUpstreamModel(0);
        return;
      }

      if (!upstreamWs || upstreamWs.readyState !== WebSocket.OPEN) return;

      if (msg.type === 'audio' && msg.data) {
        upstreamWs.send(JSON.stringify({
          realtimeInput: {
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' }
          }
        }));
      } else if (msg.type === 'audio_end') {
        upstreamWs.send(JSON.stringify({
          realtimeInput: { audioStreamEnd: true }
        }));
      } else if (msg.type === 'video_frame' && msg.data) {
        upstreamWs.send(JSON.stringify({
          realtimeInput: {
            video: {
              data: String(msg.data),
              mimeType: msg.mimeType || 'image/jpeg'
            }
          }
        }));
        resolveFrameWaiter(msg.page || activePageVisible);
      } else if (msg.type === 'page_changed' && msg.page) {
        activePageVisible = Number(msg.page) || activePageVisible;
      } else if (msg.type === 'text' && msg.text) {
        upstreamWs.send(JSON.stringify({
          realtimeInput: { text: String(msg.text) }
        }));
      } else if (msg.type === 'tool_response' && Array.isArray(msg.functionResponses)) {
        upstreamWs.send(JSON.stringify({
          toolResponse: { functionResponses: msg.functionResponses }
        }));
      }
    };

    const feed = createFrameDecoder(
      handleClientMessage,
      () => cleanup(),
      pingBuf => {
        if (!socket.destroyed && socket.writable) {
          socket.write(encodeWsFrame(0xA, pingBuf));
        }
      }
    );

    socket.on('data', feed);
    socket.on('close', cleanup);
    socket.on('error', cleanup);
  });
}
