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

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const DOC_TOOL_NAMES = new Set(['point_pdf_page', 'read_pdf_pages', 'search_course_document']);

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
  }
];

function resolveActiveLiveCourse(store, coursId) {
  const list = Array.isArray(store?.data?.cours) ? store.data.cours : [];
  if (!list.length) return null;
  if (coursId !== null && coursId !== undefined) {
    const exact = list.find(c => Number(c.id) === Number(coursId));
    if (exact) return exact;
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
export function buildCourseLiveContext(store, coursId, pageVisible = 1) {
  const cours = resolveActiveLiveCourse(store, coursId);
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
export function executeLiveDocumentTool(store, coursId, callName, args = {}, fallbackPage = 1) {
  const cours = resolveActiveLiveCourse(store, coursId);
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

export function attachGeminiLiveWebSocket(httpServer, { loadEnv, store, getAuthUser, isLoopbackAddress, GEMINI_TTS_VOICES }) {
  httpServer.on('upgrade', (req, socket) => {
    let urlObj;
    try {
      urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost:3000'}`);
    } catch {
      socket.destroy();
      return;
    }

    if (urlObj.pathname !== '/ws/live-tutor') {
      socket.destroy();
      return;
    }

    const tokenParam = urlObj.searchParams.get('token') || '';
    const authHeader = tokenParam ? `Bearer ${tokenParam}` : (req.headers.authorization || '');
    const fakeReq = { headers: { ...req.headers, authorization: authHeader }, socket: req.socket };
    const cfg = loadEnv();
    const remote = req.socket?.remoteAddress || '';
    const user = (cfg.MODE_DEV === 'true' && isLoopbackAddress(remote))
      ? getAuthUser(fakeReq)
      : (tokenParam ? getAuthUser(fakeReq) : null);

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

    const cleanup = () => {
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
        const lang = String(msg.langue || user.langue || 'fr');
        const ctxText = buildCourseLiveContext(store, activeCoursId, activePageVisible);

        const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
        try {
          upstreamWs = new WebSocket(wsUrl);
        } catch (err) {
          sendWsJson(socket, { type: 'error', error: err.message || 'WS_INIT_FAILED' });
          return;
        }

        upstreamWs.onopen = () => {
          const setupPayload = {
            setup: {
              model: 'models/gemini-3.8-live',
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
Parle de manière naturelle, fluide et humaine dans la langue « ${lang} » (zéro emoji, zéro LaTeX lu brut à voix haute).
ACCÈS INTÉGRAL AU DOCUMENT (TEXTE + IMAGE DES PAGES) :
- Tu as une vue d'ensemble complète de toutes les pages du document et tu disposes des outils synchrones \`read_pdf_pages\`, \`point_pdf_page\` et \`search_course_document\` qui lisent n'importe quelle page (1..N) et déclenchent l'affichage visuel de la page.
- INTERDICTION ABSOLUE de dire que tu n'as pas accès à une page, que tu ne peux pas voir le document ou que tu peux seulement scroller, et ne demande JAMAIS à l'apprenant de te dicter l'énoncé d'un exercice présent dans son fichier.
- Dès qu'il cite une page (ex. page 31) ou un numéro d'exercice (ex. exercice 13), appelle aussitôt \`point_pdf_page\` / \`read_pdf_pages\` (ou \`search_course_document\`), lis l'énoncé exact retourné et l'image de la page si disponible, explique la résolution à voix haute ET affiche le corrigé détaillé étape par étape sur le tableau blanc avec \`write_equation_step\` et \`draw_whiteboard_diagram\`.
Outils tableau temps réel :
- \`animate_parametric_motion\` pour animer un corps en mouvement x(t), y(t),
- \`draw_whiteboard_diagram\` pour tracer tout schéma vectoriel ou scène disciplinaire,
- \`write_equation_step\` pour poser les calculs, étapes et formules LaTeX du corrigé au tableau blanc.

Contexte du cours de ${user.prenom} (${user.pays}, niveau ${user.niveau}) :\n${ctxText}`
                }]
              },
              tools: [{ functionDeclarations: LIVE_TUTOR_TOOL_DECLARATIONS }]
            }
          };
          upstreamWs.send(JSON.stringify(setupPayload));
        };

        upstreamWs.onmessage = async ev => {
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
            sendWsJson(socket, { type: 'setup_complete', model: 'gemini-3.8-live', voice: safeVoice });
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
            const boardCalls = [];
            for (const call of data.toolCall.functionCalls) {
              if (DOC_TOOL_NAMES.has(call.name)) docCalls.push(call);
              else boardCalls.push(call);
            }

            if (boardCalls.length) {
              sendWsJson(socket, { type: 'tool_call', functionCalls: boardCalls });
            }

            if (docCalls.length) {
              const actions = [];
              const docResponses = [];
              const lowTextTargets = [];

              for (const call of docCalls) {
                const execRes = executeLiveDocumentTool(
                  store,
                  activeCoursId,
                  call.name,
                  call.args || {},
                  activePageVisible
                );
                if (execRes.clientAction) {
                  actions.push(execRes.clientAction);
                  activePageVisible = execRes.targetPage;
                }
                if (execRes.lowText && execRes.hasOriginalPdf) {
                  lowTextTargets.push(execRes);
                }
                docResponses.push({
                  id: call.id,
                  name: call.name,
                  response: execRes.response
                });
              }

              if (actions.length) {
                sendWsJson(socket, { type: 'client_action', actions });
              }

              if (lowTextTargets.length) {
                const gotFrame = await waitForPageFrame(lowTextTargets[0].targetPage, 1800);
                if (gotFrame) {
                  for (const resp of docResponses) {
                    if (resp.response && typeof resp.response === 'object') {
                      resp.response.visual_frame_sent = true;
                    }
                  }
                }
              }

              if (upstreamWs && upstreamWs.readyState === WebSocket.OPEN) {
                upstreamWs.send(JSON.stringify({
                  toolResponse: { functionResponses: docResponses }
                }));
              }
            }
          }

          if (data.goAway) {
            sendWsJson(socket, { type: 'go_away', timeLeft: data.goAway.timeLeft || '' });
          }
        };

        upstreamWs.onerror = err => {
          sendWsJson(socket, { type: 'error', error: err?.message || 'UPSTREAM_WS_ERROR' });
        };

        upstreamWs.onclose = ev => {
          sendWsJson(socket, { type: 'closed', code: ev.code, reason: ev.reason || '' });
          cleanup();
        };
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
