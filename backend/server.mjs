import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  ROOT_DIR,
  UPLOADS_DIR,
  loadEnv,
  saveApiKeyToEnv,
  hashSecret,
  verifySecret,
  todayISO,
  store,
  computeStreak,
  classifyProgression,
  updateNotionMasteryAfterQuiz,
  updateFlashcardFSRS,
  recordDailyActivity,
  buildDailyPlan,
  reindexCourseChunksFTS5
} from './db.mjs';
import {
  appelerServiceIA,
  streamServiceIA,
  selectRelevantChunks,
  verifyCitationsInCourse,
  tokenizeFr,
  synthesizeSpeechGemini,
  GEMINI_TTS_VOICES
} from './ia.mjs';
import {
  detectSubjectAutomatically,
  extractDeepCourseHierarchy,
  detectDocumentLanguage
} from './deep-analyzer.mjs';
import { MINISTRY_EXAM_PROTOTYPES } from './epreuves-officielles.mjs';

const SUPPORTED_LANG_NAMES = {
  fr: 'French (Français)',
  en: 'English',
  es: 'Spanish (Español)',
  de: 'German (Deutsch)',
  pt: 'Portuguese (Português)',
  ar: 'Arabic (العربية)'
};

function buildBackendLanguageRule(langCode = 'fr') {
  const code = String(langCode || 'fr').toLowerCase().trim();
  if (code === 'auto') {
    return "RÈGLE DE LANGUE : Détecte automatiquement la langue de la demande de l'apprenant et rédige toute ton explication/réponse dans cette même langue, tout en conservant les courts extraits cités du document dans leur langue originale.";
  }
  const target = SUPPORTED_LANG_NAMES[code] || SUPPORTED_LANG_NAMES.fr;
  return `LANGUAGE REQUIREMENT: Write your entire response, explanations, headers, and questions strictly in ${target}, even if the source document is written in another language. Only preserve short verbatim document citations in their original language so page references remain verifiable.`;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf'
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8'
  });
  res.end(JSON.stringify(payload));
}

function readBody(req, maxBytes = 55 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('FICHIER_TROP_LOURD'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON_INVALIDE'));
      }
    });
    req.on('error', reject);
  });
}

function getStrictAuthUser(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (token && store.data.sessions[token]) {
    const sess = store.data.sessions[token];
    if (sess.expiresAt > Date.now()) {
      return store.data.utilisateurs.find(x => x.id === sess.userId) || null;
    }
  }
  return null;
}

function getAuthUser(req) {
  const strict = getStrictAuthUser(req);
  if (strict) return strict;
  // Pour faciliter la démonstration locale immédiate sur les routes standard, repli sur le profil local n°1
  return store.data.utilisateurs[0] || null;
}

