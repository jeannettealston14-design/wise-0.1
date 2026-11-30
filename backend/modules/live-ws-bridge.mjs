// Pont WebSocket temps réel bidirectionnel (RFC 6455 pur Node <-> Gemini 3.8 Live API)
// Permet l'audio continu faible latence, l'interruption naturelle (barge-in) et l'appel d'outils graphiques NON_BLOCKING pendant la parole.
import crypto from 'node:crypto';
import { classifyPageRole } from '../ia.mjs';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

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
    description: 'Écrit une étape de démonstration ou une équation paramétrique en LaTeX au tableau blanc pendant la conversation.',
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
    name: 'point_pdf_page',
    description: 'Met en évidence la vraie page physique du document PDF associée à l’explication.',
    behavior: 'NON_BLOCKING',
    parameters: {
      type: 'OBJECT',
      properties: {
        page: { type: 'INTEGER' },
        excerpt: { type: 'STRING' }
      },
      required: ['page']
    }
  }
];

function buildCourseLiveContext(store, coursId, pageVisible = 1) {
  const cours = (store.data.cours || []).find(c => Number(c.id) === Number(coursId)) || store.data.cours?.[0];
  if (!cours) return 'Aucun document chargé pour le moment.';

  const notions = (store.data.notions || []).filter(n => n.cours_id === cours.id).slice(0, 8);
  const lessonPages = (cours.pages || [])
    .filter(p => classifyPageRole(p.text, p.page) === 'lesson')
    .slice(0, 3);
  const visPage = (cours.pages || []).find(p => Number(p.page) === Number(pageVisible));
  const snippetPages = visPage ? [visPage, ...lessonPages.filter(p => p.page !== visPage.page)].slice(0, 3) : lessonPages;

  return [
    `Cours actif : « ${cours.titre} » (${cours.matiere_detectee || 'Général'}, ${cours.nb_pages} pages).`,
    notions.length ? `Chapitres principaux : ${notions.map(n => `${n.titre} (p.${n.page_debut})`).join(' | ')}` : '',
    snippetPages.map(p => `[PAGE_PDF ${p.page}]\n${String(p.text || '').slice(0, 900)}`).join('\n\n')
  ].filter(Boolean).join('\n');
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

    const cleanup = () => {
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
        const ctxText = buildCourseLiveContext(store, msg.cours_id, msg.page_visible || 1);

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
                  text: `Tu es WISE, mentor intellectuel chaleureux en appel vocal temps réel avec tableau blanc interactif.
Parle de manière naturelle, fluide et humaine dans la langue « ${lang} » (zéro emoji, zéro LaTeX lu brut à voix haute).
DÈS QU'UNE EXPLICATION GAGNE À ÊTRE VUE (schéma de physique, mécanique, trajectoire paramétrique, biologie, chimie, circuit, maths, économie, histoire, organigramme), appelle tes outils NON_BLOCKING PENDANT que tu parles :
- \`animate_parametric_motion\` pour animer un corps en mouvement x(t), y(t),
- \`draw_whiteboard_diagram\` pour tracer tout schéma vectoriel ou scène disciplinaire,
- \`write_equation_step\` pour poser les formules LaTeX étape par étape au tableau,
- \`point_pdf_page\` pour cibler la vraie page du document.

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
            sendWsJson(socket, { type: 'tool_call', functionCalls: data.toolCall.functionCalls });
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