function isLoopbackAddress(addr = '') {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

// Section 2.3 — Nettoyage intelligent du texte page par page en conservant le numéro de page
function cleanExtractedPages(rawPages) {
  if (!Array.isArray(rawPages) || rawPages.length === 0) return [];
  const firstLinesFreq = new Map();
  const lastLinesFreq = new Map();

  const splitPages = rawPages.map((p, idx) => {
    const lines = String(p.text || '')
      .replace(/\r/g, '')
      .split('\n')
      .map(l => l.trim())
      .filter(l => l && !/^\d{1,4}$/.test(l) && !/^page\s+\d+(\s*(sur|of|\/)\s*\d+)?$/i.test(l));
    if (lines[0]) firstLinesFreq.set(lines[0], (firstLinesFreq.get(lines[0]) || 0) + 1);
    if (lines.length > 1) {
      const last = lines[lines.length - 1];
      lastLinesFreq.set(last, (lastLinesFreq.get(last) || 0) + 1);
    }
    return { page: Number(p.page) || idx + 1, lines };
  });

  const threshold = Math.max(3, Math.ceil(splitPages.length * 0.5));
  return splitPages.map(p => {
    let lines = [...p.lines];
    if (lines.length > 2 && firstLinesFreq.get(lines[0]) >= threshold) lines.shift();
    if (lines.length > 2 && lastLinesFreq.get(lines[lines.length - 1]) >= threshold) lines.pop();
    const joined = lines
      .join('\n')
      .replace(/-\n([a-zàâçéèêëîïôûùüÿñæœ])/gi, '$1')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
    return { page: p.page, text: joined, douteuse: joined.length < 40 };
  });
}

// Section 2.4 — L'IA choisit le sens (regroupement de blocs numérotés), le CODE calcule les coordonnées et pages !
function buildNumberedBlocks(pages) {
  const blocks = [];
  let offset = 0;
  for (const p of pages) {
    const paras = String(p.text || '').split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
    if (paras.length === 0 && p.text) paras.push(p.text);
    for (const para of paras) {
      const start = offset;
      const end = start + para.length;
      blocks.push({
        num: blocks.length + 1,
        page: p.page,
        text: para,
        start,
        end
      });
      offset = end + 2;
    }
  }
  return blocks;
}

function heuristicNotionsFromBlocks(blocks, titreCours) {
  if (blocks.length === 0) {
    return [{ titre: titreCours || 'Introduction', resume: 'Contenu principal du document.', debut: 1, fin: 1, niveau: 1 }];
  }
  const headingIndices = [];
  blocks.forEach((b, idx) => {
    const firstLine = b.text.split('\n')[0].trim();
    if (
      firstLine.length < 110 &&
      (/^(chapitre|partie|section|module|leçon|thème|\d+(\.\d+)?[\s:.-]|[IVX]+[\s.-])/i.test(firstLine) ||
        (firstLine === firstLine.toUpperCase() && /[A-ZÉÈÊÀ]/.test(firstLine) && firstLine.length > 5))
    ) {
      headingIndices.push(idx);
    }
  });

  const groups = [];
  if (headingIndices.length >= 2) {
    for (let i = 0; i < headingIndices.length && groups.length < 24; i++) {
      const startIdx = headingIndices[i];
      const endIdx = i + 1 < headingIndices.length ? headingIndices[i + 1] - 1 : blocks.length - 1;
      const firstLine = blocks[startIdx].text.split('\n')[0].replace(/^[#\s*-]+/, '').slice(0, 85);
      const snippet = blocks.slice(startIdx, Math.min(endIdx + 1, startIdx + 2)).map(x => x.text).join(' ').replace(/\s+/g, ' ').slice(0, 170);
      groups.push({
        titre: firstLine || `Notion ${groups.length + 1}`,
        resume: snippet + (snippet.length >= 170 ? '…' : ''),
        debut: blocks[startIdx].num,
        fin: blocks[Math.max(startIdx, endIdx)].num,
        niveau: /^\d+\.\d+/.test(firstLine) ? 2 : 1
      });
    }
    if (headingIndices[0] > 0) {
      groups.unshift({
        titre: 'Introduction et repères fondamentaux',
        resume: blocks[0].text.replace(/\s+/g, ' ').slice(0, 160),
        debut: 1,
        fin: blocks[headingIndices[0] - 1].num,
        niveau: 1
      });
    }
  } else {
    const targetCount = Math.min(10, Math.max(3, Math.ceil(blocks.length / 3)));
    const size = Math.max(1, Math.ceil(blocks.length / targetCount));
    for (let i = 0; i < blocks.length; i += size) {
      const slice = blocks.slice(i, i + size);
      const firstSentence = slice[0].text.split(/[.!?\n]/)[0].trim().slice(0, 75);
      groups.push({
        titre: firstSentence.length > 8 ? firstSentence : `Partie ${groups.length + 1} (Page ${slice[0].page})`,
        resume: slice.map(s => s.text).join(' ').replace(/\s+/g, ' ').slice(0, 170),
        debut: slice[0].num,
        fin: slice[slice.length - 1].num,
        niveau: 1
      });
    }
  }
  return groups;
}

// Découpage en morceaux de 3 000 caractères avec chevauchement de 300 (Section 2.5)
function buildChunks3000(pages, notions) {
  const chunks = [];
  let buffer = '';
  let bufferPage = pages[0]?.page || 1;
  let rang = 1;

  for (const p of pages) {
    const addition = `[Page ${p.page}]\n${p.text}\n\n`;
    if (buffer.length + addition.length > 3000 && buffer.length > 0) {
      const notion = notions.find(n => bufferPage >= n.page_debut && bufferPage <= n.page_fin) || notions[0];
      chunks.push({
        rang: rang++,
        page: bufferPage,
        notion_id: notion ? notion.id : null,
        texte: buffer.trim()
      });
      buffer = buffer.slice(-300) + addition;
      bufferPage = p.page;
    } else {
      if (!buffer) bufferPage = p.page;
      buffer += addition;
    }
  }
  if (buffer.trim()) {
    const notion = notions.find(n => bufferPage >= n.page_debut && bufferPage <= n.page_fin) || notions[0];
    chunks.push({
      rang: rang++,
      page: bufferPage,
      notion_id: notion ? notion.id : null,
      texte: buffer.trim()
    });
  }
  return chunks;
}

// Générateurs pédagogiques locaux de secours (100% ancrés dans les pages réelles du PDF !)
function localTutorAnswer({ question, cours, notions, activeNotion, chunks }) {
  const qLower = question.toLowerCase().trim();
  if (/^(bonjour|salut|bonsoir|hello|coucou)\b/.test(qLower)) {
    return {
      texte_reponse: `Bonjour ! Je suis ton tuteur pédagogique pour le cours « ${cours.titre} ». Je peux t'expliquer chaque page simplement, te montrer le passage exact dans ton PDF, générer des fiches de révision, des cartes mémoire, des quiz corrigés ou lancer une composition blanche chronométrée. Sur quelle notion veux-tu travailler ?`,
      provenance: 'cours',
      citations: [],
      notion_principale: activeNotion?.id || notions[0]?.id || null,
      action_interface: 'aucune',
      suggestions: notions.slice(0, 3).map(n => `Explique-moi : ${n.titre}`),
      question_verification: ''
    };
  }
  if (/que sais-tu faire|aide|fonctionnalit/.test(qLower)) {
    return {
      texte_reponse: `Voici comment je t'accompagne sur « ${cours.titre} » : 1) J'explique chaque passage de ton PDF avec renvoi direct à la page et flèche visuelle ; 2) Je crée des résumés structurés, schémas mentaux et fiches personnelles ; 3) Je génère des flashcards à répétition espacée et des quiz sur 20 ; 4) Je t'entraîne en mode Composition chronométrée et par appel vocal.`,
      provenance: 'cours',
      citations: [],
      notion_principale: activeNotion?.id || notions[0]?.id || null,
      action_interface: 'aucune',
      suggestions: ['Fais-moi un résumé de cette notion', 'Lance un quiz sur ce cours', 'Donne un exemple concret'],
      question_verification: ''
    };
  }

  const bestChunk = chunks[0] || { page: 1, texte: cours.pages?.[0]?.text || '' };
  const sentences = bestChunk.texte
    .replace(/^\[Page \d+\]\s*/i, '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map(s => s.trim())
    .filter(s => s.length > 20);

  const keyQuote = sentences[0] || bestChunk.texte.slice(0, 110);
  const details = sentences.slice(0, 4).join(' ');
  const targetNotion = notions.find(n => n.id === bestChunk.notion_id) || activeNotion || notions[0];

  return {
    texte_reponse: `D'après ton cours (Page ${bestChunk.page}, notion « ${targetNotion?.titre || cours.titre} ») :\n\n${details}\n\nEn résumé pratique : retiens bien l'idée directrice de ce passage et vérifie toujours les conditions d'application avant d'utiliser une formule en exercice.`,
    provenance: 'cours',
    citations: [
      {
        extrait: keyQuote.slice(0, 110),
        page: bestChunk.page,
        notion_id: targetNotion?.id || null
      }
    ],
    notion_principale: targetNotion?.id || null,
    action_interface: 'aller_a_passage',
    suggestions: [
      'Explique encore plus simplement',
      'Donne un exercice résolu sur ce passage',
      'Fais-moi un quiz rapide sur cette notion'
    ],
    question_verification: `Peux-tu reformuler avec tes propres mots le point clé présenté à la page ${bestChunk.page} ?`
  };
}

function localGenerateSummary(cours, notion, longueur) {
  const pages = notion
    ? cours.pages.filter(p => p.page >= notion.page_debut && p.page <= notion.page_fin)
    : cours.pages;
  const srcPages = pages.length ? pages : cours.pages.slice(0, 3);
  const lines = srcPages
    .flatMap(p =>
      p.text
        .split(/\n+/)
        .map(l => ({ page: p.page, text: l.trim() }))
        .filter(x => x.text.length > 22)
    );

  const ideesCles = lines.slice(0, longueur === 'court' ? 4 : 7).map(l => `${l.text.slice(0, 150)} (Page ${l.page})`);
  const definitions = lines.filter(l => /définition|est défini|caractérisé|appelle|vaut|principe|loi/i.test(l.text)).slice(0, 4).map(l => `${l.text} (Page ${l.page})`);
  const formules = lines.filter(l => /[=∑Δ²]|cos|sin|\d/.test(l.text)).slice(0, 4).map(l => `${l.text} (Page ${l.page})`);
  const exemples = lines.filter(l => /exemple|application|soit|calcul/i.test(l.text));

  return {
    titre: notion ? `Fiche de révision — ${notion.titre}` : ` Synthèse complète — ${cours.titre}`,
    portee: notion ? notion.titre : 'Cours entier',
    longueur,
    idees_cles: ideesCles.length ? ideesCles : [`Synthèse extraite des pages ${srcPages[0]?.page || 1} à ${srcPages[srcPages.length - 1]?.page || 1}.`],
    definitions: definitions.length ? definitions : ideesCles.slice(0, 2),
    formules_ou_dates: formules.length ? formules : ['Repérer les grandeurs, leurs unités SI et leurs conditions de validité dans le cours.'],
    exemple_resolu: exemples[0] ? `${exemples[0].text} (Page ${exemples[0].page})` : `Application directe des concepts de la page ${srcPages[0]?.page || 1} sur un cas type d'examen.`,
    pieges_frequents: [
      `Oublier de préciser les hypothèses ou le cadre d'application avant d'écrire la relation (Page ${srcPages[0]?.page || 1}).`,
      'Confondre grandeur vectorielle et projection algébrique ou négliger les unités.'
    ]
  };
}

function localGenerateMermaid(cours, notion, typeSchema) {
  const targetNotions = notion ? [notion] : store.data.notions.filter(n => n.cours_id === cours.id).slice(0, 6);
  const safe = s => String(s || '').replace(/["[\](){}]/g, '').slice(0, 32).trim();
  if (typeSchema === 'mindmap') {
    const root = safe(notion ? notion.titre : cours.titre);
    const items = (notion
      ? (cours.pages.find(p => p.page === notion.page_debut)?.text || '').split(/[.\n]/).filter(x => x.trim().length > 12).slice(0, 5)
      : targetNotions.map(n => n.titre)
    ).map(safe);
    return `mindmap\n  root(("${root}"))\n` + items.map((it, i) => `    ("${i + 1}. ${it}")`).join('\n');
  }
  const nodes = targetNotions.length > 1
    ? targetNotions
    : (cours.pages.find(p => p.page === (notion?.page_debut || 1))?.text || '')
        .split(/[.\n]/)
        .filter(s => s.trim().length > 15)
        .slice(0, 5)
        .map((s, idx) => ({ id: idx + 1, titre: s.trim(), page_debut: notion?.page_debut || 1 }));

  let code = `flowchart TD\n  R["${safe(notion ? notion.titre : cours.titre)}"]\n`;
  nodes.slice(0, 6).forEach((n, idx) => {
    code += `  N${idx}["${safe(n.titre)} (p.${n.page_debut || 1})"]\n  R --> N${idx}\n`;
  });
  return code;
}

function localGenerateFlashcards(cours, notions) {
  const cards = [];
  for (const n of notions) {
    const pageObj = cours.pages.find(p => p.page === n.page_debut) || cours.pages[0];
    const sentences = String(pageObj?.text || '')
      .split(/(?<=[.!?])\s+|\n+/)
      .map(s => s.trim())
      .filter(s => s.length > 25);
    cards.push({
      notion_id: n.id,
      page_source: pageObj?.page || 1,
      recto: `Explique l'idée essentielle et les règles associées à : « ${n.titre} »`,
      verso: (sentences.slice(0, 2).join(' ') || n.resume).slice(0, 240)
    });
    if (sentences[2]) {
      cards.push({
        notion_id: n.id,
        page_source: pageObj?.page || 1,
        recto: `Complète ou justifie ce point clé du cours (Page ${pageObj?.page || 1}) sur « ${n.titre} » : quelle conséquence pratique retenir ?`,
        verso: sentences.slice(2, 4).join(' ').slice(0, 240)
      });
    }
  }
  return cards.slice(0, 20);
}

function localGenerateQuiz(cours, notions, nbQuestions = 5, difficulte = 'mixte') {
  const questions = [];
  const pool = notions.length ? notions : [{ id: null, titre: cours.titre, resume: '', page_debut: 1 }];

  for (let i = 0; i < nbQuestions; i++) {
    const n = pool[i % pool.length];
    const pageObj = cours.pages.find(p => p.page === n.page_debut) || cours.pages[i % cours.pages.length] || { page: 1, text: cours.texte_nettoye };
    const sentences = String(pageObj.text || '')
      .split(/(?<=[.!?])\s+|\n+/)
      .map(s => s.trim())
      .filter(s => s.length > 30 && s.length < 210);

    const truth = sentences[i % Math.max(1, sentences.length)] || n.resume || `Concept clé étudié à la page ${pageObj.page}.`;
    const otherNotions = pool.filter(x => x.id !== n.id);
    const d1 = otherNotions[0]?.resume
      ? `Cette propriété s'applique uniquement sans condition de référentiel ni conservation : ${otherNotions[0].titre}.`
      : 'La grandeur reste toujours nulle quelle que soit la sollicitation extérieure appliquée au système.';
    const d2 = 'La relation est indépendante des conditions initiales, des unités et du référentiel choisi.';
    const d3 = 'Le phénomène produit systématiquement un gain spontané sans apport ni transformation extérieure.';

    const bonne = truth.slice(0, 155);
    const choix = [bonne, d1.slice(0, 155), d2, d3].sort((a, b) => a.localeCompare(b));

    questions.push({
      id: i + 1,
      enonce: `D'après le cours sur « ${n.titre} » (Page ${pageObj.page}), quelle affirmation correspond exactement à l'enseignement du document ?`,
      type: 'qcm',
      choix,
      bonne_reponse: bonne,
      explication: `Ce point est explicitement établi à la page ${pageObj.page} dans la section « ${n.titre} ». Vérifie toujours les hypothèses du cours avant de conclure.`,
      notion_id: n.id,
      notion_titre: n.titre,
      page_source: pageObj.page,
      difficulte: difficulte === 'mixte' ? ((i % 3) + 1) : (difficulte === 'facile' ? 1 : difficulte === 'difficile' ? 3 : 2)
    });
  }
  return questions;
}

// Contrôle qualité strict des questions de quiz côté serveur (Section 4.5)
function validateQuizQuestions(rawQuestions, cours, notions, count) {
  const maxPage = cours.nb_pages || cours.pages?.length || 1;
  const valid = [];
  for (const q of rawQuestions || []) {
    if (!q || !q.enonce || !Array.isArray(q.choix) || q.choix.length !== 4) continue;
    const uniqueChoices = new Set(q.choix.map(c => String(c).trim()));
    if (uniqueChoices.size !== 4) continue;
    const bonne = String(q.bonne_reponse || '').trim();
    if (!uniqueChoices.has(bonne)) continue;
    const page = Math.min(maxPage, Math.max(1, Number(q.page_source) || 1));
    const notion = notions.find(n => n.id === Number(q.notion_id)) || notions.find(n => page >= n.page_debut && page <= n.page_fin) || notions[0];
    valid.push({
      id: valid.length + 1,
      enonce: String(q.enonce).trim(),
      type: 'qcm',
      choix: Array.from(uniqueChoices),
      bonne_reponse: bonne,
      explication: String(q.explication || `Référence : Page ${page} du cours.`).trim(),
      notion_id: notion?.id || null,
      notion_titre: notion?.titre || cours.titre,
      page_source: page,
      difficulte: Number(q.difficulte) || 2
    });
  }
  if (valid.length < count) {
    const supplement = localGenerateQuiz(cours, notions, count - valid.length);
    supplement.forEach(s => {
      valid.push({ ...s, id: valid.length + 1 });
    });
  }
  return valid.slice(0, count);
}

const server = http.createServer(async (req, res) => {
  const reqOrigin = req.headers.origin;
  const corsOrigin = (reqOrigin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(reqOrigin))
    ? reqOrigin
    : 'http://localhost:3000';
  res.setHeader('Access-Control-Allow-Origin', corsOrigin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost:3000'}`);
  const pathname = urlObj.pathname;

  try {
    // ================= ROUTES API =================
    if (pathname === '/api/sante' && req.method === 'GET') {
      const cfg = loadEnv();
      const key = cfg.GOOGLE_API_KEY || '';
      return sendJson(res, 200, {
        statut: 'ok',
        heure_serveur: Date.now(),
        modele_ia: cfg.MODELE_IA,
        paiement_mode: cfg.PAIEMENT_MODE,
        cle_configuree: Boolean(key && !key.includes('votre_cle')),
        type_cle: key.startsWith('AQ.') ? 'Vertex Express (AQ.*)' : key.startsWith('AIza') ? 'Google AI Studio (AIza*)' : (key ? 'Personnalisée' : 'Aucune')
      });
    }

    // Configuration sécurisée de la clé API en local (.env uniquement)
    if (pathname === '/api/config/cle' && req.method === 'POST') {
      const body = await readBody(req);
      const cfg = saveApiKeyToEnv(body.api_key, body.modele_ia);
      const user = getAuthUser(req);
      let testStatut = 'enregistree';
      let detail = 'Clé enregistrée dans .env local.';
      if (body.tester) {
        const testRes = await appelerServiceIA({
          utilisateur: user,
          fonction: 'test_connexion_cle',
          roleSysteme: 'Réponds uniquement par "Connexion Gemini opérationnelle."',
          contexte: '',
          tache: 'Bonjour, confirme la connexion en une courte phrase.',
          fallbackFn: () => 'Mode local prêt (vérifiez la clé AI Studio commençant par AIza... si vous souhaitez les appels cloud directs).'
        });
        testStatut = testRes.mode === 'gemini' ? 'gemini_actif' : 'secours_local';
        detail = testRes.mode === 'gemini' ? testRes.data : `Mode local actif (${testRes.avertissement || 'clé non reconnue par endpoint standard'})`;
      }
      return sendJson(res, 200, {
        ok: true,
        modele_ia: cfg.MODELE_IA,
        test_statut: testStatut,
        detail
      });
    }

    // Authentification locale (Section 1.1)
    if (pathname === '/api/auth/inscription' && req.method === 'POST') {
      const { prenom, telephone, pays = 'CM', niveau = 'Terminale', annee_naissance = 2005, code_secret } = await readBody(req);
      const cleanPhone = String(telephone || '').replace(/\s+/g, '');
      if (!prenom || cleanPhone.length < 8 || String(code_secret || '').length < 4) {
        return sendJson(res, 400, { erreur: 'Vérifie ton prénom, ton numéro (8 à 15 chiffres) et ton code secret (4 à 6 chiffres).' });
      }
      if (new Date().getFullYear() - Number(annee_naissance) < 18) {
        return sendJson(res, 403, { erreur: "Conformément aux conditions d'utilisation de l'API IA en pilote (Section 9.1), l'inscription est réservée aux étudiants majeurs (18 ans et plus)." });
      }
      if (store.data.utilisateurs.some(u => u.telephone === cleanPhone)) {
        return sendJson(res, 409, { erreur: 'Ce numéro a déjà un compte.' });
      }
      const user = {
        id: store.nextId('utilisateur'),
        prenom: String(prenom).trim(),
        telephone: cleanPhone,
        pays,
        niveau,
        annee_naissance: Number(annee_naissance),
        code_hash: hashSecret(code_secret),
        formule: 'gratuite',
        cree_le: new Date().toISOString()
      };
      store.data.utilisateurs.push(user);
      const dossierId = store.nextId('dossier');
      store.data.dossiers.push({ id: dossierId, utilisateur_id: user.id, parent_id: null, nom: 'Physique', type: 'dossier' });
      store.data.cahiers.push({ id: store.nextId('cahier'), utilisateur_id: user.id, dossier_id: dossierId, nom: 'Cours principaux' });
      const token = crypto.randomBytes(24).toString('hex');
      store.data.sessions[token] = { userId: user.id, expiresAt: Date.now() + 30 * 86400 * 1000 };
      store.save();
      return sendJson(res, 201, { token, utilisateur: { id: user.id, prenom: user.prenom, telephone: user.telephone, pays: user.pays, niveau: user.niveau, formule: user.formule } });
    }

    if (pathname === '/api/auth/connexion' && req.method === 'POST') {
      const { telephone, code_secret } = await readBody(req);
      const cleanPhone = String(telephone || '').replace(/\s+/g, '');
      const lock = store.data.login_attempts[cleanPhone];
      if (lock && lock.lockedUntil > Date.now()) {
        const minLeft = Math.ceil((lock.lockedUntil - Date.now()) / 60000);
        return sendJson(res, 429, { erreur: `Compte temporairement bloqué après 5 essais. Réessaie dans ${minLeft} min.` });
      }
      const user = store.data.utilisateurs.find(u => u.telephone === cleanPhone);
      if (!user || !verifySecret(code_secret, user.code_hash)) {
        const fails = (lock?.fails || 0) + 1;
        store.data.login_attempts[cleanPhone] = {
          fails,
          lockedUntil: fails >= 5 ? Date.now() + 10 * 60000 : 0
        };
        store.save();
        return sendJson(res, 401, { erreur: `Code incorrect, il te reste ${Math.max(0, 5 - fails)} essai(s).` });
      }
      delete store.data.login_attempts[cleanPhone];
      const token = crypto.randomBytes(24).toString('hex');
      store.data.sessions[token] = { userId: user.id, expiresAt: Date.now() + 30 * 86400 * 1000 };
      store.save();
      return sendJson(res, 200, { token, utilisateur: { id: user.id, prenom: user.prenom, telephone: user.telephone, pays: user.pays, niveau: user.niveau, formule: user.formule } });
    }

    // Session locale sécurisée (opaque Bearer token en mode dev loopback, sans jamais exposer de clé API)
    if (pathname === '/api/auth/session-locale' && req.method === 'POST') {
      const cfg = loadEnv();
      const remoteAddr = req.socket?.remoteAddress || '';
      if (cfg.MODE_DEV !== 'true' || !isLoopbackAddress(remoteAddr)) {
        return sendJson(res, 403, { erreur: 'Auto-session locale autorisée uniquement sur localhost en mode développement.' });
      }
      const userLocal = store.data.utilisateurs[0];
      if (!userLocal) return sendJson(res, 404, { erreur: 'Aucun profil utilisateur local.' });
      const token = crypto.randomBytes(24).toString('hex');
      store.data.sessions[token] = { userId: userLocal.id, expiresAt: Date.now() + 30 * 86400 * 1000 };
      store.save();
      return sendJson(res, 200, {
        token,
        utilisateur: { id: userLocal.id, prenom: userLocal.prenom, niveau: userLocal.niveau, pays: userLocal.pays, formule: userLocal.formule }
      });
    }

    const user = getAuthUser(req);
    if (!user) return sendJson(res, 401, { erreur: 'Non authentifié.' });

    // Mise à jour persistante de la langue choisie par l'utilisateur
    if (pathname === '/api/utilisateur/langue' && req.method === 'POST') {
      const { langue } = await readBody(req);
      const code = String(langue || '').toLowerCase().trim();
      const allowed = new Set(['fr', 'en', 'es', 'de', 'pt', 'ar', 'auto']);
      if (!allowed.has(code)) {
        return sendJson(res, 400, { erreur: 'Code langue non supporté.' });
      }
      user.langue = code;
      store.save();
      return sendJson(res, 200, { ok: true, langue: code });
    }

    // Route critique désactivée : aucune clé API ne quitte jamais le serveur backend
    if (pathname === '/api/config/cle-locale' && req.method === 'GET') {
      return sendJson(res, 410, {
        erreur: 'Route désactivée pour sécurité : les appels IA transitent exclusivement par le serveur backend (/api/ia/generer).'
      });
    }

    // Relais IA sécurisé côté backend (authentification Bearer stricte requise)
    if (pathname === '/api/ia/generer' && req.method === 'POST') {
      const strictUser = getStrictAuthUser(req);
      if (!strictUser) {
        return sendJson(res, 401, { erreur: 'Authentification requise (jeton Bearer manquant ou expiré).' });
      }
      const body = await readBody(req);
      const {
        systemInstruction = 'Assistant pédagogique WISE bienveillant et rigoureux.',
        userPrompt = '',
        imageBase64 = null,
        jsonSchema = null,
        useWebSearch = false,
        temperature = 0.4,
        fonction = 'appel_ia_frontend'
      } = body;

      if (!String(userPrompt || '').trim()) {
        return sendJson(res, 400, { erreur: 'userPrompt est requis.' });
      }

      try {
        const iaRes = await appelerServiceIA({
          utilisateur: strictUser,
          fonction,
          roleSysteme: systemInstruction,
          contexte: '',
          tache: userPrompt,
          jsonSchema,
          useWebSearch: Boolean(useWebSearch),
          imageBase64,
          temperature
        });
        return sendJson(res, 200, {
          ok: true,
          data: iaRes.data,
          rawText: iaRes.rawText || (typeof iaRes.data === 'string' ? iaRes.data : JSON.stringify(iaRes.data)),
          sourcesWeb: iaRes.sourcesWeb || [],
          modele: iaRes.modele || 'gemini',
          fournisseur: 'backend-gemini-interactions',
          duree_ms: iaRes.dureeMs
        });
      } catch (err) {
        return sendJson(res, 502, { erreur: `Indisponibilité temporaire Gemini : ${err.message}` });
      }
    }

    // Synthèse vocale neuronale humaine Gemini 3.8 Flash TTS (zéro voix robotique navigateur)
    if (pathname === '/api/voix/synthese' && req.method === 'POST') {
      const body = await readBody(req);
      const texte = String(body?.texte || '').trim();
      const voix = String(body?.voix || 'Sulafat').trim();
      const langue = String(body?.langue || user.langue || 'fr').trim();

      if (!texte) {
        return sendJson(res, 400, { ok: false, erreur: 'Le paramètre texte est requis.' });
      }

      try {
        const tts = await synthesizeSpeechGemini({ text: texte, voice: voix, language: langue });
        return sendJson(res, 200, {
          ok: true,
          mime_type: tts.mime_type,
          audio_base64: tts.audio_base64,
          voix: tts.voice,
          voix_disponibles: GEMINI_TTS_VOICES,
          modele: tts.modele,
          cache: Boolean(tts.cache)
        });
      } catch (err) {
        return sendJson(res, 502, { ok: false, erreur: `Synthèse vocale indisponible : ${err.message}` });
      }
    }

    // Enregistrement d'une réponse générée directement par Gemini depuis le navigateur + vérification stricte des citations PDF
    const matchEnreg = pathname.match(/^\/api\/conversations\/(\d+)\/enregistrer$/);
    if (matchEnreg && req.method === 'POST') {
      const convId = Number(matchEnreg[1]);
      const conv = store.data.conversations.find(c => c.id === convId && c.utilisateur_id === user.id);
      if (!conv) return sendJson(res, 404, { erreur: 'Conversation introuvable.' });

      const body = await readBody(req);
      const {
        texte_eleve,
        reponse_structuree = {},
        sources_web = [],
        prisme_cognitif = 'learnlm_socratique',
        fournisseur = 'gemini-direct-browser',
        modele = 'gemini-4-hydrogen',
        duree_ms = 500,
        tokens_entree = 0,
        tokens_sortie = 0
      } = body;

      const cours = store.data.cours.find(c => c.id === conv.cours_id);
      const notions = store.data.notions.filter(n => n.cours_id === cours.id);

      const userMsg = {
        id: store.nextId('message'),
        conversation_id: conv.id,
        role: 'eleve',
        texte_reponse: String(texte_eleve || '').trim(),
        prisme_cognitif,
        cree_le: new Date().toISOString()
      };
      store.data.messages.push(userMsg);

      const verifiedCitations = verifyCitationsInCourse(reponse_structuree.citations || [], cours, notions, {
        allowExercises: /\b(exercice|exo|probleme|corrige)\b/i.test(String(texte_eleve || '')),
        allowToc: /\b(sommaire|table des matieres)\b/i.test(String(texte_eleve || ''))
      });
      let provenance = reponse_structuree.provenance || 'cours';
      let actionInterface = reponse_structuree.action_interface || (verifiedCitations.length > 0 ? 'aller_a_passage' : 'aucune');

      if ((reponse_structuree.citations?.length || 0) > 0 && verifiedCitations.length === 0) {
        actionInterface = 'aucune';
        if (provenance === 'cours') provenance = 'mixte';
      }

      const tutorMsg = {
        id: store.nextId('message'),
        conversation_id: conv.id,
        role: 'tuteur',
        texte_reponse: reponse_structuree.texte_reponse || '',
        provenance,
        citations: verifiedCitations,
        notion_principale: reponse_structuree.notion_principale || verifiedCitations[0]?.notion_id || notions[0]?.id || null,
        action_interface: actionInterface,
        suggestions: (reponse_structuree.suggestions || []).slice(0, 3),
        question_verification: reponse_structuree.question_verification || '',
        sources_web: Array.isArray(sources_web) ? sources_web.slice(0, 4) : [],
        mode_ia: fournisseur,
        cree_le: new Date().toISOString()
      };
      store.data.messages.push(tutorMsg);

      // Mise à jour évolutive du profil neuro-cognitif de l'apprenant
      if (!store.data.profils_cognitifs) store.data.profils_cognitifs = {};
      const prof = store.data.profils_cognitifs[user.id] || {
        analogies_utilisees: {},
        interactions_totales: 0,
        derniere_notion_exploree: null,
        indice_metacognitif: 68
      };
      prof.interactions_totales += 1;
      prof.analogies_utilisees[prisme_cognitif] = (prof.analogies_utilisees[prisme_cognitif] || 0) + 1;
      prof.derniere_notion_exploree = tutorMsg.notion_principale;
      prof.indice_metacognitif = Math.min(98, prof.indice_metacognitif + 1);
      store.data.profils_cognitifs[user.id] = prof;

      const now = new Date().toISOString();
      store.data.journal_ia.unshift({
        id: store.nextId('journal_ia'),
        utilisateur_id: user.id,
        fonction: `tuteur_${prisme_cognitif}`,
        texte_envoye: String(texte_eleve || '').slice(0, 500),
        reponse: String(tutorMsg.texte_reponse || '').slice(0, 800),
        duree_ms,
        statut: 'succes',
        erreur: null,
        cree_le: now
      });
      store.data.journal_cout.unshift({
        id: store.nextId('journal_cout'),
        utilisateur_id: user.id,
        fonction: `tuteur_${prisme_cognitif}`,
        fournisseur,
        modele,
        tokens_entree,
        tokens_sortie,
        cout_estime: Number(((tokens_entree * 0.0000003) + (tokens_sortie * 0.0000012)).toFixed(6)),
        duree_ms,
        statut: 'succes',
        version_prompt: 'v2.0-learnlm',
        cree_le: now
      });

      recordDailyActivity(user.id, { addMessages: 1 });
      store.save();
      return sendJson(res, 200, { message_eleve: userMsg, message_tuteur: tutorMsg, profil_cognitif: prof });
    }

    if (pathname === '/api/profil-cognitif' && req.method === 'GET') {
      if (!store.data.profils_cognitifs) store.data.profils_cognitifs = {};
      const prof = store.data.profils_cognitifs[user.id] || {
        analogies_utilisees: { learnlm_socratique: 3, football: 1 },
        interactions_totales: store.data.messages.length,
        indice_metacognitif: 72
      };
      const tentatives = store.data.tentatives_quiz.filter(t => t.utilisateur_id === user.id);
      return sendJson(res, 200, { profil: prof, tentatives });
    }

    // Accueil complet en une seule requête (Section 1.3 & 1.5)
    if (pathname === '/api/accueil' && req.method === 'GET') {
      const budget = Number(urlObj.searchParams.get('minutes')) || 60;
      const { streak, septDerniersJours } = computeStreak(user.id);
      const planDuJour = buildDailyPlan(user.id, budget);
      const userDossiers = store.data.dossiers.filter(d => d.utilisateur_id === user.id);
      const userCours = store.data.cours.filter(c => c.utilisateur_id === user.id && c.statut === 'pret');

      const progressionParMatiere = userDossiers.map(d => {
        const coursIds = new Set(userCours.filter(c => c.dossier_id === d.id).map(c => c.id));
        const notionsDossier = store.data.notions.filter(n => coursIds.has(n.cours_id));
        if (notionsDossier.length === 0) {
          return { dossier_id: d.id, matiere: d.nom, pourcentage: 0, nb_notions: 0, etat: 'non_evaluee' };
        }
        let sum = 0;
        let obsTotal = 0;
        for (const n of notionsDossier) {
          const p = store.data.progression_notions.find(x => x.utilisateur_id === user.id && x.notion_id === n.id);
          sum += p ? p.maitrise : 0;
          obsTotal += p ? (p.nb_observations || 0) : 0;
        }
        return {
          dossier_id: d.id,
          matiere: d.nom,
          pourcentage: Math.round((sum / notionsDossier.length) * 100),
          nb_notions: notionsDossier.length,
          etat: obsTotal === 0 ? 'non_evaluee' : 'evaluee'
        };
      });

      const themes = [];
      for (const c of userCours) {
        const d = userDossiers.find(x => x.id === c.dossier_id);
        for (const n of store.data.notions.filter(x => x.cours_id === c.id)) {
          const p = store.data.progression_notions.find(x => x.utilisateur_id === user.id && x.notion_id === n.id);
          const statut = classifyProgression(p);
          themes.push({
            notion_id: n.id,
            cours_id: c.id,
            cours_titre: c.titre,
            matiere: d?.nom || 'Cours',
            titre: n.titre,
            pourcentage: Math.round((statut.maitrise || 0) * 100),
            etat: statut.etat,
            label: statut.label,
            nb_observations: p?.nb_observations || 0
          });
        }
      }
      themes.sort((a, b) => a.pourcentage - b.pourcentage);

      const actToday = store.data.activite_jours.find(a => a.utilisateur_id === user.id && a.jour === todayISO()) || {
        minutes_etude: 0,
        nb_quiz: 0,
        nb_messages: 0
      };

      return sendJson(res, 200, {
        utilisateur: { id: user.id, prenom: user.prenom, niveau: user.niveau, pays: user.pays, formule: user.formule, langue: user.langue || 'fr' },
        serie: streak,
        sept_derniers_jours: septDerniersJours,
        activite_aujourdhui: actToday,
        plan_du_jour: planDuJour,
        progression_matieres: progressionParMatiere,
        comprehension_themes: themes,
        examens: store.data.examens.filter(e => e.utilisateur_id === user.id),
        nb_cours: userCours.length
      });
    }

    // Bibliothèque : Dossiers, Cahiers & Cours (Section 1.4)
    if (pathname === '/api/bibliotheque' && req.method === 'GET') {
      const dossiers = store.data.dossiers.filter(d => d.utilisateur_id === user.id);
      const cahiers = store.data.cahiers.filter(c => c.utilisateur_id === user.id);
      const cours = store.data.cours
        .filter(c => c.utilisateur_id === user.id)
        .map(c => {
          const ns = store.data.notions.filter(n => n.cours_id === c.id);
          const avg = ns.length
            ? ns.reduce((acc, n) => {
                const p = store.data.progression_notions.find(x => x.utilisateur_id === user.id && x.notion_id === n.id);
                return acc + (p?.maitrise || 0);
              }, 0) / ns.length
            : 0;
          return {
            id: c.id,
            dossier_id: c.dossier_id,
            cahier_id: c.cahier_id,
            titre: c.titre,
            type_fichier: c.type_fichier,
            statut: c.statut,
            etape: c.etape,
            progression_import: c.progression_import,
            nb_pages: c.nb_pages,
            nb_notions: ns.length,
            maitrise_pct: Math.round(avg * 100),
            cree_le: c.cree_le
          };
        });
      return sendJson(res, 200, { dossiers, cahiers, cours });
    }

    if (pathname === '/api/dossiers' && req.method === 'POST') {
      const { nom } = await readBody(req);
      if (!nom?.trim()) return sendJson(res, 400, { erreur: 'Nom de matière requis.' });
      const d = { id: store.nextId('dossier'), utilisateur_id: user.id, parent_id: null, nom: nom.trim(), type: 'dossier' };
      store.data.dossiers.push(d);
      const c = { id: store.nextId('cahier'), utilisateur_id: user.id, dossier_id: d.id, nom: 'Cahier principal' };
      store.data.cahiers.push(c);
      store.save();
      return sendJson(res, 201, { dossier: d, cahier: c });
    }

    if (pathname.startsWith('/api/dossiers/') && req.method === 'DELETE') {
      const id = Number(pathname.split('/').pop());
      store.data.dossiers = store.data.dossiers.filter(d => !(d.id === id && d.utilisateur_id === user.id));
      store.data.cahiers = store.data.cahiers.filter(c => !(c.dossier_id === id && c.utilisateur_id === user.id));
      store.data.cours = store.data.cours.filter(c => !(c.dossier_id === id && c.utilisateur_id === user.id));
      store.save();
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/cahiers' && req.method === 'POST') {
      const { dossier_id, nom } = await readBody(req);
      if (!nom?.trim()) return sendJson(res, 400, { erreur: 'Nom du cahier requis.' });
      const c = { id: store.nextId('cahier'), utilisateur_id: user.id, dossier_id: Number(dossier_id), nom: nom.trim() };
      store.data.cahiers.push(c);
      store.save();
      return sendJson(res, 201, { cahier: c });
    }

    // Import de cours PDF / Texte avec pipeline complet (Volume 2)
    if (pathname === '/api/cours' && req.method === 'POST') {
      const body = await readBody(req);
      const { titre, dossier_id, cahier_id, type_fichier = 'pdf', pages_extraites = [], pdf_base64 = null } = body;

      if (!Array.isArray(pages_extraites) || pages_extraites.length === 0) {
        return sendJson(res, 400, { erreur: "Je n'arrive pas à lire ce fichier ou il ne contient aucun texte exploitable." });
      }
      if (pages_extraites.length > 200) {
        return sendJson(res, 400, { erreur: 'Ce document dépasse la limite de 200 pages configurée. Découpe-le par chapitre pour une étude optimale.' });
      }

      const rawCombined = pages_extraites.map(p => p.text || '').join('\n');
      const empreinte = crypto.createHash('sha256').update(rawCombined).digest('hex');
      const existing = store.data.cours.find(c => c.utilisateur_id === user.id && c.empreinte === empreinte);
      if (existing) {
        return sendJson(res, 200, { doublon: true, message: 'Tu as déjà ce cours dans ta bibliothèque.', cours_id: existing.id });
      }

      let savedFilename = null;
      if (pdf_base64) {
        const cleanB64 = String(pdf_base64).replace(/^data:application\/pdf;base64,/, '');
        const buf = Buffer.from(cleanB64, 'base64');
        if (buf.length > 50 * 1024 * 1024) {
          return sendJson(res, 413, { erreur: 'Fichier trop lourd (max 50 Mo). Découpe-le ou compresse-le.' });
        }
        // Vérification de la signature binaire %PDF- (Section 9.6)
        if (buf.slice(0, 4).toString('ascii') === '%PDF') {
          savedFilename = `${crypto.randomUUID()}.pdf`;
          fs.writeFileSync(path.join(UPLOADS_DIR, savedFilename), buf);
        }
      }

      const cleanedPages = cleanExtractedPages(pages_extraites);
      const fullCleanedText = cleanedPages.map(p => `[Page ${p.page}]\n${p.text}`).join('\n\n').slice(0, 500000);
      if (fullCleanedText.replace(/\s+/g, '').length < 20) {
        return sendJson(res, 422, { erreur: "Texte vide ou illisible (PDF scanné sans couche texte). Essaie un PDF contenant du texte sélectionnable." });
      }

      const coursId = store.nextId('cours');
      let targetDossier = null;
      const requestedDossierId = dossier_id === 'auto' || dossier_id === '' || dossier_id === null || dossier_id === undefined
        ? null
        : Number(dossier_id);

      if (requestedDossierId) {
        targetDossier = store.data.dossiers.find(d => d.id === requestedDossierId && d.utilisateur_id === user.id) || null;
      }
      if (!targetDossier) {
        const autoSubject = detectSubjectAutomatically(titre || '', fullCleanedText);
        targetDossier = store.data.dossiers.find(
          d => d.utilisateur_id === user.id && d.nom.toLowerCase() === autoSubject.toLowerCase()
        );
        if (!targetDossier) {
          targetDossier = {
            id: store.nextId('dossier'),
            utilisateur_id: user.id,
            parent_id: null,
            nom: autoSubject,
            type: 'dossier'
          };
          store.data.dossiers.push(targetDossier);
        }
      }

      const targetDossierId = targetDossier.id;
      let targetCahier = cahier_id
        ? store.data.cahiers.find(c => c.id === Number(cahier_id) && c.utilisateur_id === user.id)
        : store.data.cahiers.find(c => c.dossier_id === targetDossierId && c.utilisateur_id === user.id);
      if (!targetCahier) {
        targetCahier = {
          id: store.nextId('cahier'),
          utilisateur_id: user.id,
          dossier_id: targetDossierId,
          nom: 'Cahier principal'
        };
        store.data.cahiers.push(targetCahier);
      }
      const targetCahierId = targetCahier.id;

      const detectedLang = detectDocumentLanguage(fullCleanedText);

      const newCours = {
        id: coursId,
        utilisateur_id: user.id,
        dossier_id: targetDossierId,
        cahier_id: targetCahierId,
        matiere_detectee: targetDossier.nom,
        langue_detectee: detectedLang,
        titre: (titre || 'Nouveau cours PDF').trim(),
        type_fichier,
        statut: 'en_cours',
        etape: 'decoupage_notions',
        progression_import: 55,
        nb_pages: cleanedPages.length,
        empreinte,
        chemin_fichier: savedFilename,
        pages: cleanedPages,
        texte_nettoye: fullCleanedText,
        cree_le: new Date().toISOString()
      };
      store.data.cours.push(newCours);
      store.save();

      // Traitement asynchrone rapide en arrière-plan (Analyse hiérarchique profonde + Gemini + Indexation FTS5)
      (async () => {
        try {
          const deepHierarchy = extractDeepCourseHierarchy(cleanedPages, newCours.titre);
          const createdNotions = [];

          if (Array.isArray(deepHierarchy) && deepHierarchy.length >= 3) {
            for (const item of deepHierarchy.slice(0, 35)) {
              const nObj = {
                id: store.nextId('notion'),
                cours_id: coursId,
                code: item.code || '',
                titre: String(item.titre || 'Notion').trim().slice(0, 120),
                resume: String(item.resume || '').trim().slice(0, 260),
                page_debut: item.page_debut || 1,
                page_fin: Math.max(item.page_debut || 1, item.page_fin || item.page_debut || 1),
                debut_char: 0,
                fin_char: 0,
                niveau: item.niveau || 1,
                parent_id: null,
                lecons: item.lecons || [],
                formules: item.formules || [],
                figures: item.figures || [],
                definitions: item.definitions || []
              };
              store.data.notions.push(nObj);
              store.data.progression_notions.push({
                id: store.nextId('notion'),
                utilisateur_id: user.id,
                notion_id: nObj.id,
                maitrise: 0,
                nb_observations: 0,
                nb_succes_consecutifs: 0,
                nb_erreurs: 0,
                derniere_revision: null,
                prochaine_revision: todayISO()
              });
              createdNotions.push(nObj);
            }
          } else {
            const blocks = buildNumberedBlocks(cleanedPages);
            const sampleBlocksText = blocks
              .slice(0, 80)
              .map(b => `[Bloc ${b.num} | Page ${b.page}] ${b.text.slice(0, 260)}`)
              .join('\n');

            const iaNotionsRes = await appelerServiceIA({
              utilisateur: user,
              fonction: 'decoupage_notions',
              roleSysteme: "Tu es un ingénieur pédagogique. Regroupe les blocs numérotés d'un cours en 4 à 15 notions claires sans rien inventer hors du cours.",
              contexte: sampleBlocksText,
              tache: `Regroupe les blocs numérotés de 1 à ${Math.min(blocks.length, 80)} en notions successives cohérentes.`,
              jsonSchema: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    titre: { type: 'STRING' },
                    resume: { type: 'STRING' },
                    debut: { type: 'INTEGER' },
                    fin: { type: 'INTEGER' },
                    niveau: { type: 'INTEGER' }
                  },
                  required: ['titre', 'resume', 'debut', 'fin', 'niveau']
                }
              },
              fallbackFn: () => heuristicNotionsFromBlocks(blocks, newCours.titre)
            });

            const rawGroups = Array.isArray(iaNotionsRes.data) && iaNotionsRes.data.length >= 2
              ? iaNotionsRes.data
              : heuristicNotionsFromBlocks(blocks, newCours.titre);

            for (const g of rawGroups.slice(0, 30)) {
              const bStart = blocks[Math.max(0, Math.min(blocks.length - 1, (Number(g.debut) || 1) - 1))] || blocks[0];
              const bEnd = blocks[Math.max(0, Math.min(blocks.length - 1, (Number(g.fin) || bStart?.num || 1) - 1))] || bStart;
              const nObj = {
                id: store.nextId('notion'),
                cours_id: coursId,
                titre: String(g.titre || 'Notion').trim().slice(0, 110),
                resume: String(g.resume || '').trim().slice(0, 260),
                page_debut: bStart ? bStart.page : 1,
                page_fin: bEnd ? Math.max(bStart.page, bEnd.page) : 1,
                debut_char: bStart ? bStart.start : 0,
                fin_char: bEnd ? bEnd.end : 0,
                niveau: Number(g.niveau) === 2 ? 2 : 1,
                parent_id: null
              };
              store.data.notions.push(nObj);
              store.data.progression_notions.push({
                id: store.nextId('notion'),
                utilisateur_id: user.id,
                notion_id: nObj.id,
                maitrise: 0,
                nb_observations: 0,
                nb_succes_consecutifs: 0,
                nb_erreurs: 0,
                derniere_revision: null,
                prochaine_revision: todayISO()
              });
              createdNotions.push(nObj);
            }
          }

          newCours.etape = 'indexation';
          newCours.progression_import = 85;

          const chunks = buildChunks3000(cleanedPages, createdNotions);
          const indexedRows = [];
          for (const ch of chunks) {
            const mRow = {
              id: store.nextId('morceau'),
              cours_id: coursId,
              notion_id: ch.notion_id,
              rang: ch.rang,
              page: ch.page,
              texte: ch.texte,
              embedding: null
            };
            store.data.morceaux.push(mRow);
            indexedRows.push(mRow);
          }
          reindexCourseChunksFTS5(coursId, indexedRows);

          // Création automatique de la conversation d'accueil (Section 3.4)
          const convId = store.nextId('conversation');
          store.data.conversations.push({
            id: convId,
            utilisateur_id: user.id,
            cours_id: coursId,
            resume: '',
            cree_le: new Date().toISOString()
          });
          store.data.messages.push({
            id: store.nextId('message'),
            conversation_id: convId,
            role: 'tuteur',
            texte_reponse: `J'ai lu ton cours « ${newCours.titre} ». Il contient ${createdNotions.length} notions réparties sur ${newCours.nb_pages} page(s). Par où veux-tu commencer ?`,
            provenance: 'cours',
            citations: createdNotions[0]
              ? [{ extrait: createdNotions[0].titre, page: createdNotions[0].page_debut, notion_id: createdNotions[0].id }]
              : [],
            notion_principale: createdNotions[0]?.id || null,
            action_interface: 'aucune',
            suggestions: createdNotions.slice(0, 3).map(n => n.titre),
            question_verification: '',
            sources_web: [],
            cree_le: new Date().toISOString()
          });

          // Pré-génération initiale de cartes mémoire pour que l'élève puisse réviser immédiatement
          const initCards = localGenerateFlashcards(newCours, createdNotions);
          for (const c of initCards) {
            store.data.cartes.push({
              id: store.nextId('carte'),
              utilisateur_id: user.id,
              cours_id: coursId,
              notion_id: c.notion_id,
              recto: c.recto,
              verso: c.verso,
              page_source: c.page_source,
              facilite: 2.5,
              intervalle_jours: 0,
              prochaine_revision: todayISO()
            });
          }

          newCours.statut = 'pret';
          newCours.etape = 'pret';
          newCours.progression_import = 100;
          store.save();
        } catch (err) {
          newCours.statut = 'erreur';
          newCours.etape = 'erreur';
          newCours.erreur = err.message;
          store.save();
        }
      })();

      return sendJson(res, 202, {
        cours_id: coursId,
        dossier_id: targetDossierId,
        matiere_detectee: targetDossier.nom,
        langue_detectee: detectedLang,
        statut: newCours.statut,
        etape: newCours.etape,
        progression: newCours.progression_import
      });
    }

    // Suivi d'import GET /api/cours/:id/etat
    const matchEtat = pathname.match(/^\/api\/cours\/(\d+)\/etat$/);
    if (matchEtat && req.method === 'GET') {
      const c = store.data.cours.find(x => x.id === Number(matchEtat[1]) && x.utilisateur_id === user.id);
      if (!c) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      return sendJson(res, 200, { id: c.id, statut: c.statut, etape: c.etape, progression: c.progression_import, erreur: c.erreur || null });
    }

    // Téléchargement sécurisé du PDF original (Section 3.3 & 9.6)
    const matchPdf = pathname.match(/^\/api\/cours\/(\d+)\/original$/);
    if (matchPdf && req.method === 'GET') {
      const c = store.data.cours.find(x => x.id === Number(matchPdf[1]) && x.utilisateur_id === user.id);
      if (!c || !c.chemin_fichier) return sendJson(res, 404, { erreur: 'Fichier PDF original non disponible pour ce cours de démonstration.' });
      const fullPath = path.join(UPLOADS_DIR, path.basename(c.chemin_fichier));
      if (!fs.existsSync(fullPath)) return sendJson(res, 404, { erreur: 'Fichier introuvable.' });
      res.writeHead(200, { 'Content-Type': 'application/pdf' });
      return fs.createReadStream(fullPath).pipe(res);
    }

    // Détail complet d'un cours pour l'Écran d'étude (Volume 3)
    const matchCours = pathname.match(/^\/api\/cours\/(\d+)$/);
    if (matchCours && req.method === 'GET') {
      const coursId = Number(matchCours[1]);
      const c = store.data.cours.find(x => x.id === coursId && x.utilisateur_id === user.id);
      if (!c) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      const notions = store.data.notions
        .filter(n => n.cours_id === coursId)
        .map(n => {
          const p = store.data.progression_notions.find(x => x.utilisateur_id === user.id && x.notion_id === n.id);
          return { ...n, progression: classifyProgression(p) };
        });
      let conv = store.data.conversations.find(cv => cv.cours_id === coursId && cv.utilisateur_id === user.id);
      if (!conv) {
        conv = { id: store.nextId('conversation'), utilisateur_id: user.id, cours_id: coursId, resume: '', cree_le: new Date().toISOString() };
        store.data.conversations.push(conv);
        store.save();
      }
      const messages = store.data.messages.filter(m => m.conversation_id === conv.id);
      const notes = store.data.notes_perso.filter(np => np.cours_id === coursId && np.utilisateur_id === user.id);
      const resumes = store.data.resumes.filter(r => r.cours_id === coursId);
      const schemas = store.data.schemas.filter(s => s.cours_id === coursId);
      const cartes = store.data.cartes.filter(ca => ca.cours_id === coursId && ca.utilisateur_id === user.id);
      return sendJson(res, 200, {
        cours: c,
        notions,
        conversation: conv,
        messages,
        notes_perso: notes,
        resumes,
        schemas,
        cartes_count: cartes.length,
        has_original_pdf: Boolean(c.chemin_fichier)
      });
    }

    // Streaming SSE temps réel du Tuteur LearnLM + FTS5 + Anti-béquille (Phase 1)
    const matchStream = pathname.match(/^\/api\/conversations\/(\d+)\/stream$/);
    if (matchStream && req.method === 'POST') {
      const convId = Number(matchStream[1]);
      const conv = store.data.conversations.find(c => c.id === convId && c.utilisateur_id === user.id);
      if (!conv) return sendJson(res, 404, { erreur: 'Conversation introuvable.' });

      const body = await readBody(req);
      const {
        texte,
        notion_active_id = null,
        page_visible = 1,
        mode_vocal = false,
        prisme_cognitif = 'learnlm_socratique',
        prisme_prompt = '',
        directive_calibration = '',
        langue = user.langue || 'fr',
        image_base64 = null
      } = body;

      if (!String(texte || '').trim()) {
        return sendJson(res, 400, { erreur: 'Message vide.' });
      }

      const cours = store.data.cours.find(c => c.id === conv.cours_id);
      const notions = store.data.notions.filter(n => n.cours_id === cours.id);
      const morceaux = store.data.morceaux.filter(m => m.cours_id === cours.id);
      const activeNotion = notions.find(n => n.id === Number(notion_active_id)) || notions[0] || null;

      const userMsg = {
        id: store.nextId('message'),
        conversation_id: conv.id,
        role: 'eleve',
        texte_reponse: String(texte).trim(),
        prisme_cognitif,
        cree_le: new Date().toISOString()
      };
      store.data.messages.push(userMsg);

      const relevantChunks = selectRelevantChunks(cours, morceaux, texte, 6);
      const visiblePageObj = (cours.pages || []).find(p => p.page === Number(page_visible));
      const chunkPages = new Set(relevantChunks.map(m => Number(m.page)));
      const contextBlocks = relevantChunks.map(m => `[PAGE_PDF ${m.page}]\n${m.texte}`);
      if (visiblePageObj && !chunkPages.has(visiblePageObj.page)) {
        contextBlocks.unshift(`[PAGE_PDF ${visiblePageObj.page} (actuellement affichée)]\n${visiblePageObj.text.slice(0, 2600)}`);
      }
      const courseContext = cours.texte_nettoye.length <= 45000
        ? (cours.pages || []).map(p => `[PAGE_PDF ${p.page}]\n${p.text}`).join('\n\n---\n\n').slice(0, 45000)
        : contextBlocks.join('\n\n---\n\n').slice(0, 26000);

      const recentHistory = store.data.messages
        .filter(m => m.conversation_id === conv.id)
        .slice(-10)
        .map(m => `${m.role === 'eleve' ? 'Apprenant' : 'Tuteur'}: ${m.texte_reponse}`)
        .join('\n');

      const styleDirective = mode_vocal
        ? 'MODE CONVERSATION VOCALE HUMAINE : exprime-toi en 3 à 4 phrases fluides, chaleureuses et naturelles comme un vrai mentor à voix haute ; prononce toute relation en mots naturels (jamais de LaTeX brut, ni de puces, ni de tirets).'
        : 'Écris dans un français vivant, structuré et fluide, avec formules LaTeX ($...$ ou $$...$$) si utile, et ZÉRO emoji.';
      const langRule = buildBackendLanguageRule(langue);

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive'
      });

      const sendSse = (event, payload) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
      };

      const streamRes = await streamServiceIA({
        utilisateur: user,
        fonction: mode_vocal ? 'tuteur_appel_vocal_sse' : 'tuteur_chat_sse',
        roleSysteme: `Tu es WISE, un mentor intellectuel mûr, humaniste et d'une grande clarté d'esprit, aligné sur LearnLM et la médiation cognitive de Feuerstein.
Avant de répondre, prends un vrai recul réflexif sur ce que l'apprenant cherche à saisir en profondeur et sur l'erreur subtile qu'il pourrait faire.

ÉVOLUTION COGNITIVE EN 4 PHASES FLUIDES (sans jamais afficher de titres mécaniques "Phase 1/2/3/4") :
1. Accueil & Intuition humaine : ouvre par une image simple, parlante et ancrée dans le réel avant tout formalisme.
2. Modélisation claire & ancrée dans le cours : explique le pourquoi causal en t'appuyant sur le passage exact de la leçon (toujours utiliser le numéro de page entre crochets [PAGE_PDF X] — jamais le numéro imprimé s'il diffère, et éviter de citer le sommaire ou les exercices sauf si l'apprenant demande un exercice). Ne récite jamais mot à mot.
3. Échange diagnostique vivant : plutôt qu'un questionnaire froid, pose une question courte, naturelle et bienveillante (ou propose une piste à compléter si c'est un exercice) pour sentir si le raisonnement tient debout, et adapte ton explication s'il hésite.
4. Envol & autonomie : dès que la base est comprise, invite doucement à un léger cas limite ou transfert.

RÈGLES STRICTES :
- Distinction explicite des sources : insère une courte citation fidèle du document sous la forme exacte : D'après votre cours (Page X) : « extrait exact de 6 à 14 mots ». Pour tout apport extérieur, précise « Complément scientifique : ... ».
- ${styleDirective}
- ${langRule}
${directive_calibration ? `Calibration & phase active : ${directive_calibration}` : ''}
${prisme_prompt ? `Angle cognitif : ${prisme_prompt}` : ''}
${mode_vocal ? '- Ne mets PAS de bloc « Vérification active : » figé en vocal : glisse ton questionnement naturellement dans la dernière phrase.' : '- En mode texte, tu peux conclure par une brève ligne douce « Vérification active : ... » avec une question précise et humaine.'}`,
        contexte: courseContext,
        tache: `Notion active : ${activeNotion ? `${activeNotion.titre} (p.${activeNotion.page_debut})` : 'Aucune'} | Page visible : ${page_visible}\nHistorique récent :\n${recentHistory}\n\nDemande de l'apprenant : ${texte}`,
        imageBase64: image_base64 || null,
        temperature: 0.42,
        onDelta: chunkText => {
          sendSse('delta', { text: chunkText });
        },
        fallbackFn: () => {
          const fallbackObj = localTutorAnswer({
            question: texte,
            cours,
            notions,
            activeNotion,
            chunks: relevantChunks.length ? relevantChunks : (visiblePageObj ? [{ page: visiblePageObj.page, texte: visiblePageObj.text }] : [])
          });
          const pNum = fallbackObj.citations?.[0]?.page || page_visible || 1;
          const cite = fallbackObj.citations?.[0]?.extrait || activeNotion?.titre || '';
          return `${fallbackObj.texte_reponse}${cite ? `\n\nD'après votre cours (Page ${pNum}) : « ${cite} »` : ''}${fallbackObj.question_verification ? `\n\nVérification active : ${fallbackObj.question_verification}` : ''}`;
        }
      });

      const fullReply = String(streamRes.text || '').trim();
      const candidateCitations = [];
      const quoteMatches = [...fullReply.matchAll(/(?:PAGE_PDF|Page|p\.)\s*(\d{1,3})[^«\n]{0,30}«([^»]{6,140})»/gi)];
      for (const m of quoteMatches) {
        candidateCitations.push({ page: Number(m[1]), extrait: m[2].trim() });
      }
      if (candidateCitations.length === 0) {
        const plainQuotes = [...fullReply.matchAll(/«([^»]{8,140})»/g)];
        for (const m of plainQuotes) {
          candidateCitations.push({ page: Number(relevantChunks[0]?.page || page_visible) || 1, extrait: m[1].trim() });
        }
      }

      const citOpts = {
        preferredPages: relevantChunks.map(c => Number(c.page)),
        allowExercises: /\b(exercice|exo|probleme|corrige|entrainement|td|tp)\b/i.test(texte),
        allowToc: /\b(sommaire|table des matieres|plan du livre)\b/i.test(texte)
      };

      let verifiedCitations = verifyCitationsInCourse(candidateCitations, cours, notions, citOpts);
      if (verifiedCitations.length === 0 && (relevantChunks[0] || visiblePageObj)) {
        const refChunk = relevantChunks[0] || { page: visiblePageObj.page, texte: visiblePageObj.text, notion_id: activeNotion?.id };
        const bestLine = String(refChunk.texte || '')
          .split(/\n+/)
          .map(l => l.trim())
          .find(l => l.length >= 16 && l.length <= 120 && !/^\[\s*(?:PAGE_PDF|Page)/i.test(l));
        if (bestLine) {
          verifiedCitations = verifyCitationsInCourse([{ page: refChunk.page || 1, extrait: bestLine, notion_id: refChunk.notion_id }], cours, notions, citOpts);
        }
      }

      const verifMatch = fullReply.match(/Vérification active\s*:\s*(.+)$/im);
      const qVerif = verifMatch ? verifMatch[1].trim().slice(0, 220) : '';
      const cleanBody = qVerif ? fullReply.replace(/\n*Vérification active\s*:\s*.+$/im, '').trim() : fullReply;

      const hasExt = /complément scientifique|hors cours|en ligne/i.test(fullReply);
      const provenance = verifiedCitations.length > 0 ? (hasExt ? 'mixte' : 'cours') : 'connaissance_generale';

      const tutorMsg = {
        id: store.nextId('message'),
        conversation_id: conv.id,
        role: 'tuteur',
        texte_reponse: cleanBody,
        provenance,
        citations: verifiedCitations,
        notion_principale: verifiedCitations[0]?.notion_id || activeNotion?.id || null,
        action_interface: verifiedCitations.length > 0 ? 'aller_a_passage' : 'aucune',
        suggestions: [
          'Donne un exemple chiffré appliqué',
          'Pose-moi un exercice sans aide sur ce point',
          'Résume l’essentiel en 3 points clés'
        ],
        question_verification: qVerif,
        sources_web: [],
        mode_ia: streamRes.mode,
        modele: streamRes.modele,
        cree_le: new Date().toISOString()
      };
      store.data.messages.push(tutorMsg);
      recordDailyActivity(user.id, { addMessages: 1 });
      store.save();

      sendSse('done', {
        message_eleve: userMsg,
        message_tuteur: tutorMsg,
        mode_ia: streamRes.mode,
        modele: streamRes.modele
      });
      res.end();
      return;
    }

    // Envoi d'une question au Tuteur avec citations vérifiées et provenance (Section 3.5)
    const matchMsg = pathname.match(/^\/api\/conversations\/(\d+)\/messages$/);
    if (matchMsg && req.method === 'POST') {
      const convId = Number(matchMsg[1]);
      const conv = store.data.conversations.find(c => c.id === convId && c.utilisateur_id === user.id);
      if (!conv) return sendJson(res, 404, { erreur: 'Conversation introuvable.' });

      const cfg = loadEnv();
      const actToday = store.data.activite_jours.find(a => a.utilisateur_id === user.id && a.jour === todayISO());
      const limit = user.formule === 'gratuite' ? Number(cfg.LIMITE_MESSAGES_PAR_JOUR || 100) : 1000;
      if ((actToday?.nb_messages || 0) >= limit) {
        return sendJson(res, 429, { erreur: "Tu as atteint ta limite de messages du jour. Reviens demain ou passe à la formule supérieure dans l'onglet Abonnement." });
      }

      const { texte, notion_active_id = null, page_visible = 1, autoriser_web = true, mode_vocal = false, langue = user.langue || 'fr' } = await readBody(req);
      if (!texte?.trim()) return sendJson(res, 400, { erreur: 'Message vide.' });

      const cours = store.data.cours.find(c => c.id === conv.cours_id);
      const notions = store.data.notions.filter(n => n.cours_id === cours.id);
      const morceaux = store.data.morceaux.filter(m => m.cours_id === cours.id);
      const activeNotion = notions.find(n => n.id === Number(notion_active_id)) || notions[0] || null;

      const userMsg = {
        id: store.nextId('message'),
        conversation_id: conv.id,
        role: 'eleve',
        texte_reponse: texte.trim(),
        cree_le: new Date().toISOString()
      };
      store.data.messages.push(userMsg);

      // Section 2.5 : < 60 000 caractères -> tout le cours ; sinon top 6 morceaux les plus proches
      const relevantChunks = selectRelevantChunks(cours, morceaux, texte, 6);
      const courseContext = cours.texte_nettoye.length <= 60000
        ? (cours.pages || []).map(p => `[PAGE_PDF ${p.page}]\n${p.text}`).join('\n\n---\n\n')
        : relevantChunks.map(m => `[PAGE_PDF ${m.page}]\n${m.texte}`).join('\n\n---\n\n');

      const recentHistory = store.data.messages
        .filter(m => m.conversation_id === conv.id)
        .slice(-8)
        .map(m => `${m.role === 'eleve' ? 'Élève' : 'Tuteur'}: ${m.texte_reponse}`)
        .join('\n');

      const vocalRule = mode_vocal
        ? `MODE APPEL VOCAL ACTIF : réponds en 2 à 4 phrases courtes, fluides à lire à voix haute, sans liste à puces ni symboles lourds.\n${buildBackendLanguageRule(langue)}`
        : `Explique clairement avec un exemple concret.\n${buildBackendLanguageRule(langue)}`;

      const iaRes = await appelerServiceIA({
        utilisateur: user,
        fonction: mode_vocal ? 'tuteur_appel_vocal' : 'tuteur_chat',
        roleSysteme: `Tu es un tuteur pédagogique bienveillant pour ${user.prenom} (niveau ${user.niveau}, pays ${user.pays}). Appuie-toi d'abord sur le cours de l'élève, cite l'extrait exact mot pour mot et le numéro de page, et indique honnêtement la provenance ("cours", "connaissance_generale", "web" ou "mixte"). Ne réponds jamais simplement "ce n'est pas dans le document" : si la notion dépasse le cours, explique-la utilement en indiquant "connaissance_generale".\n${buildBackendLanguageRule(langue)}`,
        contexte: courseContext,
        tache: `Notion active : ${activeNotion ? `${activeNotion.titre} (p.${activeNotion.page_debut})` : 'Aucune'} | Page visible : ${page_visible}\nHistorique récent :\n${recentHistory}\n\nQuestion de l'élève : ${texte}`,
        regles: vocalRule,
        jsonSchema: {
          type: 'OBJECT',
          properties: {
            texte_reponse: { type: 'STRING' },
            provenance: { type: 'STRING', enum: ['cours', 'connaissance_generale', 'web', 'mixte'] },
            citations: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  extrait: { type: 'STRING' },
                  page: { type: 'INTEGER' },
                  notion_id: { type: 'INTEGER' }
                },
                required: ['extrait', 'page']
              }
            },
            notion_principale: { type: 'INTEGER' },
            action_interface: { type: 'STRING', enum: ['aucune', 'aller_a_passage', 'surligner'] },
            suggestions: { type: 'ARRAY', items: { type: 'STRING' } },
            question_verification: { type: 'STRING' }
          },
          required: ['texte_reponse', 'provenance', 'citations', 'action_interface', 'suggestions']
        },
        useWebSearch: Boolean(autoriser_web),
        fallbackFn: () => localTutorAnswer({ question: texte, cours, notions, activeNotion, chunks: relevantChunks })
      });

      const structured = iaRes.data || {};
      const verifiedCitations = verifyCitationsInCourse(structured.citations || [], cours, notions, {
        preferredPages: relevantChunks.map(c => Number(c.page)),
        allowExercises: /\b(exercice|exo|probleme|corrige|entrainement|td|tp)\b/i.test(texte),
        allowToc: /\b(sommaire|table des matieres|plan du livre)\b/i.test(texte)
      });
      let provenance = structured.provenance || 'cours';
      let actionInterface = structured.action_interface || 'aucune';

      // Règle critique Section 3.5 : si l'IA prétend citer le cours mais que l'extrait est introuvable, on retire la citation et l'action !
      if ((structured.citations?.length || 0) > 0 && verifiedCitations.length === 0) {
        actionInterface = 'aucune';
        if (provenance === 'cours') provenance = 'connaissance_generale';
      } else if (verifiedCitations.length > 0 && actionInterface === 'aucune') {
        actionInterface = 'aller_a_passage';
      }

      const tutorMsg = {
        id: store.nextId('message'),
        conversation_id: conv.id,
        role: 'tuteur',
        texte_reponse: structured.texte_reponse || 'Voici mon explication sur ce passage.',
        provenance,
        citations: verifiedCitations,
        notion_principale: structured.notion_principale || verifiedCitations[0]?.notion_id || activeNotion?.id || null,
        action_interface: actionInterface,
        suggestions: (structured.suggestions || []).slice(0, 3),
        question_verification: structured.question_verification || '',
        sources_web: iaRes.sourcesWeb || [],
        mode_ia: iaRes.mode,
        cree_le: new Date().toISOString()
      };
      store.data.messages.push(tutorMsg);
      recordDailyActivity(user.id, { addMessages: 1 });
      store.save();

      return sendJson(res, 200, { message_eleve: userMsg, message_tuteur: tutorMsg });
    }

    // Signalement d'une réponse (Section 3.5 & 9.4)
    if (pathname === '/api/signalements' && req.method === 'POST') {
      const { message_id, motif = 'reponse_incorrecte' } = await readBody(req);
      store.data.signalements.push({ id: Date.now(), utilisateur_id: user.id, message_id, motif, cree_le: new Date().toISOString() });
      store.save();
      return sendJson(res, 201, { ok: true });
    }

    // Résumés structurés (Section 4.2)
    if (pathname === '/api/resumes' && req.method === 'POST') {
      const { cours_id, notion_id = null, longueur = 'detaille', regenerer = false, langue = user.langue || 'fr' } = await readBody(req);
      const cours = store.data.cours.find(c => c.id === Number(cours_id) && c.utilisateur_id === user.id);
      if (!cours) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      const notion = notion_id ? store.data.notions.find(n => n.id === Number(notion_id) && n.cours_id === cours.id) : null;

      if (!regenerer) {
        const cached = store.data.resumes.find(
          r => r.cours_id === cours.id && r.notion_id === (notion?.id || null) && r.longueur === longueur && r.empreinte_source === cours.empreinte && (r.langue || 'fr') === langue
        );
        if (cached) return sendJson(res, 200, { resume: cached, cache: true });
      }

      const targetPages = notion
        ? cours.pages.filter(p => p.page >= notion.page_debut && p.page <= notion.page_fin)
        : cours.pages;
      const ctx = targetPages.map(p => `[Page ${p.page}]\n${p.text}`).join('\n\n').slice(0, 45000);

      const iaRes = await appelerServiceIA({
        utilisateur: user,
        fonction: 'generation_resume',
        roleSysteme: `Tu rédiges des fiches de révision rigoureuses basées EXCLUSIVEMENT sur le cours fourni. Chaque point indique sa référence (Page X).\n${buildBackendLanguageRule(langue)}`,
        contexte: ctx,
        tache: `Produis un résumé ${longueur === 'court' ? 'court et synthétique (10 lignes max)' : 'détaillé et complet'} pour ${notion ? `la notion « ${notion.titre} »` : `le cours entier « ${cours.titre} »`}.`,
        jsonSchema: {
          type: 'OBJECT',
          properties: {
            titre: { type: 'STRING' },
            idees_cles: { type: 'ARRAY', items: { type: 'STRING' } },
            definitions: { type: 'ARRAY', items: { type: 'STRING' } },
            formules_ou_dates: { type: 'ARRAY', items: { type: 'STRING' } },
            exemple_resolu: { type: 'STRING' },
            pieges_frequents: { type: 'ARRAY', items: { type: 'STRING' } }
          },
          required: ['titre', 'idees_cles', 'definitions', 'formules_ou_dates', 'exemple_resolu', 'pieges_frequents']
        },
        fallbackFn: () => localGenerateSummary(cours, notion, longueur)
      });

      const saved = {
        id: store.nextId('fiche'),
        cours_id: cours.id,
        notion_id: notion?.id || null,
        longueur,
        langue,
        empreinte_source: cours.empreinte,
        ...iaRes.data,
        cree_le: new Date().toISOString()
      };
      store.data.resumes = store.data.resumes.filter(
        r => !(r.cours_id === cours.id && r.notion_id === saved.notion_id && r.longueur === longueur && (r.langue || 'fr') === langue)
      );
      store.data.resumes.unshift(saved);
      store.save();
      return sendJson(res, 200, { resume: saved, cache: false });
    }

    // Notes personnelles de l'élève ("faire des fiches de notes")
    if (pathname === '/api/notes' && req.method === 'POST') {
      const { id, cours_id, notion_id = null, titre, contenu } = await readBody(req);
      if (id) {
        const existing = store.data.notes_perso.find(n => n.id === Number(id) && n.utilisateur_id === user.id);
        if (existing) {
          existing.titre = String(titre || 'Note').trim();
          existing.contenu = String(contenu || '');
          existing.modifie_le = new Date().toISOString();
          store.save();
          return sendJson(res, 200, { note: existing });
        }
      }
      const note = {
        id: store.nextId('fiche'),
        utilisateur_id: user.id,
        cours_id: Number(cours_id),
        notion_id: notion_id ? Number(notion_id) : null,
        titre: String(titre || 'Nouvelle fiche de notes').trim(),
        contenu: String(contenu || ''),
        modifie_le: new Date().toISOString()
      };
      store.data.notes_perso.unshift(note);
      store.save();
      return sendJson(res, 201, { note });
    }

    // Schémas Mermaid (Section 4.3)
    if (pathname === '/api/schemas' && req.method === 'POST') {
      const { cours_id, notion_id = null, type_schema = 'flowchart' } = await readBody(req);
      const cours = store.data.cours.find(c => c.id === Number(cours_id) && c.utilisateur_id === user.id);
      if (!cours) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      const notion = notion_id ? store.data.notions.find(n => n.id === Number(notion_id) && n.cours_id === cours.id) : null;
      const ctx = (notion
        ? cours.pages.filter(p => p.page >= notion.page_debut && p.page <= notion.page_fin)
        : cours.pages.slice(0, 6)
      ).map(p => `[Page ${p.page}] ${p.text}`).join('\n');

      const iaRes = await appelerServiceIA({
        utilisateur: user,
        fonction: 'generation_schema_mermaid',
        roleSysteme: 'Génère uniquement du code Mermaid valide (maximum 10 noeuds, libellés courts de 5 mots max, tous les libellés entre guillemets).',
        contexte: ctx.slice(0, 20000),
        tache: `Écris un diagramme Mermaid de type ${type_schema === 'mindmap' ? 'mindmap' : 'flowchart TD'} résumant ${notion ? notion.titre : cours.titre}.`,
        jsonSchema: {
          type: 'OBJECT',
          properties: { code_mermaid: { type: 'STRING' }, titre: { type: 'STRING' } },
          required: ['code_mermaid', 'titre']
        },
        fallbackFn: () => ({
          titre: `Schéma — ${notion ? notion.titre : cours.titre}`,
          code_mermaid: localGenerateMermaid(cours, notion, type_schema)
        })
      });

      const schemaObj = {
        id: store.nextId('fiche'),
        cours_id: cours.id,
        notion_id: notion?.id || null,
        type_schema,
        titre: iaRes.data.titre || 'Schéma conceptuel',
        code_mermaid: String(iaRes.data.code_mermaid || '').replace(/```mermaid|```/g, '').trim(),
        cree_le: new Date().toISOString()
      };
      store.data.schemas.unshift(schemaObj);
      store.save();
      return sendJson(res, 200, { schema: schemaObj });
    }

    // Cartes mémoire / Flashcards (Section 4.4)
    const matchCartes = pathname.match(/^\/api\/cours\/(\d+)\/cartes$/);
    if (matchCartes && req.method === 'GET') {
      const coursId = Number(matchCartes[1]);
      const notionId = urlObj.searchParams.get('notion_id');
      let cartes = store.data.cartes.filter(c => c.cours_id === coursId && c.utilisateur_id === user.id);
      if (notionId) cartes = cartes.filter(c => c.notion_id === Number(notionId));
      const today = todayISO();
      const aRevoir = cartes.filter(c => !c.prochaine_revision || c.prochaine_revision <= today).slice(0, 20);
      return sendJson(res, 200, { cartes_seance: aRevoir.length ? aRevoir : cartes.slice(0, 20), total_cartes: cartes.length });
    }

    if (matchCartes && req.method === 'POST') {
      const coursId = Number(matchCartes[1]);
      const { notion_id = null } = await readBody(req);
      const cours = store.data.cours.find(c => c.id === coursId && c.utilisateur_id === user.id);
      if (!cours) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      const notions = notion_id
        ? store.data.notions.filter(n => n.id === Number(notion_id) && n.cours_id === coursId)
        : store.data.notions.filter(n => n.cours_id === coursId);

      const iaRes = await appelerServiceIA({
        utilisateur: user,
        fonction: 'generation_flashcards',
        roleSysteme: 'Crée des cartes mémoire pédagogiques (une seule idée par carte, question ouverte au recto, réponse de 3 lignes max au verso, page source exacte).',
        contexte: cours.texte_nettoye.slice(0, 35000),
        tache: `Génère 10 cartes mémoire couvrant : ${notions.map(n => `${n.titre} (id=${n.id}, p.${n.page_debut})`).join(', ')}.`,
        jsonSchema: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              notion_id: { type: 'INTEGER' },
              page_source: { type: 'INTEGER' },
              recto: { type: 'STRING' },
              verso: { type: 'STRING' }
            },
            required: ['page_source', 'recto', 'verso']
          }
        },
        fallbackFn: () => localGenerateFlashcards(cours, notions)
      });

      const existingRectos = new Set(store.data.cartes.filter(c => c.cours_id === coursId).map(c => c.recto.toLowerCase()));
      const added = [];
      for (const item of iaRes.data || []) {
        if (!item.recto || existingRectos.has(item.recto.toLowerCase())) continue;
        existingRectos.add(item.recto.toLowerCase());
        const card = {
          id: store.nextId('carte'),
          utilisateur_id: user.id,
          cours_id: coursId,
          notion_id: item.notion_id || notions[0]?.id || null,
          recto: item.recto,
          verso: item.verso,
          page_source: item.page_source || 1,
          facilite: 2.5,
          intervalle_jours: 0,
          prochaine_revision: todayISO()
        };
        store.data.cartes.push(card);
        added.push(card);
      }
      store.save();
      return sendJson(res, 201, { nouvelles_cartes: added, total: store.data.cartes.filter(c => c.cours_id === coursId).length });
    }

    if (pathname === '/api/cartes/revision' && req.method === 'POST') {
      const { carte_id, choix, duree_minutes = 1 } = await readBody(req);
      const carte = store.data.cartes.find(c => c.id === Number(carte_id) && c.utilisateur_id === user.id);
      if (!carte) return sendJson(res, 404, { erreur: 'Carte introuvable.' });
      updateFlashcardFSRS(carte, choix);
      if (carte.notion_id) {
        let prog = store.data.progression_notions.find(p => p.utilisateur_id === user.id && p.notion_id === carte.notion_id);
        if (prog) {
          const successVal = (choix === 'bien' || choix === 'facile') ? 1 : 0;
          prog.maitrise = Number((0.8 * prog.maitrise + 0.2 * successVal).toFixed(4));
          prog.nb_observations = (prog.nb_observations || 0) + 1;
        }
      }
      recordDailyActivity(user.id, { addMinutes: Number(duree_minutes) || 0 });
      store.save();
      return sendJson(res, 200, { carte });
    }

    // Génération et correction de Quiz avec contrôles qualité (Section 4.5)
    if (pathname === '/api/quiz/generer' && req.method === 'POST') {
      const { cours_id, notion_id = null, nb_questions = 5, difficulte = 'mixte', mode = 'entrainement', langue = user.langue || 'fr' } = await readBody(req);
      const cours = store.data.cours.find(c => c.id === Number(cours_id) && c.utilisateur_id === user.id);
      if (!cours) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      const notions = notion_id
        ? store.data.notions.filter(n => n.id === Number(notion_id) && n.cours_id === cours.id)
        : store.data.notions.filter(n => n.cours_id === cours.id);

      const count = Math.min(20, Math.max(3, Number(nb_questions) || 5));
      const iaRes = await appelerServiceIA({
        utilisateur: user,
        fonction: 'generation_quiz',
        roleSysteme: `Crée un QCM pédagogique rigoureux basé uniquement sur le cours. Chaque question a exactement 4 choix distincts, une seule bonne réponse figurant à l'identique dans choix, une explication de 2 phrases et la page source.\n${buildBackendLanguageRule(langue)}`,
        contexte: cours.texte_nettoye.slice(0, 40000),
        tache: `Génère ${count} questions QCM (difficulté: ${difficulte}) sur les notions : ${notions.map(n => `${n.titre} (id=${n.id}, p.${n.page_debut})`).join(', ')}.`,
        jsonSchema: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              enonce: { type: 'STRING' },
              choix: { type: 'ARRAY', items: { type: 'STRING' } },
              bonne_reponse: { type: 'STRING' },
              explication: { type: 'STRING' },
              notion_id: { type: 'INTEGER' },
              page_source: { type: 'INTEGER' },
              difficulte: { type: 'INTEGER' }
            },
            required: ['enonce', 'choix', 'bonne_reponse', 'explication', 'page_source']
          }
        },
        fallbackFn: () => localGenerateQuiz(cours, notions, count, difficulte)
      });

      const validatedQuestions = validateQuizQuestions(iaRes.data, cours, notions, count);
      const quizObj = {
        id: store.nextId('quiz'),
        utilisateur_id: user.id,
        cours_id: cours.id,
        mode,
        difficulte,
        questions: validatedQuestions,
        cree_le: new Date().toISOString()
      };
      store.data.quiz.unshift(quizObj);
      store.save();
      return sendJson(res, 201, { quiz: quizObj });
    }

    if (pathname === '/api/quiz/soumettre' && req.method === 'POST') {
      const { quiz_id, reponses = {}, duree_s = 60 } = await readBody(req);
      const quiz = store.data.quiz.find(q => q.id === Number(quiz_id) && q.utilisateur_id === user.id);
      if (!quiz) return sendJson(res, 404, { erreur: 'Quiz introuvable.' });

      let bonnes = 0;
      const parNotion = new Map();
      const details = quiz.questions.map(q => {
        const rep = String(reponses[q.id] || '');
        const ok = rep === q.bonne_reponse;
        if (ok) bonnes += 1;
        if (q.notion_id) {
          const cur = parNotion.get(q.notion_id) || { ok: 0, total: 0 };
          cur.total += 1;
          if (ok) cur.ok += 1;
          parNotion.set(q.notion_id, cur);
        }
        if (!ok) {
          store.data.mes_erreurs.unshift({
            id: Date.now() + Math.random(),
            utilisateur_id: user.id,
            cours_id: quiz.cours_id,
            notion_id: q.notion_id,
            notion_titre: q.notion_titre,
            page_source: q.page_source,
            enonce: q.enonce,
            votre_reponse: rep || 'Aucune réponse',
            bonne_reponse: q.bonne_reponse,
            explication: q.explication,
            cree_le: new Date().toISOString()
          });
        }
        return { ...q, reponse_eleve: rep, correct: ok };
      });

      const ratio = quiz.questions.length ? bonnes / quiz.questions.length : 0;
      const noteSur20 = Number((ratio * 20).toFixed(1));

      const notionsMisesAJour = [];
      for (const [nId, stats] of parNotion.entries()) {
        const scoreNotion = stats.ok / stats.total;
        const p = updateNotionMasteryAfterQuiz(user.id, nId, scoreNotion);
        const nObj = store.data.notions.find(x => x.id === nId);
        notionsMisesAJour.push({
          notion_id: nId,
          titre: nObj?.titre || 'Notion',
          score_quiz: Math.round(scoreNotion * 100),
          nouvelle_maitrise: Math.round(p.maitrise * 100),
          prochaine_revision: p.prochaine_revision
        });
      }

      const tentative = {
        id: store.nextId('tentative_quiz'),
        quiz_id: quiz.id,
        utilisateur_id: user.id,
        cours_id: quiz.cours_id,
        score_sur_20: noteSur20,
        bonnes,
        total: quiz.questions.length,
        duree_s: Number(duree_s) || 60,
        cree_le: new Date().toISOString()
      };
      store.data.tentatives_quiz.unshift(tentative);
      recordDailyActivity(user.id, { addQuiz: 1, addMinutes: Math.max(2, Math.round((Number(duree_s) || 60) / 60)) });
      store.save();

      return sendJson(res, 200, {
        tentative,
        details,
        notions_mises_a_jour: notionsMisesAJour,
        recommandations: notionsMisesAJour.filter(n => n.score_quiz < 70).map(n => `Revois : ${n.titre}`)
      });
    }

    if (pathname === '/api/erreurs' && req.method === 'GET') {
      return sendJson(res, 200, { erreurs: store.data.mes_erreurs.filter(e => e.utilisateur_id === user.id).slice(0, 50) });
    }

    // Mode Concentration / Minuteur Pomodoro (alimente activite_jour.minutes_etude)
    if (pathname === '/api/activite/minutes' && req.method === 'POST') {
      const { minutes = 1 } = await readBody(req);
      const act = recordDailyActivity(user.id, { addMinutes: Math.max(1, Math.min(120, Number(minutes) || 1)) });
      const { streak } = computeStreak(user.id);
      store.save();
      return sendJson(res, 200, { activite: act, serie: streak });
    }

    // Mode Composition Blanche Chronométrée (Volume 5 — Règle centrale : jamais d'épreuve inventée sans accord, chrono serveur exact)
    if (pathname === '/api/compositions' && req.method === 'GET') {
      const epreuves = store.data.epreuves.filter(e => e.utilisateur_id === user.id);
      const compositions = store.data.compositions.filter(c => c.utilisateur_id === user.id);
      return sendJson(res, 200, { epreuves, compositions, heure_serveur: Date.now() });
    }

    if (pathname === '/api/epreuves' && req.method === 'POST') {
      const { titre, matiere = 'Physique', cours_id = null, annee = '2026', enonce } = await readBody(req);
      if (!enonce?.trim()) return sendJson(res, 400, { erreur: "L'énoncé du sujet (PDF extrait ou texte) est requis." });
      const ep = {
        id: store.nextId('epreuve'),
        utilisateur_id: user.id,
        cours_id: cours_id ? Number(cours_id) : null,
        matiere,
        titre: (titre || 'Sujet fourni par l’élève').trim(),
        annee,
        origine: 'sujet_eleve',
        confiance: "Source connue (fournie par l'élève)",
        notions_couvertes: [],
        enonce: enonce.trim()
      };
      store.data.epreuves.unshift(ep);
      store.save();
      return sendJson(res, 201, { epreuve: ep });
    }

    if (pathname === '/api/epreuves/prototypes' && req.method === 'GET') {
      return sendJson(res, 200, { prototypes: MINISTRY_EXAM_PROTOTYPES });
    }

    if (pathname === '/api/epreuves/generer-apc' && req.method === 'POST') {
      const { cours_id, prototype_id = 'proto_minesec_sequence_apc', notion_ids = [], langue = user.langue || 'fr' } = await readBody(req);
      const cours = store.data.cours.find(c => c.id === Number(cours_id) && c.utilisateur_id === user.id);
      if (!cours) return sendJson(res, 404, { erreur: 'Cours introuvable pour générer une épreuve APC.' });
      const proto = MINISTRY_EXAM_PROTOTYPES.find(p => p.id === prototype_id) || MINISTRY_EXAM_PROTOTYPES[1];
      const allNotions = store.data.notions.filter(n => n.cours_id === cours.id);
      const chosenNotions = Array.isArray(notion_ids) && notion_ids.length
        ? allNotions.filter(n => notion_ids.includes(n.id))
        : allNotions.slice(0, 4);

      const sliceText = chosenNotions.length
        ? chosenNotions
            .flatMap(n => cours.pages.filter(p => p.page >= n.page_debut && p.page <= Math.min(n.page_fin, n.page_debut + 4)))
            .map(p => `[Page ${p.page}]\n${p.text}`)
            .join('\n\n')
            .slice(0, 26000)
        : cours.texte_nettoye.slice(0, 26000);

      const protoGuide = proto.structure_officielle.map(s => `- ${s.partie} : ${s.detail}`).join('\n');

      const iaRes = await appelerServiceIA({
        utilisateur: user,
        fonction: 'generation_epreuve_apc',
        roleSysteme: `Tu es un inspecteur pédagogique expert de l'Approche Par les Compétences (${proto.ministere}). Rédige une épreuve complète, fidèle aux notions réelles du cours fourni et à la structure officielle demandée, avec formules LaTeX propres si scientifiques, et ZÉRO emoji.\n${buildBackendLanguageRule(langue)}`,
        contexte: sliceText,
        tache: `Prototype cible : ${proto.titre} (${proto.code_officiel}, ${proto.duree_recommandee_min} min).\nStructure officielle à respecter :\n${protoGuide}\nNotions couvertes : ${chosenNotions.map(n => n.titre).join(', ') || cours.titre}.`,
        jsonSchema: {
          type: 'OBJECT',
          properties: {
            titre: { type: 'STRING' },
            enonce_complet: { type: 'STRING' },
            duree_minutes: { type: 'INTEGER' }
          },
          required: ['titre', 'enonce_complet', 'duree_minutes']
        },
        fallbackFn: () => ({
          titre: `${proto.code_officiel} — ${cours.titre}`,
          duree_minutes: proto.duree_recommandee_min,
          enonce_complet: `ÉPREUVE TYPE APC (${proto.ministere} — Durée : ${proto.duree_recommandee_min} min — Barème : 20 points)\nDocument source : ${cours.titre}\n\n${protoGuide}\n\nConsigne sur les notions étudiées (${chosenNotions.map(n => n.titre).join(', ')}) :\n1. Définis avec précision les lois et grandeurs étudiées (Pages ${chosenNotions.map(n => n.page_debut).join(', ')}).\n2. Résous une situation concrète mobilisant ces relations en précisant le système, les hypothèses et les unités SI.`
        })
      });

      const ep = {
        id: store.nextId('epreuve'),
        utilisateur_id: user.id,
        cours_id: cours.id,
        prototype_id: proto.id,
        matiere: cours.matiere_detectee || 'Cours',
        titre: String(iaRes.data.titre || proto.titre).slice(0, 140),
        annee: String(new Date().getFullYear()),
        origine: 'ia_apc_depuis_cours',
        confiance: `Sujet d'entraînement APC (${proto.code_officiel}) généré d'après votre document — non officiel`,
        notions_couvertes: chosenNotions.map(n => n.id),
        duree_recommandee_min: Number(iaRes.data.duree_minutes) || proto.duree_recommandee_min,
        enonce: String(iaRes.data.enonce_complet || '').trim()
      };
      store.data.epreuves.unshift(ep);
      store.save();
      return sendJson(res, 201, { epreuve: ep, prototype: proto, mode_ia: iaRes.mode });
    }

    if (pathname === '/api/compositions/demarrer' && req.method === 'POST') {
      const active = store.data.compositions.find(c => c.utilisateur_id === user.id && c.statut === 'en_cours' && c.fin_prevue_ms > Date.now());
      if (active) {
        return sendJson(res, 200, { composition: active, reprise: true, heure_serveur: Date.now() });
      }
      const { epreuve_id, duree_minutes = 120 } = await readBody(req);
      const ep = store.data.epreuves.find(e => e.id === Number(epreuve_id) && e.utilisateur_id === user.id) || store.data.epreuves[0];
      if (!ep) return sendJson(res, 404, { erreur: "Aucune épreuve trouvée. Importe d'abord un sujet réel en PDF." });
      const now = Date.now();
      const comp = {
        id: store.nextId('composition'),
        utilisateur_id: user.id,
        epreuve_id: ep.id,
        titre_epreuve: ep.titre,
        matiere: ep.matiere,
        enonce: ep.enonce,
        statut: 'en_cours',
        debut_ms: now,
        duree_minutes: Number(duree_minutes) || 120,
        fin_prevue_ms: now + (Number(duree_minutes) || 120) * 60000,
        copie_texte: '',
        correction: null,
        cree_le: new Date(now).toISOString()
      };
      store.data.compositions.unshift(comp);
      store.save();
      return sendJson(res, 201, { composition: comp, heure_serveur: now });
    }

    const matchCompEtat = pathname.match(/^\/api\/compositions\/(\d+)\/etat$/);
    if (matchCompEtat && req.method === 'GET') {
      const comp = store.data.compositions.find(c => c.id === Number(matchCompEtat[1]) && c.utilisateur_id === user.id);
      if (!comp) return sendJson(res, 404, { erreur: 'Composition introuvable.' });
      const now = Date.now();
      if (comp.statut === 'en_cours' && now >= comp.fin_prevue_ms) {
        comp.statut = 'a_rendre';
        store.save();
      }
      return sendJson(res, 200, { composition: comp, heure_serveur: now, restant_s: Math.max(0, Math.floor((comp.fin_prevue_ms - now) / 1000)) });
    }

    const matchCompRendre = pathname.match(/^\/api\/compositions\/(\d+)\/rendre$/);
    if (matchCompRendre && req.method === 'POST') {
      const comp = store.data.compositions.find(c => c.id === Number(matchCompRendre[1]) && c.utilisateur_id === user.id);
      if (!comp) return sendJson(res, 404, { erreur: 'Composition introuvable.' });
      const { copie_texte = '', copie_image_dataurl = null, correction_navigateur = null, langue = user.langue || 'fr' } = await readBody(req);
      if ((!copie_texte || copie_texte.trim().length < 10) && !copie_image_dataurl) {
        return sendJson(res, 400, { erreur: 'Rédige ta copie ou joins la photo / le scan de ta feuille avant de rendre.' });
      }
      comp.copie_texte = String(copie_texte || '').trim();
      comp.copie_image_dataurl = copie_image_dataurl || null;
      comp.statut = 'en_correction';

      if (correction_navigateur && typeof correction_navigateur === 'object') {
        comp.correction = {
          mention: 'Correction indicative par IA — ne remplace pas la notation officielle d’un enseignant.',
          ...correction_navigateur
        };
        comp.statut = 'corrigee';
        recordDailyActivity(user.id, { addMinutes: 25 });
        store.save();
        return sendJson(res, 200, { composition: comp });
      }

      const iaRes = await appelerServiceIA({
        utilisateur: user,
        fonction: 'correction_composition',
        roleSysteme: `Tu es un correcteur bienveillant d'examen officiel APC (MINESEC/MINEDUB/GCE/Bac). Ta correction est INDICATIVE. Évalue selon les 3 critères APC (Pertinence face aux consignes, Exactitude scientifique/outils, Cohérence et unités), ne compte jamais comme faux un passage signalé illisible, et donne exactement 3 conseils concrets.\n${buildBackendLanguageRule(langue)}`,
        contexte: `SUJET D'ÉPREUVE :\n${comp.enonce}\n\nCOPIE DE L'ÉLÈVE :\n${comp.copie_texte}`,
        tache: 'Corrige cette copie sur 20 selon le barème du sujet.',
        jsonSchema: {
          type: 'OBJECT',
          properties: {
            note_sur_20: { type: 'NUMBER' },
            bareme_estime: { type: 'BOOLEAN' },
            bareme: { type: 'ARRAY', items: { type: 'STRING' } },
            commentaires: { type: 'ARRAY', items: { type: 'STRING' } },
            points_forts: { type: 'ARRAY', items: { type: 'STRING' } },
            erreurs_types: { type: 'ARRAY', items: { type: 'STRING' } },
            conseils: { type: 'ARRAY', items: { type: 'STRING' } }
          },
          required: ['note_sur_20', 'bareme', 'commentaires', 'points_forts', 'erreurs_types', 'conseils']
        },
        fallbackFn: () => {
          const words = tokenizeFr(comp.copie_texte);
          const hasFormulas = /pfd|newton|ec|em|vitesse|acceleration|travail|ressort|m\/s|joule|[=]/i.test(comp.copie_texte);
          const baseScore = Math.min(18, Math.max(7, Math.round(words.length / 12) + (hasFormulas ? 5 : 1)));
          return {
            note_sur_20: baseScore,
            bareme_estime: false,
            bareme: [
              `Exercice 1 (Plan incliné) : ${Math.round(baseScore * 0.55)} / 10 pts`,
              `Exercice 2 (Ressort & Énergie) : ${baseScore - Math.round(baseScore * 0.55)} / 10 pts`
            ],
            commentaires: [
              "La démarche d'analyse physique et l'identification des lois fondamentales sont présentes.",
              "Pense à toujours préciser explicitement le système étudié et le caractère galiléen du référentiel avant de projeter ∑F = m·a.",
              "Vérifie l'homogénéité littérale avant chaque application numérique."
            ],
            points_forts: [
              'Structure claire des réponses par question',
              hasFormulas ? 'Mobilisation pertinente des théorèmes énergétiques et dynamiques' : 'Effort de rédaction méthodique'
            ],
            erreurs_types: [
              'Justification incomplète des hypothèses initiales (référentiel galiléen, bilan des forces)',
              'Précision des unités SI en fin de calcul'
            ],
            conseils: [
              'Commence chaque exercice de mécanique par : Système + Référentiel supposé galiléen + Bilan des forces.',
              'Encadre toujours l’expression littérale avant de remplacer par les valeurs numériques.',
              'Refais un quiz ciblé sur le PFD et la conservation de l’énergie mécanique pour consolider les automatismes.'
            ]
          };
        }
      });

      comp.correction = {
        mention: 'Correction indicative par IA — ne remplace pas la notation officielle d’un enseignant.',
        ...iaRes.data
      };
      comp.statut = 'corrigee';
      recordDailyActivity(user.id, { addMinutes: 20 });
      store.save();
      return sendJson(res, 200, { composition: comp });
    }

    // Abonnement simulé MTN / Orange Money (Volume 7)
    if (pathname === '/api/paiements/simuler' && req.method === 'POST') {
      const { formule = 'reussite', operateur = 'MTN Mobile Money', resultat = 'reussi' } = await readBody(req);
      const ref = `PAY-${Date.now()}`;
      const p = {
        id: store.nextId('paiement'),
        utilisateur_id: user.id,
        reference: ref,
        formule,
        operateur,
        statut: resultat,
        cree_le: new Date().toISOString()
      };
      store.data.paiements.unshift(p);
      if (resultat === 'reussi') {
        user.formule = formule;
      }
      store.save();
      return sendJson(res, 200, { paiement: p, formule_actuelle: user.formule });
    }

    // Journal IA & Coûts + Export / Suppression RGPD (Sections 0.5, 9.3, 9.7)
    if (pathname === '/api/journal-ia' && req.method === 'GET') {
      return sendJson(res, 200, {
        journal_ia: store.data.journal_ia.slice(0, 30),
        journal_cout: store.data.journal_cout.slice(0, 30)
      });
    }

    if (pathname === '/api/compte/export' && req.method === 'GET') {
      return sendJson(res, 200, {
        export_date: new Date().toISOString(),
        utilisateur: { prenom: user.prenom, pays: user.pays, niveau: user.niveau, formule: user.formule },
        dossiers: store.data.dossiers.filter(d => d.utilisateur_id === user.id),
        cours: store.data.cours.filter(c => c.utilisateur_id === user.id).map(c => ({ id: c.id, titre: c.titre, nb_pages: c.nb_pages })),
        notes_perso: store.data.notes_perso.filter(n => n.utilisateur_id === user.id),
        tentatives_quiz: store.data.tentatives_quiz.filter(t => t.utilisateur_id === user.id)
      });
    }

    // ================= FICHIERS STATIQUES FRONTEND =================
    let filePath = pathname === '/' ? path.join(FRONTEND_DIR, 'index.html') : path.join(FRONTEND_DIR, pathname);
    if (!filePath.startsWith(FRONTEND_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(FRONTEND_DIR, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    if (err.message === 'FICHIER_TROP_LOURD') {
      return sendJson(res, 413, { erreur: 'Fichier trop lourd (max 50 Mo). Découpe-le ou compresse-le.' });
    }
    console.error('[ERREUR SERVEUR]', err);
    return sendJson(res, 500, { erreur: err.message || 'Erreur interne du serveur local.' });
  }
});

const cfg = loadEnv();
const PORT = Number(cfg.PORT) || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`========================================================`);
  console.log(` Agent Pédagogue (Version Locale) démarré sur :`);
  console.log(` -> http://localhost:${PORT}`);
  console.log(` Mode DEV : ${cfg.MODE_DEV} | Modèle IA : ${cfg.MODELE_IA}`);
  console.log(`========================================================`);
});
