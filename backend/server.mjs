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
  reindexCourseChunksFTS5,
  deleteCourseChunkEmbeddings,
  searchChunksFTS5
} from './db.mjs';
import {
  appelerServiceIA,
  streamServiceIA,
  selectRelevantChunks,
  selectRelevantChunksHybrid,
  indexCourseEmbeddingsAsync,
  transcribeAndStructureAudioCourse,
  verifyCitationsInCourse,
  extractRequestedPages,
  buildCourseSemanticMap,
  tokenizeFr,
  normForMatch,
  classifyPageRole,
  evaluateCompositionLocally,
  synthesizeSpeechGemini,
  getAiModelHealthSnapshot,
  GEMINI_TTS_VOICES
} from './ia.mjs';
import {
  detectSubjectAutomatically,
  extractDeepCourseHierarchy,
  detectDocumentLanguage
} from './deep-analyzer.mjs';
import {
  MINISTRY_EXAM_PROTOTYPES,
  EXAM_PROTOTYPES_EXTENDED,
  resolveCountryExamContext
} from './epreuves-officielles.mjs';
import {
  ensureBrainCollections,
  buildSemanticCacheKey,
  getSemanticCacheEntry,
  setSemanticCacheEntry,
  recordLearningEvent,
  inferChatMasterySignal,
  getBrainDashboardSnapshot,
  runBrainSelfHealthCheck,
  buildCognitiveOrchestrationBrief
} from './brain-engine.mjs';
import { analyzeDocumentImageWithVision, searchInsideCoursePages } from './modules/ocr-vision.mjs';
import {
  getCourseStudioBundle,
  upsertVisualSheet,
  upsertDeepDossier,
  savePersonalNote,
  deletePersonalNote,
  buildCourseMarkdownExport,
  generateMasterStudySummary,
  fetchExamPrioritiesFromWeb
} from './modules/sheets-engine.mjs';
import {
  validateMultiFormatQuestions,
  evaluateSingleAssessmentItem,
  evaluateQrcSemanticallyIfAmbiguous,
  evaluateProgressiveExercise,
  resolveErrorEntry
} from './modules/exercises-engine.mjs';
import { saveCompositionDraft, gradeCompositionSubmission } from './modules/composition-engine.mjs';
import {
  generateCompliantExam,
  searchOnlineRealExams,
  searchOnlineCoursesAndResources,
  importExamFromUrl,
  generateExhaustiveStepByStepCorrection
} from './modules/exam-studio-engine.mjs';
import {
  getPlanningState,
  savePlanningSlots,
  addExamDate,
  deleteExamDate,
  autoGenerateSmartWeeklyPlan
} from './modules/planning-engine.mjs';
import { getStorageEngineInfo } from './storage-adapter.mjs';
import { attachGeminiLiveWebSocket, LIVE_TUTOR_TOOL_DECLARATIONS, getLiveModelHealthSnapshot } from './modules/live-ws-bridge.mjs';
import { searchScientificVisuals } from './modules/scientific-visuals.mjs';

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
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ico': 'image/x-icon',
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

function getAuthSessionInfo(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (token && store.data.sessions[token]) {
    const sess = store.data.sessions[token];
    if (sess.expiresAt > Date.now()) {
      const user = store.data.utilisateurs.find(x => x.id === sess.userId) || null;
      if (user) return { user, sess, token };
    }
  }
  return null;
}

function getStrictAuthUser(req) {
  return getAuthSessionInfo(req)?.user || null;
}

function getAuthUser(req) {
  const strict = getStrictAuthUser(req);
  if (strict) return strict;
  const cfg = loadEnv();
  const remote = req?.socket?.remoteAddress || '';
  if (cfg.MODE_DEV === 'true' && isLoopbackAddress(remote)) {
    return store.data.utilisateurs[0] || null;
  }
  return null;
}

function safeTimingEqualStrings(a = '', b = '') {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (!ba.length || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

const controllerAttempts = new Map();

function isLoopbackAddress(addr = '') {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function getEffectiveUserRole(info) {
  if (!info) return 'client';
  if (info.sess?.role === 'proprietaire' || info.user?.role === 'proprietaire') return 'proprietaire';
  return 'client';
}

function requireProprietaireAuth(req) {
  const info = getAuthSessionInfo(req);
  if (!info) return null;
  return getEffectiveUserRole(info) === 'proprietaire' ? info.user : null;
}

function ensureSystemReleaseState() {
  if (!Array.isArray(store.data.client_errors)) store.data.client_errors = [];
  if (!store.data.system_release || typeof store.data.system_release !== 'object') {
    store.data.system_release = {
      version: '3.4.0',
      release_note: 'Améliorations Quiz progressifs, Composition & Schémas scientifiques.',
      updated_at: new Date().toISOString(),
      force_reload: false
    };
  }
  return store.data.system_release;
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

/** Lecture holistique A -> Z : construit la carte sémantique de toutes les pages + synthèse globale du document. */
async function buildGlobalCourseComprehension({ user, cours, notions = [], runAiDigest = true }) {
  const semMap = buildCourseSemanticMap(cours, notions);
  cours.carte_pages = semMap.carte_pages;

  let resumeGlobal = semMap.digest_texte;
  if (runAiDigest && (cours.pages?.length || 0) >= 2 && String(cours.texte_nettoye || '').length >= 120) {
    const aiDigest = await appelerServiceIA({
      utilisateur: user,
      fonction: 'comprehension_globale_document',
      temperature: 0.2,
      roleSysteme: 'Tu viens de lire un document pédagogique complet de la première à la dernière page. Produis une carte mentale textuelle structurée couvrant : (1) le sujet central, (2) la progression des chapitres/parties avec numéros de pages, (3) les concepts/lois/formules clés, et (4) toutes les pages contenant des exercices, activités ou problèmes.',
      contexte: `${semMap.digest_texte}\n\n${(cours.pages || []).map(p => `[PAGE_PDF ${p.page}]\n${String(p.text || '').slice(0, 1800)}`).join('\n\n').slice(0, 140000)}`,
      tache: `Résume la compréhension complète A->Z de « ${cours.titre} » (${semMap.carte_pages.length} pages).`,
      fallbackFn: () => ({ synthesis: semMap.digest_texte })
    }).catch(() => null);
    const candidate = aiDigest?.data?.synthesis || aiDigest?.rawText || '';
    if (String(candidate).trim().length > 60) {
      resumeGlobal = String(candidate).trim().slice(0, 12000);
    }
  }

  cours.comprehension_globale = {
    resume_global: resumeGlobal,
    pages_exercices: semMap.pages_exercices,
    nb_pages: semMap.carte_pages.length,
    analyse_le: new Date().toISOString()
  };
  return cours.comprehension_globale;
}

/** Assemble un contexte complet A -> Z avec priorité absolue aux pages explicitement demandées par l'apprenant. */
async function buildTutorCourseContext({ cours, notions = [], morceaux = [], texte = '', page_visible = 1 }) {
  const maxPage = cours?.pages?.length || cours?.nb_pages || 999;
  const requestedPages = extractRequestedPages(texte, maxPage);
  if (!cours.comprehension_globale?.resume_global) {
    const semMap = buildCourseSemanticMap(cours, notions);
    cours.carte_pages = semMap.carte_pages;
    cours.comprehension_globale = {
      resume_global: semMap.digest_texte,
      pages_exercices: semMap.pages_exercices,
      nb_pages: semMap.carte_pages.length
    };
  }

  const relevantChunks = await selectRelevantChunksHybrid(cours, morceaux, texte, 12);
  const visiblePageObj = (cours.pages || []).find(p => Number(p.page) === Number(page_visible));

  const priorityBlocks = [];
  const addedPages = new Set();

  for (const rp of requestedPages) {
    for (const pNum of [rp, rp - 1, rp + 1]) {
      if (pNum < 1 || pNum > maxPage || addedPages.has(pNum)) continue;
      const pObj = (cours.pages || []).find(p => Number(p.page) === pNum);
      if (!pObj) continue;
      addedPages.add(pNum);
      const tag = pNum === rp ? 'DEMANDÉE PAR L’ÉLÈVE' : 'VOISINE DE LA PAGE DEMANDÉE';
      priorityBlocks.push(`[PAGE_PDF ${pObj.page} (${tag})]\n${pObj.text || ''}`);
    }
  }

  const wantsTocOrCover = /\b(sommaire|table des matieres|plan du livre|page\s*1\b|couverture|auteur)\b/i.test(texte);
  if (visiblePageObj && !addedPages.has(Number(visiblePageObj.page))) {
    const visRole = classifyPageRole(visiblePageObj.text || '', Number(visiblePageObj.page), maxPage);
    if (wantsTocOrCover || (visRole !== 'toc' && Number(visiblePageObj.page) > 1)) {
      addedPages.add(Number(visiblePageObj.page));
      priorityBlocks.push(`[PAGE_PDF ${visiblePageObj.page} (ACTUELLEMENT AFFICHÉE)]\n${String(visiblePageObj.text || '').slice(0, 3500)}`);
    }
  }

  const mapHeader = `[COMPRÉHENSION GLOBALE A->Z DU DOCUMENT (${cours.nb_pages || cours.pages?.length || 1} PAGES)]\n${String(cours.comprehension_globale.resume_global || '').slice(0, 7500)}`;
  const fullPagesText = (cours.pages || []).map(p => `[PAGE_PDF ${p.page}]\n${p.text}`).join('\n\n---\n\n');

  let courseContext;
  if (fullPagesText.length <= 36000) {
    courseContext = `${priorityBlocks.length ? priorityBlocks.join('\n\n') + '\n\n---\n\n' : ''}${mapHeader}\n\n---\n\n${fullPagesText}`;
  } else {
    const chunkBlocks = relevantChunks
      .filter(m => !addedPages.has(Number(m.page)))
      .filter(m => wantsTocOrCover || (Number(m.page) > 1 && classifyPageRole(m.texte || '', Number(m.page), maxPage) !== 'toc'))
      .slice(0, 8)
      .map(m => `[PAGE_PDF ${m.page}]\n${String(m.texte || '').slice(0, 1400)}`);
    courseContext = [
      ...priorityBlocks,
      mapHeader,
      ...chunkBlocks
    ].filter(Boolean).join('\n\n---\n\n').slice(0, 29000);
  }

  return { courseContext, relevantChunks, requestedPages, visiblePageObj };
}

/** Supprime proprement toutes les entités et conversations liées à un cours pour éviter tout mélange au changement de document. */
function purgeCourseCascadeData(coursId, userId) {
  const cId = Number(coursId);
  const convIds = new Set(
    store.data.conversations
      .filter(cv => Number(cv.cours_id) === cId && Number(cv.utilisateur_id) === Number(userId))
      .map(cv => cv.id)
  );
  const notionIds = new Set(
    store.data.notions
      .filter(n => Number(n.cours_id) === cId)
      .map(n => n.id)
  );
  const removedCours = store.data.cours.find(x => Number(x.id) === cId && Number(x.utilisateur_id) === Number(userId));
  if (removedCours?.chemin_fichier) {
    try {
      const fPath = path.join(UPLOADS_DIR, path.basename(removedCours.chemin_fichier));
      if (fs.existsSync(fPath)) fs.unlinkSync(fPath);
    } catch {}
  }

  store.data.cours = store.data.cours.filter(x => Number(x.id) !== cId);
  store.data.notions = store.data.notions.filter(n => Number(n.cours_id) !== cId);
  store.data.morceaux = store.data.morceaux.filter(m => Number(m.cours_id) !== cId);
  store.data.cartes = store.data.cartes.filter(ca => Number(ca.cours_id) !== cId);
  store.data.conversations = store.data.conversations.filter(cv => !convIds.has(cv.id));
  store.data.messages = store.data.messages.filter(m => !convIds.has(m.conversation_id));
  store.data.progression_notions = store.data.progression_notions.filter(
    p => !(Number(p.utilisateur_id) === Number(userId) && notionIds.has(p.notion_id))
  );
  store.data.resumes = (store.data.resumes || []).filter(r => Number(r.cours_id) !== cId);
  store.data.schemas = (store.data.schemas || []).filter(s => Number(s.cours_id) !== cId);
  store.data.visual_sheets = (store.data.visual_sheets || []).filter(s => Number(s.cours_id) !== cId);
  store.data.deep_dossiers = (store.data.deep_dossiers || []).filter(d => Number(d.cours_id) !== cId);
  store.data.exercices_progressifs = (store.data.exercices_progressifs || []).filter(e => Number(e.cours_id) !== cId);
  store.data.tentatives_quiz = (store.data.tentatives_quiz || []).filter(q => Number(q.cours_id) !== cId);
  reindexCourseChunksFTS5(cId, []);
  deleteCourseChunkEmbeddings(cId);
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

  const bestChunk = chunks.find(c => (!Array.isArray(cours.pages) || cours.pages.length <= 2 || Number(c?.page || 0) > 1) && !/table des mati|sommaire|\.\.\.\./i.test(c?.texte || ''))
    || chunks.find(c => !/table des mati|sommaire|\.\.\.\./i.test(c?.texte || ''))
    || chunks[0]
    || { page: 1, texte: cours.pages?.[0]?.text || '' };
  const rawLines = String(bestChunk.texte || '')
    .replace(/^\[(?:PAGE_PDF|Page)\s*\d+\]\s*/i, '')
    .split(/\n+/)
    .map(l => l.trim())
    .filter(l => l.length > 14 && !/table des mati|sommaire|\.\.\.\.\s*\d+/i.test(l));

  const formulaLines = rawLines.filter(l => /[=∑Δ²∧]|\\frac|\b(?:cos|sin|tan|ln|log)\s*\(|→/i.test(l)).slice(0, 2);
  const conceptLines = rawLines.filter(l => l.length > 24).slice(0, 3);
  const keyQuote = conceptLines[0] || bestChunk.texte.slice(0, 110);
  const targetNotion = notions.find(n => n.id === bestChunk.notion_id) || activeNotion || notions[0];

  const formulaBlock = formulaLines.length
    ? `\n\nRelations clés repérées sur la page ${bestChunk.page} :\n${formulaLines.map(f => `- $${f.replace(/^\$+|\$+$/g, '')}$`).join('\n')}`
    : '';

  return {
    texte_reponse: `D'après votre cours (Page ${bestChunk.page}, notion « ${targetNotion?.titre || cours.titre} ») : « ${keyQuote.slice(0, 110)} »\n\n${conceptLines.join(' ')}${formulaBlock}\n\nMode hors-ligne actif : retiens les grandeurs en unités SI et leurs conditions de validité avant toute application numérique.`,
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
    question_verification: `Peux-tu reformuler avec tes propres mots le principe clé de la page ${bestChunk.page} ?`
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

const server = http.createServer(async (req, res) => {
  const reqOrigin = req.headers.origin;
  const corsOrigin = (reqOrigin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(reqOrigin))
    ? reqOrigin
    : 'http://localhost:3000';
  res.setHeader('Access-Control-Allow-Origin', corsOrigin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  try {
    const urlObj = new URL(req.url || '/', 'http://wise.internal');
    const pathname = urlObj.pathname;

    // Fichiers statiques frontend servis sans nécessiter de session API préalable
    if (!pathname.startsWith('/api/')) {
      const cleanRel = decodeURIComponent(pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, ''));
      let filePath = path.resolve(FRONTEND_DIR, cleanRel);
      if (filePath !== FRONTEND_DIR && !filePath.startsWith(FRONTEND_DIR + path.sep)) {
        res.writeHead(403);
        return res.end('Forbidden');
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(FRONTEND_DIR, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      return fs.createReadStream(filePath).pipe(res);
    }

    // ================= ROUTES API =================
    if (pathname === '/api/sante' && req.method === 'GET') {
      const cfg = loadEnv();
      const key = cfg.GOOGLE_API_KEY || '';
      const storageInfo = getStorageEngineInfo();
      const rel = ensureSystemReleaseState();
      return sendJson(res, 200, {
        statut: 'ok',
        heure_serveur: Date.now(),
        modele_ia: cfg.MODELE_IA,
        paiement_mode: cfg.PAIEMENT_MODE,
        cle_configuree: Boolean(key && !key.includes('votre_cle')),
        storage_engine: storageInfo.engine,
        live_ws_ready: Boolean(key && !key.includes('votre_cle')),
        app_version: rel.version
      });
    }

    if (pathname === '/api/app/version' && req.method === 'GET') {
      const rel = ensureSystemReleaseState();
      return sendJson(res, 200, rel);
    }

    if (pathname === '/api/live/status' && req.method === 'GET') {
      const cfg = loadEnv();
      const key = cfg.GOOGLE_API_KEY || '';
      return sendJson(res, 200, {
        live_ws_ready: Boolean(key && !key.includes('votre_cle')),
        model: 'gemini-3.8-live',
        ws_path: '/ws/live-tutor',
        tools: LIVE_TUTOR_TOOL_DECLARATIONS.map(t => t.name)
      });
    }

    // Authentification dédiée Propriétaire / Contrôleur (accès strictement séparé des comptes clients + limitation essais)
    if (pathname === '/api/auth/controleur' && req.method === 'POST') {
      const remoteAddr = req.socket?.remoteAddress || 'unknown';
      const att = controllerAttempts.get(remoteAddr) || { count: 0, lockedUntil: 0 };
      if (att.lockedUntil > Date.now()) {
        return sendJson(res, 429, { erreur: 'Trop de tentatives. Réessaie dans quelques minutes.' });
      }
      const { code_acces = '' } = await readBody(req);
      const cfg = loadEnv();
      const ownerPin = String(process.env.WISE_OWNER_CODE || cfg.WISE_OWNER_CODE || '').trim();
      const cleanPin = String(code_acces || '').trim();
      const ownerUser = store.data.utilisateurs.find(u => u.role === 'proprietaire') || store.data.utilisateurs[0];
      const validCustom = ownerPin && safeTimingEqualStrings(cleanPin, ownerPin);
      const validSeedLocal = !ownerPin && cfg.MODE_DEV === 'true' && isLoopbackAddress(remoteAddr) && ownerUser && verifySecret(cleanPin, ownerUser.code_hash);
      if (!validCustom && !validSeedLocal) {
        const nextCount = att.count + 1;
        controllerAttempts.set(remoteAddr, {
          count: nextCount,
          lockedUntil: nextCount >= 5 ? Date.now() + 10 * 60 * 1000 : 0
        });
        return sendJson(res, 403, { erreur: 'Code d’accès Propriétaire / Contrôleur refusé.' });
      }
      controllerAttempts.delete(remoteAddr);
      const token = crypto.randomBytes(24).toString('hex');
      store.data.sessions[token] = {
        userId: ownerUser?.id || 1,
        role: 'proprietaire',
        expiresAt: Date.now() + 7 * 86400 * 1000
      };
      store.save();
      return sendJson(res, 200, {
        token,
        role: 'proprietaire',
        proprietaire: { id: ownerUser?.id || 1, prenom: ownerUser?.prenom || 'Propriétaire' }
      });
    }

    // Configuration sécurisée de la clé API (.env) — STRICTEMENT RÉSERVÉE AU PROPRIÉTAIRE
    if (pathname === '/api/config/cle' && req.method === 'POST') {
      const owner = requireProprietaireAuth(req);
      if (!owner) {
        return sendJson(res, 403, { erreur: 'Accès interdit : configuration réservée au compte Propriétaire / Contrôleur.' });
      }
      const body = await readBody(req);
      const cfg = saveApiKeyToEnv(body.api_key, body.modele_ia);
      let testStatut = 'enregistree';
      let detail = 'Clé enregistrée dans .env local.';
      if (body.tester) {
        const testRes = await appelerServiceIA({
          utilisateur: owner,
          fonction: 'test_connexion_cle',
          roleSysteme: 'Réponds uniquement par "Connexion Gemini opérationnelle."',
          contexte: '',
          tache: 'Bonjour, confirme la connexion en une courte phrase.',
          fallbackFn: () => 'Mode local prêt.'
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
      const { prenom, telephone, pays = 'CM', niveau = 'Terminale', annee_naissance = 2005, code_secret, accord_parental = false } = await readBody(req);
      const cleanPhone = String(telephone || '').replace(/\s+/g, '');
      if (!prenom || cleanPhone.length < 8 || String(code_secret || '').length < 4) {
        return sendJson(res, 400, { erreur: 'Vérifie ton prénom, ton numéro (8 à 15 chiffres) et ton code secret (4 à 6 chiffres).' });
      }
      const age = new Date().getFullYear() - Number(annee_naissance);
      if (age < 6 || age > 105 || (age < 18 && !accord_parental)) {
        return sendJson(res, 403, { erreur: "Pour les apprenants de moins de 18 ans (collège/lycée), coche la confirmation d'autorisation parentale ou scolaire." });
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
        role: 'client',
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
      store.data.sessions[token] = { userId: user.id, role: 'client', expiresAt: Date.now() + 30 * 86400 * 1000 };
      store.save();
      return sendJson(res, 201, { token, utilisateur: { id: user.id, prenom: user.prenom, telephone: user.telephone, pays: user.pays, niveau: user.niveau, role: 'client', formule: user.formule } });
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
      const userRole = user.role === 'proprietaire' ? 'proprietaire' : 'client';
      store.data.sessions[token] = { userId: user.id, role: userRole, expiresAt: Date.now() + 30 * 86400 * 1000 };
      store.save();
      return sendJson(res, 200, { token, utilisateur: { id: user.id, prenom: user.prenom, telephone: user.telephone, pays: user.pays, niveau: user.niveau, role: userRole, formule: user.formule } });
    }

    // Session locale sécurisée (niveau client standard sur l'interface publique)
    if (pathname === '/api/auth/session-locale' && req.method === 'POST') {
      const cfg = loadEnv();
      const remoteAddr = req.socket?.remoteAddress || '';
      if (cfg.MODE_DEV !== 'true' || !isLoopbackAddress(remoteAddr)) {
        return sendJson(res, 403, { erreur: 'Auto-session locale autorisée uniquement sur localhost en mode développement.' });
      }
      const userLocal = store.data.utilisateurs[0];
      if (!userLocal) return sendJson(res, 404, { erreur: 'Aucun profil utilisateur local.' });
      const token = crypto.randomBytes(24).toString('hex');
      store.data.sessions[token] = { userId: userLocal.id, role: 'client', expiresAt: Date.now() + 30 * 86400 * 1000 };
      store.save();
      return sendJson(res, 200, {
        token,
        utilisateur: { id: userLocal.id, prenom: userLocal.prenom, niveau: userLocal.niveau, pays: userLocal.pays, role: 'client', formule: userLocal.formule }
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

    // Sauvegarde du profil complet (parcours d'installation / configuration guidée)
    if (pathname === '/api/utilisateur/profil' && req.method === 'POST') {
      const body = await readBody(req);
      if (body.prenom && String(body.prenom).trim()) user.prenom = String(body.prenom).trim().slice(0, 48);
      if (body.pays && String(body.pays).trim()) user.pays = String(body.pays).trim().slice(0, 64);
      if (body.niveau && String(body.niveau).trim()) user.niveau = String(body.niveau).trim().slice(0, 80);
      if (body.systeme_educatif !== undefined) user.systeme_educatif = String(body.systeme_educatif || '').trim().slice(0, 96);
      if (body.objectif !== undefined) user.objectif = String(body.objectif || '').trim().slice(0, 140);
      if (body.langue) {
        const code = String(body.langue).toLowerCase().trim();
        if (new Set(['fr', 'en', 'es', 'de', 'pt', 'ar', 'auto']).has(code)) user.langue = code;
      }
      if (body.onboarded !== undefined) user.onboarded = Boolean(body.onboarded);
      store.save();
      return sendJson(res, 200, {
        ok: true,
        utilisateur: {
          id: user.id,
          prenom: user.prenom,
          pays: user.pays,
          niveau: user.niveau,
          systeme_educatif: user.systeme_educatif || '',
          objectif: user.objectif || '',
          langue: user.langue || 'fr',
          onboarded: Boolean(user.onboarded)
        }
      });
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
          provider_tier: tts.provider_tier || 'neural_gemini',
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
      ensureBrainCollections();
      if (!store.data.profils_cognitifs) store.data.profils_cognitifs = {};
      const userConvIds = new Set(store.data.conversations.filter(c => c.utilisateur_id === user.id).map(c => c.id));
      const userMsgCount = store.data.messages.filter(m => userConvIds.has(m.conversation_id)).length;
      const prof = store.data.profils_cognitifs[user.id] || {
        analogies_utilisees: { learnlm_socratique: 3, football: 1 },
        interactions_totales: userMsgCount,
        indice_metacognitif: 72
      };
      const tentatives = store.data.tentatives_quiz.filter(t => t.utilisateur_id === user.id);
      return sendJson(res, 200, { profil: prof, tentatives, brain: getBrainDashboardSnapshot(user.id) });
    }

    // Cerveau Central WISE : télémétrie unifiée, lacunes, événements récents & cache sémantique
    if (pathname === '/api/brain/snapshot' && req.method === 'GET') {
      return sendJson(res, 200, getBrainDashboardSnapshot(user.id));
    }

    if (pathname === '/api/brain/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        self_heal: runBrainSelfHealthCheck({ force: true }),
        ai_models: getAiModelHealthSnapshot(),
        live_models: getLiveModelHealthSnapshot()
      });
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
        utilisateur: {
          id: user.id,
          prenom: user.prenom,
          niveau: user.niveau,
          pays: user.pays,
          systeme_educatif: user.systeme_educatif || '',
          objectif: user.objectif || '',
          onboarded: Boolean(user.onboarded),
          formule: user.formule,
          role: 'client',
          langue: user.langue || 'fr'
        },
        app_release: ensureSystemReleaseState(),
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
      const dossierCours = store.data.cours.filter(c => c.dossier_id === id && c.utilisateur_id === user.id);
      for (const dc of dossierCours) purgeCourseCascadeData(dc.id, user.id);
      store.data.dossiers = store.data.dossiers.filter(d => !(d.id === id && d.utilisateur_id === user.id));
      store.data.cahiers = store.data.cahiers.filter(c => !(c.dossier_id === id && c.utilisateur_id === user.id));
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

          newCours.etape = 'comprehension_globale';
          newCours.progression_import = 92;
          await buildGlobalCourseComprehension({ user, cours: newCours, notions: createdNotions, runAiDigest: true });

          newCours.statut = 'pret';
          newCours.etape = 'pret';
          newCours.progression_import = 100;
          store.save();
          // Indexation vectorielle sémantique asynchrone (gemini-embedding-2) sans bloquer la réponse 202
          indexCourseEmbeddingsAsync(newCours, indexedRows).catch(() => {});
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

    // Import direct d'une ou plusieurs photos / scans de cahier, tableau ou pages via Gemini Vision OCR
    if (pathname === '/api/cours/ocr-image' && req.method === 'POST') {
      const { titre = 'Note photographiée', dossier_id = 'auto', image_base64 = '', pages_images = null, langue = user.langue || 'fr' } = await readBody(req);
      const imageBatch = Array.isArray(pages_images) && pages_images.length
        ? pages_images.slice(0, 5).filter(x => x && x.image_base64)
        : (image_base64 ? [{ page: 1, image_base64 }] : []);

      if (!imageBatch.length) {
        return sendJson(res, 400, { erreur: 'Image ou photo requise pour l’analyse Vision OCR.' });
      }

      const rawPages = [];
      let lastModeIa = 'local';
      for (let idx = 0; idx < imageBatch.length; idx += 1) {
        const item = imageBatch[idx];
        const pNum = Number(item.page) || (idx + 1);
        const ocr = await analyzeDocumentImageWithVision({
          user,
          imageBase64: item.image_base64,
          pageNumber: pNum,
          titleHint: titre,
          langue
        });
        lastModeIa = ocr.mode_ia || lastModeIa;
        rawPages.push({ page: pNum, text: ocr.text || `Document photographié : ${titre} (Page ${pNum})` });
      }

      const cleanedPages = cleanExtractedPages(rawPages);
      const finalPages = cleanedPages.length ? cleanedPages : rawPages;
      const fullCleanedText = finalPages.map(p => `[Page ${p.page}]\n${p.text}`).join('\n\n').slice(0, 500000);
      const autoSubject = dossier_id && dossier_id !== 'auto'
        ? store.data.dossiers.find(d => d.id === Number(dossier_id) && d.utilisateur_id === user.id)?.nom
        : detectSubjectAutomatically(titre, fullCleanedText);

      let targetDossier = store.data.dossiers.find(
        d => d.utilisateur_id === user.id && d.nom.toLowerCase() === String(autoSubject || '').toLowerCase()
      );
      if (!targetDossier) {
        targetDossier = { id: store.nextId('dossier'), utilisateur_id: user.id, parent_id: null, nom: autoSubject || 'Cours & Notes', type: 'dossier' };
        store.data.dossiers.push(targetDossier);
      }
      let targetCahier = store.data.cahiers.find(c => c.dossier_id === targetDossier.id && c.utilisateur_id === user.id);
      if (!targetCahier) {
        targetCahier = { id: store.nextId('cahier'), utilisateur_id: user.id, dossier_id: targetDossier.id, nom: 'Cahier principal' };
        store.data.cahiers.push(targetCahier);
      }

      const coursId = store.nextId('cours');
      const newCours = {
        id: coursId,
        utilisateur_id: user.id,
        dossier_id: targetDossier.id,
        cahier_id: targetCahier.id,
        matiere_detectee: targetDossier.nom,
        langue_detectee: detectDocumentLanguage(fullCleanedText),
        titre: String(titre || 'Photo de cours OCR').trim(),
        type_fichier: 'image_ocr',
        statut: 'pret',
        etape: 'pret',
        progression_import: 100,
        nb_pages: finalPages.length,
        empreinte: crypto.createHash('sha256').update(fullCleanedText + Date.now()).digest('hex'),
        chemin_fichier: null,
        pages: finalPages,
        texte_nettoye: fullCleanedText,
        cree_le: new Date().toISOString()
      };
      store.data.cours.push(newCours);

      const extracted = extractDeepCourseHierarchy(finalPages, newCours.titre);
      const createdNotions = [];
      for (const item of (extracted.length ? extracted : [{ titre: String(titre || 'Synthèse photo').slice(0, 110), resume: fullCleanedText.slice(0, 240), page_debut: 1, page_fin: finalPages.length }])) {
        const nObj = {
          id: store.nextId('notion'),
          cours_id: coursId,
          titre: String(item.titre || titre).trim().slice(0, 110),
          resume: String(item.resume || fullCleanedText.replace(/\[Page \d+\]\s*/i, '').slice(0, 240)),
          page_debut: Number(item.page_debut) || 1,
          page_fin: Number(item.page_fin) || finalPages.length,
          debut_char: 0,
          fin_char: fullCleanedText.length,
          niveau: 1,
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

      const chunks = buildChunks3000(finalPages, createdNotions);
      const indexedRows = [];
      for (const ch of chunks) {
        const mRow = { id: store.nextId('morceau'), cours_id: coursId, notion_id: ch.notion_id, rang: ch.rang, page: ch.page, texte: ch.texte, embedding: null };
        store.data.morceaux.push(mRow);
        indexedRows.push(mRow);
      }
      reindexCourseChunksFTS5(coursId, indexedRows);
      await buildGlobalCourseComprehension({ user, cours: newCours, notions: createdNotions, runAiDigest: true });

      const convId = store.nextId('conversation');
      store.data.conversations.push({ id: convId, utilisateur_id: user.id, cours_id: coursId, resume: '', cree_le: new Date().toISOString() });
      store.data.messages.push({
        id: store.nextId('message'),
        conversation_id: convId,
        role: 'tuteur',
        texte_reponse: `J'ai analysé ${finalPages.length} image(s) de « ${newCours.titre} » par Vision OCR. Tu peux me poser des questions, créer une fiche visuelle ou lancer un quiz directement dessus.`,
        provenance: 'cours',
        citations: createdNotions[0] ? [{ extrait: String(createdNotions[0].resume || createdNotions[0].titre).slice(0, 90), page: createdNotions[0].page_debut || 1, notion_id: createdNotions[0].id }] : [],
        notion_principale: createdNotions[0]?.id || null,
        action_interface: 'aucune',
        suggestions: ['Explique ce passage simplement', 'Crée un quiz QCM/QRC'],
        question_verification: '',
        sources_web: [],
        cree_le: new Date().toISOString()
      });

      store.save();
      indexCourseEmbeddingsAsync(newCours, indexedRows).catch(() => {});
      return sendJson(res, 201, { cours_id: coursId, dossier_id: targetDossier.id, matiere_detectee: targetDossier.nom, nb_pages: finalPages.length, mode_ia: lastModeIa });
    }

    // Import & transcription structurée d'un cours audio (.mp3, .wav, .m4a, .ogg, .webm) façon FastScribe
    if (pathname === '/api/cours/importer-audio' && req.method === 'POST') {
      const { titre = 'Enregistrement de cours', dossier_id = 'auto', audio_base64 = '', mime_type = 'audio/mp3', langue = user.langue || 'fr' } = await readBody(req);
      const rawB64 = String(audio_base64 || '').replace(/^data:audio\/[^;]+;base64,/, '').trim();
      if (!rawB64) {
        return sendJson(res, 400, { erreur: 'Fichier audio base64 requis pour la transcription.' });
      }
      const allowedAudioMimes = new Set(['audio/mp3', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/ogg', 'audio/webm', 'audio/aac']);
      const safeMime = String(mime_type || 'audio/mp3').toLowerCase().split(';')[0].trim();
      if (!allowedAudioMimes.has(safeMime)) {
        return sendJson(res, 400, { erreur: `Format audio non supporté (${safeMime}). Utilise MP3, WAV, M4A, OGG ou WebM.` });
      }
      const decodedBytes = Buffer.from(rawB64, 'base64');
      if (decodedBytes.length > 18 * 1024 * 1024) {
        return sendJson(res, 413, { erreur: 'Fichier audio trop volumineux (max 18 Mo).' });
      }

      const trans = await transcribeAndStructureAudioCourse({
        user,
        audioBase64: rawB64,
        mimeType: safeMime,
        titleHint: titre,
        langue
      });

      const fullTranscript = String(trans.text || '').trim();
      const pages = [];
      for (let i = 0; i < fullTranscript.length; i += 1800) {
        pages.push({ page: pages.length + 1, text: fullTranscript.slice(i, i + 1800).trim() });
      }
      if (!pages.length) pages.push({ page: 1, text: `Cours audio : ${titre}` });

      const fullCleanedText = pages.map(p => `[Page ${p.page}]\n${p.text}`).join('\n\n').slice(0, 500000);
      const autoSubject = dossier_id && dossier_id !== 'auto'
        ? store.data.dossiers.find(d => d.id === Number(dossier_id) && d.utilisateur_id === user.id)?.nom
        : detectSubjectAutomatically(titre, fullCleanedText);

      let targetDossier = store.data.dossiers.find(
        d => d.utilisateur_id === user.id && d.nom.toLowerCase() === String(autoSubject || '').toLowerCase()
      );
      if (!targetDossier) {
        targetDossier = { id: store.nextId('dossier'), utilisateur_id: user.id, parent_id: null, nom: autoSubject || 'Cours & Notes', type: 'dossier' };
        store.data.dossiers.push(targetDossier);
      }
      let targetCahier = store.data.cahiers.find(c => c.dossier_id === targetDossier.id && c.utilisateur_id === user.id);
      if (!targetCahier) {
        targetCahier = { id: store.nextId('cahier'), utilisateur_id: user.id, dossier_id: targetDossier.id, nom: 'Cahier principal' };
        store.data.cahiers.push(targetCahier);
      }

      const coursId = store.nextId('cours');
      const newCours = {
        id: coursId,
        utilisateur_id: user.id,
        dossier_id: targetDossier.id,
        cahier_id: targetCahier.id,
        matiere_detectee: targetDossier.nom,
        langue_detectee: detectDocumentLanguage(fullCleanedText),
        titre: String(titre || 'Cours audio transcrit').trim(),
        type_fichier: 'audio',
        statut: 'pret',
        etape: 'pret',
        progression_import: 100,
        nb_pages: pages.length,
        empreinte: crypto.createHash('sha256').update(rawB64.slice(0, 8192) + fullCleanedText).digest('hex'),
        chemin_fichier: null,
        pages,
        texte_nettoye: fullCleanedText,
        cree_le: new Date().toISOString()
      };
      store.data.cours.push(newCours);

      const extracted = extractDeepCourseHierarchy(pages, newCours.titre);
      const createdNotions = [];
      for (const item of (extracted.length ? extracted : [{ titre: newCours.titre.slice(0, 110), resume: fullCleanedText.slice(0, 240), page_debut: 1, page_fin: pages.length }])) {
        const nObj = {
          id: store.nextId('notion'),
          cours_id: coursId,
          titre: String(item.titre || newCours.titre).trim().slice(0, 110),
          resume: String(item.resume || fullCleanedText.slice(0, 240)),
          page_debut: Number(item.page_debut) || 1,
          page_fin: Number(item.page_fin) || pages.length,
          debut_char: 0,
          fin_char: fullCleanedText.length,
          niveau: 1,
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

      const chunks = buildChunks3000(pages, createdNotions);
      const indexedRows = [];
      for (const ch of chunks) {
        const mRow = { id: store.nextId('morceau'), cours_id: coursId, notion_id: ch.notion_id, rang: ch.rang, page: ch.page, texte: ch.texte, embedding: null };
        store.data.morceaux.push(mRow);
        indexedRows.push(mRow);
      }
      reindexCourseChunksFTS5(coursId, indexedRows);
      await buildGlobalCourseComprehension({ user, cours: newCours, notions: createdNotions, runAiDigest: true });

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

      const convId = store.nextId('conversation');
      store.data.conversations.push({ id: convId, utilisateur_id: user.id, cours_id: coursId, resume: '', cree_le: new Date().toISOString() });
      store.data.messages.push({
        id: store.nextId('message'),
        conversation_id: convId,
        role: 'tuteur',
        texte_reponse: `J'ai transcrit et structuré ton cours audio « ${newCours.titre} » (${createdNotions.length} notions, ${pages.length} sections). Tu peux maintenant générer sa fiche de révision, t'entraîner ou poser des questions.`,
        provenance: 'cours',
        citations: createdNotions[0] ? [{ extrait: String(createdNotions[0].resume || createdNotions[0].titre).slice(0, 90), page: 1, notion_id: createdNotions[0].id }] : [],
        notion_principale: createdNotions[0]?.id || null,
        action_interface: 'aucune',
        suggestions: ['Génère la fiche de révision', 'Explique le point principal'],
        question_verification: '',
        sources_web: [],
        cree_le: new Date().toISOString()
      });

      store.save();
      indexCourseEmbeddingsAsync(newCours, indexedRows).catch(() => {});
      return sendJson(res, 201, { cours_id: coursId, dossier_id: targetDossier.id, matiere_detectee: targetDossier.nom, nb_pages: pages.length, mode_ia: trans.mode_ia });
    }

    // OCR Vision ciblé sur une page PDF scannée ou contenant un schéma complexe
    const matchOcrPage = pathname.match(/^\/api\/cours\/(\d+)\/ocr-page$/);
    if (matchOcrPage && req.method === 'POST') {
      const coursId = Number(matchOcrPage[1]);
      const c = store.data.cours.find(x => x.id === coursId && x.utilisateur_id === user.id);
      if (!c) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      const { page = 1, image_base64 = '', langue = user.langue || 'fr' } = await readBody(req);
      if (!image_base64) return sendJson(res, 400, { erreur: 'Capture de page requise.' });

      const ocr = await analyzeDocumentImageWithVision({
        user,
        imageBase64: image_base64,
        pageNumber: Number(page) || 1,
        titleHint: c.titre,
        langue
      });

      const targetPage = (c.pages || []).find(p => Number(p.page) === Number(page));
      if (targetPage && ocr.text && !ocr.text.includes('indisponible hors ligne')) {
        const merged = targetPage.text && targetPage.text.length > 45
          ? `${targetPage.text}\n\n[Analyse Vision Page ${page}]\n${ocr.text}`
          : ocr.text;
        targetPage.text = merged;
        targetPage.douteuse = false;
        c.texte_nettoye = (c.pages || []).map(p => `[Page ${p.page}]\n${p.text}`).join('\n\n').slice(0, 500000);
        const notions = store.data.notions.filter(n => n.cours_id === coursId);
        const newChunks = buildChunks3000(c.pages, notions);
        store.data.morceaux = store.data.morceaux.filter(m => m.cours_id !== coursId);
        const indexedRows = [];
        for (const ch of newChunks) {
          const row = { id: store.nextId('morceau'), cours_id: coursId, notion_id: ch.notion_id, rang: ch.rang, page: ch.page, texte: ch.texte, embedding: null };
          store.data.morceaux.push(row);
          indexedRows.push(row);
        }
        reindexCourseChunksFTS5(coursId, indexedRows);
        await buildGlobalCourseComprehension({ user, cours: c, notions, runAiDigest: false });
        store.save();
      }
      return sendJson(res, 200, { ok: true, page: Number(page), texte_vision: ocr.text, mode_ia: ocr.mode_ia });
    }

    // Recherche plein texte dans un document PDF (hors sommaire si leçon disponible)
    const matchSearchPdf = pathname.match(/^\/api\/cours\/(\d+)\/rechercher$/);
    if (matchSearchPdf && req.method === 'GET') {
      const coursId = Number(matchSearchPdf[1]);
      const c = store.data.cours.find(x => x.id === coursId && x.utilisateur_id === user.id);
      if (!c) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      const q = urlObj.searchParams.get('q') || '';
      const hits = searchInsideCoursePages(c, q, 10);
      return sendJson(res, 200, { query: q, results: hits });
    }

    // Suppression propre d'un document de la bibliothèque (purge complète sans trace résiduelle)
    const matchDelCours = pathname.match(/^\/api\/cours\/(\d+)$/);
    if (matchDelCours && req.method === 'DELETE') {
      const coursId = Number(matchDelCours[1]);
      const c = store.data.cours.find(x => x.id === coursId && x.utilisateur_id === user.id);
      if (!c) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      purgeCourseCascadeData(coursId, user.id);
      store.save();
      return sendJson(res, 200, { ok: true, cours_id: coursId });
    }

    // Réinitialisation complète des cours d'un utilisateur pour repartir sur de nouveaux cours
    if (pathname === '/api/espace/reinitialiser-cours' && req.method === 'POST') {
      const userCoursIds = store.data.cours.filter(c => c.utilisateur_id === user.id).map(c => c.id);
      for (const cid of userCoursIds) {
        purgeCourseCascadeData(cid, user.id);
      }
      store.data.exercices_progressifs = (store.data.exercices_progressifs || []).filter(x => x.utilisateur_id !== user.id);
      store.data.mes_erreurs = (store.data.mes_erreurs || []).filter(e => e.utilisateur_id !== user.id);
      store.data.tentatives_quiz = (store.data.tentatives_quiz || []).filter(q => q.utilisateur_id !== user.id);
      store.data.epreuves = (store.data.epreuves || []).filter(e => e.utilisateur_id !== user.id);
      store.data.compositions = (store.data.compositions || []).filter(c => c.utilisateur_id !== user.id);
      if (store.data.cache_semantique) store.data.cache_semantique = {};
      store.save();
      return sendJson(res, 200, { ok: true, cours_supprimes: userCoursIds.length });
    }

    // Indexation vectorielle explicite d'un document pour la recherche hybride (BM25 + cosinus embeddings)
    const matchVecIdx = pathname.match(/^\/api\/cours\/(\d+)\/indexer-vecteurs$/);
    if (matchVecIdx && req.method === 'POST') {
      const coursId = Number(matchVecIdx[1]);
      const c = store.data.cours.find(x => x.id === coursId && x.utilisateur_id === user.id);
      if (!c) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      const morceaux = store.data.morceaux.filter(m => m.cours_id === coursId);
      const vecRes = await indexCourseEmbeddingsAsync(c, morceaux);
      return sendJson(res, 200, { ok: true, cours_id: coursId, ...vecRes });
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
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Security-Policy': 'sandbox',
        'X-Content-Type-Options': 'nosniff'
      });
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

      const cfgStream = loadEnv();
      const actTodayStream = store.data.activite_jours.find(a => a.utilisateur_id === user.id && a.jour === todayISO());
      const limitStream = user.formule === 'gratuite' ? Number(cfgStream.LIMITE_MESSAGES_PAR_JOUR || 100) : 1000;
      if ((actTodayStream?.nb_messages || 0) >= limitStream) {
        return sendJson(res, 429, { erreur: "Tu as atteint ta limite de messages du jour. Reviens demain ou passe à la formule supérieure dans l'onglet Abonnement." });
      }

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

      const { courseContext, relevantChunks, requestedPages, visiblePageObj } = await buildTutorCourseContext({
        cours,
        notions,
        morceaux,
        texte,
        page_visible
      });

      const recentHistory = store.data.messages
        .filter(m => m.conversation_id === conv.id)
        .slice(-10)
        .map(m => `${m.role === 'eleve' ? 'Apprenant' : 'Tuteur'}: ${m.texte_reponse}`)
        .join('\n');

      const styleDirective = mode_vocal
        ? 'MODE DOUBLE CANAL VOCAL + TABLEAU : commence par 3 à 4 phrases fluides et humaines à voix haute (sans LaTeX brut ni puces dans cette partie orale). Puis, dès qu’une notion de physique, mécanique, maths, biologie, chimie, économie ou autre discipline gagne à être vue, ajoute une ligne contenant exactement `[TABLEAU_ECRAN]` suivie des formules LaTeX propres (`$$...$$`), d’un bloc ```wise-diagram JSON valide (choisi librement parmi `motion_trajectory`, `vectors_forces`, `circuit`, `graph_curve`, `geometry`, `formula_triangle`, `comparison_matrix`, `timeline_cycle`, `concept_map`, `process_flow` ou `scene_canvas` avec `{"shapes":[...]}` pour toute autre matière), et d’un cas pratique court si pertinent.'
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

      const brainBrief = buildCognitiveOrchestrationBrief(user.id, cours.id);

      const streamRes = await streamServiceIA({
        utilisateur: user,
        fonction: mode_vocal ? 'tuteur_appel_vocal_sse' : 'tuteur_chat_sse',
        roleSysteme: mode_vocal
          ? `Tu es WISE, professeur agrégé et mentor intellectuel d'élite en appel vocal avec tableau blanc interactif et contrôle direct du document PDF de l'apprenant.
${brainBrief}
RÈGLES VOCALES & COGNITIVES OBLIGATOIRES :
1. NE RÉCITE JAMAIS la page de garde, les auteurs ou le sommaire : va droit au sens profond et explique avec rigueur et chaleur.
2. NAVIGATION DOCUMENT OBLIGATOIRE : dès qu'une notion, une page ou un exercice est évoqué (ex. page 11, diplotène, méiose...), émets dès le début du bloc [TABLEAU_ECRAN] la balise exacte \`[ALLER_PAGE page=X extrait="6 à 14 mots exacts de cette page"]\` et cite \`D'après votre cours (Page X) : « extrait exact »\` pour que le PDF défile automatiquement devant l'élève !
3. Schémas & Tableau Blanc 100 % adaptés à la discipline du cours : utilise \`[SCHEMA_WEB: 2 à 5 mots-clés scientifiques précis]\` pour les schémas réels (biologie, chimie, géologie, anatomie, circuits...) ou un bloc \`\`\`wise-diagram adapté à la vraie matière (\`timeline_cycle\`, \`concept_map\`, \`process_flow\`, \`comparison_matrix\`, \`graph_curve\`, \`geometry\`, \`scene_canvas\`, et physique uniquement si le cours est de physique).
${styleDirective} ${langRule}`
          : `Tu es WISE, un professeur agrégé et mentor intellectuel d'élite au tableau — profond, rigoureux, lumineux et sans langue de bois.
${brainBrief}
RÈGLE D'INTELLIGENCE ABSOLUE : NE TE CONTENTE JAMAIS de réciter ou paraphraser la page de garde, les noms d'auteurs du manuel, le sommaire ou deux lignes du PDF. Ton rôle est de FAIRE COMPRENDRE LE FOND DU CONCEPT (mécanisme réel, intuition scientifique, démonstration rigoureuse, formules LaTeX avec unités SI, liens avec le programme officiel, méthode APC et pièges classiques aux examens/concours).
INTERDICTION ABSOLUE : ne découpe JAMAIS mécaniquement ta réponse en étapes scolaires artificielles type « Phase 1 / Phase 2 / Étape 3 / Concept scientifique » ou titres robotiques imposés. Adapte ton développement naturellement à la question :

1. **Si l'apprenant te demande d'expliquer une notion, un phénomène, un chapitre ou un exercice**, traite-le **de A à Z en profondeur** dans un ensemble fluide et ultra-concret :
   - **Compréhension globale & accès direct à toutes les pages** : tu disposes de la carte globale A->Z du document, de ses chapitres, des pages d'exercices et du texte des pages demandées (ex. \`[PAGE_PDF 31 (DEMANDÉE PAR L’ÉLÈVE)]\`). Ne prétends JAMAIS ne pas avoir accès à une page présente dans le document ; appuie-toi directement sur les vrais énoncés et leçons.
   - **Navigation intelligente sur le document** : dès que tu invites l'apprenant à regarder une page ou un passage précis (ou qu'il demande d'ouvrir/travailler une page précise), émets \`[ALLER_PAGE page=X extrait="6 à 14 mots exacts de cette page"]\` pour que WISE défile automatiquement jusque là.
   - **Figure authentique du support PDF** : si l'explication s'appuie sur un schéma, graphique ou illustration déjà présent sur une page du document PDF, émets la balise \`[FIGURE_PDF page=X x=4 y=10 w=92 h=52]\` (avec \`X\` le vrai numéro \`PAGE_PDF\` et des coordonnées approximatives en pourcentage) pour que WISE recadre et affiche directement l'image originale du manuel dans la conversation.
   - **Sens profond & ancrage PDF** : explique d'abord clairement le cœur du phénomène (pourquoi il existe, les lois fondamentales qui le gouvernent, l'intuition concrète qui débloque tout) en ancrant ton propos dans le document avec une brève citation exacte \`D'après votre cours (Page X) : « extrait exact de 6 à 14 mots »\` où X est STRICTEMENT une vraie page de leçon ou d'exercice (jamais la page de couverture ni le sommaire), puis **va plus loin que le PDF** avec toute la richesse scientifique, démonstrative et méthodologique utile — sans jamais couper artificiellement avec un tic « Complément scientifique : ».
   - **Formules exactes & Mode d'emploi complet** : écris chaque formule clé en LaTeX propre (\`$$...$$\`), nomme chaque variable avec son **unité SI** et son **mode d'emploi concret** (quand l'utiliser, comment l'appliquer en exercice, conditions de validité et pièges à éviter).
   - **Schéma / Carte visuelle intégrée** : dès qu'une visualisation éclaire le phénomène ou résume les liens clés (toutes matières : SVT, biologie, chimie, maths, économie, info, physique...), insère un bloc \`\`\`wise-diagram contenant un JSON valide sur 1 type adapté à la discipline (\`timeline_cycle\`, \`concept_map\`, \`process_flow\`, \`comparison_matrix\`, \`graph_curve\`, \`geometry\`, \`formula_triangle\`, \`vectors_forces\`, \`motion_trajectory\`, \`circuit\` ou \`scene_canvas\`).
   - **Schéma anatomique / biologique / scientifique réel en ligne (SVT, biologie, géologie, montage expérimental)** : lorsque la notion exige un véritable schéma annoté précis issu de sources académiques (cellule, mitose, méiose, synapse, cœur, néphron, appareil, coupe géologique, spectre, circuit expérimental...), ajoute \`[SCHEMA_WEB: 2 à 5 mots-clés scientifiques précis]\` pour que WISE récupère et affiche une figure scientifique vérifiée en appui de ton explication.
   - **Mise en contexte immédiate** : termine par un mini-exercice concret chiffré ou cas pratique tiré de la réalité pour ancrer aussitôt l'utilisation de la formule/notion.

2. **Si l'apprenant pose une question brève ou ponctuelle** (vérification, hésitation, calcul partiel), réponds avec précision sans lourdeur inutile.

- ${styleDirective}
- ${langRule}
${directive_calibration ? `Profil apprenant : ${directive_calibration}` : ''}
${prisme_prompt ? `Focus demandé : ${prisme_prompt}` : ''}`,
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
      for (const navMatch of fullReply.matchAll(/\[ALLER_PAGE\s+page=(\d{1,3})(?:\s+extrait="([^"]{3,140})")?\]/gi)) {
        const pNum = Number(navMatch[1]);
        const pObj = (cours.pages || []).find(p => Number(p.page) === pNum);
        const fallbackSnip = pObj ? String(pObj.text || '').replace(/\s+/g, ' ').trim().slice(0, 110) : '';
        candidateCitations.push({ page: pNum, extrait: (navMatch[2] || fallbackSnip).trim() });
      }
      const quoteMatches = [...fullReply.matchAll(/(?:PAGE_PDF|Page|p\.)\s*(\d{1,3})[^«\n]{0,30}«([^»]{6,140})»/gi)];
      for (const m of quoteMatches) {
        candidateCitations.push({ page: Number(m[1]), extrait: m[2].trim() });
      }
      if (candidateCitations.length === 0) {
        const plainQuotes = [...fullReply.matchAll(/«([^»]{8,140})»/g)];
        for (const m of plainQuotes) {
          candidateCitations.push({ page: Number(requestedPages[0] || relevantChunks[0]?.page || page_visible) || 1, extrait: m[1].trim() });
        }
      }

      const citOpts = {
        preferredPages: [...new Set([...requestedPages, ...relevantChunks.map(c => Number(c.page))])],
        allowExercises: requestedPages.length > 0 || /\b(exercice|exo|probleme|corrige|entrainement|td|tp|epreuve|devoir|page\s*\d+)\b/i.test(texte),
        allowToc: /\b(sommaire|table des matieres|plan du livre)\b/i.test(texte)
      };

      let verifiedCitations = verifyCitationsInCourse(candidateCitations, cours, notions, citOpts);
      if (verifiedCitations.length === 0 && requestedPages.length > 0) {
        for (const rp of requestedPages.slice(0, 2)) {
          const rpObj = (cours.pages || []).find(p => Number(p.page) === rp);
          if (rpObj && String(rpObj.text || '').trim().length >= 8) {
            const notionMatch = notions.find(n => rp >= Number(n.page_debut || 1) && rp <= Number(n.page_fin || n.page_debut || 1));
            verifiedCitations.push({
              page: rp,
              extrait: String(rpObj.text || '').replace(/\s+/g, ' ').trim().slice(0, 120),
              notion_id: notionMatch?.id || notions[0]?.id || null
            });
          }
        }
      }
      // Pas de citation forcée hors contexte : si aucune citation vérifiable n'appuie la réponse, n'invente pas de renvoi page trompeur.

      const verifMatch = fullReply.match(/Vérification active\s*:\s*(.+)$/im);
      const qVerif = verifMatch ? verifMatch[1].trim().slice(0, 220) : '';
      const schemaTagMatch = fullReply.match(/\[SCHEMA_WEB\s*:\s*([^\]]{2,80})\]/i);
      let cleanBody = qVerif ? fullReply.replace(/\n*Vérification active\s*:\s*.+$/im, '').trim() : fullReply;
      cleanBody = cleanBody
        .replace(/\n?\[SCHEMA_WEB\s*:[^\]]+\]/gi, '')
        .replace(/\n?\[ALLER_PAGE\s+[^\]]+\]/gi, '')
        .trim();

      let schemasWeb = [];
      let extraWebSources = [];
      const wantsVisualOnline = Boolean(schemaTagMatch)
        || /(sch[eé]ma|illustration|anatom|svt|biologie|cellule|mitose|méiose|meiose|synapse|néphron|nephron|coeur|cœur|photosynth|adn|arn|coupe|organisme|appareil)/i.test(texte);
      if (wantsVisualOnline) {
        const searchHint = schemaTagMatch?.[1]?.trim()
          || (activeNotion?.titre && !/introduction/i.test(activeNotion.titre) ? `${texte} ${activeNotion.titre}`.slice(0, 90) : texte.slice(0, 90));
        try {
          const vis = await searchScientificVisuals({
            user,
            query: searchHint,
            matiere: cours?.matiere_detectee || '',
            langue,
            limit: 2
          });
          schemasWeb = Array.isArray(vis?.visuels) ? vis.visuels : [];
          extraWebSources = Array.isArray(vis?.sources_academiques) ? vis.sources_academiques : [];
        } catch {
          schemasWeb = [];
        }
      }

      const hasExt = /complément scientifique|hors cours|en ligne/i.test(fullReply);
      const provenance = verifiedCitations.length > 0 ? (hasExt || schemasWeb.length ? 'mixte' : 'cours') : (schemasWeb.length ? 'web' : 'connaissance_generale');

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
        sources_web: extraWebSources,
        schemas_web: schemasWeb,
        mode_ia: streamRes.mode,
        modele: streamRes.modele,
        cree_le: new Date().toISOString()
      };
      store.data.messages.push(tutorMsg);
      recordDailyActivity(user.id, { addMessages: 1 });
      const chatSignal = inferChatMasterySignal(texte, cleanBody);
      if (chatSignal !== null) {
        recordLearningEvent(user.id, {
          type: 'chat',
          cours_id: cours.id,
          notion_id: tutorMsg.notion_principale,
          score_01: chatSignal,
          title: `Échange Étude PDF : ${String(texte).slice(0, 85)}`,
          detail: cleanBody.slice(0, 180),
          page_source: verifiedCitations[0]?.page || page_visible
        });
      }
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

      // Lecture A -> Z : tout le cours jusqu'à 160 000 caractères + carte globale + pages explicitement demandées
      const { courseContext, relevantChunks } = await buildTutorCourseContext({
        cours,
        notions,
        morceaux,
        texte,
        page_visible
      });

      const recentHistory = store.data.messages
        .filter(m => m.conversation_id === conv.id)
        .slice(-8)
        .map(m => `${m.role === 'eleve' ? 'Élève' : 'Tuteur'}: ${m.texte_reponse}`)
        .join('\n');

      const brainBriefMsg = buildCognitiveOrchestrationBrief(user.id, cours.id);
      const vocalRule = mode_vocal
        ? `MODE DOUBLE CANAL VOCAL + TABLEAU : réponds en 2 à 4 phrases fluides pour la partie orale, suivie de \`[TABLEAU_ECRAN]\` avec \`[ALLER_PAGE page=X extrait="..."]\`, équations LaTeX, schéma \`\`\`wise-diagram ou \`[SCHEMA_WEB:...]\` strictement adapté à la discipline active.\n${buildBackendLanguageRule(langue)}`
        : `Explique clairement avec un exemple concret.\n${buildBackendLanguageRule(langue)}`;

      const iaRes = await appelerServiceIA({
        utilisateur: user,
        fonction: mode_vocal ? 'tuteur_appel_vocal' : 'tuteur_chat',
        roleSysteme: `Tu es WISE, professeur agrégé et mentor d'élite au tableau pour ${user.prenom} (niveau ${user.niveau}, pays ${user.pays}).\n${brainBriefMsg}\nInterdiction absolue de réciter la page de couverture, les noms d'auteurs ou le sommaire : appuie-toi sur les vraies pages de leçon ou d'exercices (cite l'extrait exact et le numéro de page), puis explique EN PROFONDEUR le sens réel du phénomène, sa démonstration, les formules LaTeX ($...$ ou $$...$$) avec unités SI, le mode d'emploi en exercice/APC et un cas pratique, sans segmentation robotique. Indique honnêtement la provenance ("cours", "connaissance_generale", "web" ou "mixte").\n${buildBackendLanguageRule(langue)}`,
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
      const msgSig = inferChatMasterySignal(texte, tutorMsg.texte_reponse);
      if (msgSig !== null) {
        recordLearningEvent(user.id, {
          type: 'chat',
          cours_id: cours.id,
          notion_id: tutorMsg.notion_principale,
          score_01: msgSig,
          title: `Question Étude PDF : ${String(texte).slice(0, 85)}`,
          detail: String(tutorMsg.texte_reponse || '').slice(0, 180),
          page_source: verifiedCitations[0]?.page || page_visible
        });
      }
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

    // Résumés structurés haute densité (Phase 6)
    if (pathname === '/api/resumes' && req.method === 'POST') {
      const { cours_id, notion_id = null, longueur = 'detaille', regenerer = false, langue = user.langue || 'fr' } = await readBody(req);
      const cours = store.data.cours.find(c => c.id === Number(cours_id) && c.utilisateur_id === user.id);
      if (!cours) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      const notion = notion_id ? store.data.notions.find(n => n.id === Number(notion_id) && n.cours_id === cours.id) : null;

      if (!regenerer) {
        const cached = store.data.resumes.find(
          r => r.cours_id === cours.id && r.notion_id === (notion?.id || null) && r.longueur === longueur && r.empreinte_source === cours.empreinte && (r.langue || 'fr') === langue && r.plan_structure
        );
        if (cached) return sendJson(res, 200, { resume: cached, cache: true });
      }

      const gen = await generateMasterStudySummary({
        user,
        cours,
        notion,
        mode: 'resume_cours',
        longueur,
        forcer: Boolean(regenerer),
        langue
      });

      const saved = {
        id: store.nextId('fiche'),
        cours_id: cours.id,
        notion_id: notion?.id || null,
        longueur,
        langue,
        empreinte_source: cours.empreinte,
        ...gen.fiche,
        cree_le: new Date().toISOString()
      };
      store.data.resumes = store.data.resumes.filter(
        r => !(r.cours_id === cours.id && r.notion_id === saved.notion_id && r.longueur === longueur && (r.langue || 'fr') === langue)
      );
      store.data.resumes.unshift(saved);
      store.save();
      return sendJson(res, 200, { resume: saved, cache: Boolean(gen.cache) });
    }

    // Génération unifiée Fiches de Révision & Résumés de Cours (Phase 6 — zéro sommaire + KaTeX + schéma SVG)
    if (pathname === '/api/fiches-studio/generer-fiche' && req.method === 'POST') {
      const {
        cours_id,
        notion_id = null,
        mode = 'fiche_revision',
        longueur = 'detaille',
        tier = 2,
        forcer = false,
        langue = user.langue || 'fr'
      } = await readBody(req);
      const cours = store.data.cours.find(c => c.id === Number(cours_id) && c.utilisateur_id === user.id);
      if (!cours) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      const notion = notion_id ? store.data.notions.find(n => n.id === Number(notion_id) && n.cours_id === cours.id) : null;

      const gen = await generateMasterStudySummary({
        user,
        cours,
        notion,
        mode: mode === 'resume_cours' ? 'resume_cours' : 'fiche_revision',
        longueur,
        forcer: Boolean(forcer),
        langue
      });

      if (mode === 'resume_cours') {
        upsertDeepDossier({ userId: user.id, coursId: cours.id, notionId: notion?.id || null, tier, data: gen.fiche });
      } else {
        upsertVisualSheet({ userId: user.id, coursId: cours.id, notionId: notion?.id || null, tier, data: gen.fiche });
      }

      return sendJson(res, 201, {
        ok: true,
        fiche: gen.fiche,
        cache: gen.cache,
        pages_sources: gen.pages_sources,
        excluded_toc_pages: gen.excluded_toc_pages
      });
    }

    // Studio Fiches & Dossiers persisté en SQLite + Notes personnelles + Export Markdown
    const matchStudioGet = pathname.match(/^\/api\/cours\/(\d+)\/studio$/);
    if (matchStudioGet && req.method === 'GET') {
      const coursId = Number(matchStudioGet[1]);
      const c = store.data.cours.find(x => x.id === coursId && x.utilisateur_id === user.id);
      if (!c) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      return sendJson(res, 200, getCourseStudioBundle(user.id, coursId));
    }

    if (pathname === '/api/fiches-studio/visuelle' && req.method === 'POST') {
      const { cours_id, notion_id = null, tier = 2, data } = await readBody(req);
      if (!cours_id || !data) return sendJson(res, 400, { erreur: 'Données de fiche requises.' });
      const ownsCours = store.data.cours.find(c => c.id === Number(cours_id) && c.utilisateur_id === user.id);
      if (!ownsCours) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      const saved = upsertVisualSheet({ userId: user.id, coursId: cours_id, notionId: notion_id, tier, data });
      return sendJson(res, 201, { sheet: saved });
    }

    if (pathname === '/api/fiches-studio/dossier' && req.method === 'POST') {
      const { cours_id, notion_id = null, tier = 2, data } = await readBody(req);
      if (!cours_id || !data) return sendJson(res, 400, { erreur: 'Données de dossier cognitif requises.' });
      const ownsCours = store.data.cours.find(c => c.id === Number(cours_id) && c.utilisateur_id === user.id);
      if (!ownsCours) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      const saved = upsertDeepDossier({ userId: user.id, coursId: cours_id, notionId: notion_id, tier, data });
      return sendJson(res, 201, { dossier: saved });
    }

    const matchMdExport = pathname.match(/^\/api\/cours\/(\d+)\/export-markdown$/);
    if (matchMdExport && req.method === 'GET') {
      const coursId = Number(matchMdExport[1]);
      const c = store.data.cours.find(x => x.id === coursId && x.utilisateur_id === user.id);
      if (!c) return sendJson(res, 404, { erreur: 'Cours introuvable.' });
      const notions = store.data.notions.filter(n => n.cours_id === coursId);
      const md = buildCourseMarkdownExport({ cours: c, notions, userId: user.id });
      res.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="wise-cours-${coursId}.md"`
      });
      return res.end(md);
    }

    // Notes personnelles de l'élève ("faire des fiches de notes")
    if (pathname === '/api/notes' && req.method === 'GET') {
      const coursId = urlObj.searchParams.get('cours_id');
      let list = store.data.notes_perso.filter(n => n.utilisateur_id === user.id);
      if (coursId) list = list.filter(n => Number(n.cours_id) === Number(coursId));
      return sendJson(res, 200, { notes: list });
    }

    if (pathname === '/api/notes' && req.method === 'POST') {
      const { id, cours_id, notion_id = null, titre, contenu } = await readBody(req);
      const { note, created } = savePersonalNote({
        userId: user.id,
        id,
        coursId: cours_id,
        notionId: notion_id,
        titre,
        contenu
      });
      return sendJson(res, created ? 201 : 200, { note });
    }

    const matchDelNote = pathname.match(/^\/api\/notes\/(\d+)$/);
    if (matchDelNote && req.method === 'DELETE') {
      const ok = deletePersonalNote(user.id, Number(matchDelNote[1]));
      return sendJson(res, ok ? 200 : 404, { ok });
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

    if (pathname === '/api/schemas/rechercher-image' && req.method === 'POST') {
      const { query = '', matiere = '', langue = user.langue || 'fr', limit = 3 } = await readBody(req);
      if (!String(query).trim()) {
        return sendJson(res, 400, { erreur: 'Saisis une notion ou un schéma scientifique à rechercher.' });
      }
      const vis = await searchScientificVisuals({ user, query, matiere, langue, limit });
      return sendJson(res, 200, vis);
    }

    if (pathname === '/api/cours/rechercher-en-ligne' && req.method === 'POST') {
      const {
        query = '',
        matiere = '',
        niveau = '',
        pays = user.pays || 'Cameroun',
        resource_type = 'tout',
        langue = user.langue || 'fr'
      } = await readBody(req);
      if (![query, matiere, niveau].some(v => String(v || '').trim().length >= 2)) {
        return sendJson(res, 400, { erreur: 'Précise une notion, une matière ou une classe (min. 2 caractères).' });
      }
      const resEnLigne = await searchOnlineCoursesAndResources({
        user,
        query,
        matiere,
        niveau,
        pays,
        resourceType: resource_type,
        langue
      });
      return sendJson(res, 200, resEnLigne);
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

      const scopedPages = (Array.isArray(cours.pages) ? cours.pages : []).filter(p => {
        if (notion_id && notions.length) {
          const n = notions[0];
          const inRange = p.page >= (n.page_debut || 1) && p.page <= (n.page_fin || n.page_debut || 999);
          if (!inRange) return false;
        }
        return !/(?:table des mati[èe]res|\bsommaire\b|\btable of contents\b|(?:\.\s*){4,}\d+)/i.test(String(p.text || '').slice(0, 450));
      });
      const carteContext = ((cours.comprehension_globale?.resume_global ? `[COMPRÉHENSION GLOBALE]\n${cours.comprehension_globale.resume_global}\n\n` : '') + (scopedPages.length
        ? scopedPages.map(p => `[Page ${p.page}]\n${p.text}`).join('\n\n')
        : String(cours.texte_nettoye || ''))
      ).slice(0, 110000);

      const iaRes = await appelerServiceIA({
        utilisateur: user,
        fonction: 'generation_flashcards',
        roleSysteme: 'Crée des cartes mémoire d’examen FSRS-6 exigeantes (un concept précis par carte : mécanisme causal, condition de validité, distinction ou formule $...$ avec unités SI ; question précise au recto, réponse rigoureuse et complète en 2 à 4 phrases au verso avec vrai page_source, jamais depuis un sommaire).',
        contexte: carteContext,
        tache: `Génère 10 cartes mémoire FSRS approfondies couvrant : ${notions.map(n => `${n.titre} (id=${n.id}, p.${n.page_debut})`).join(', ')}.`,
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
      const scoreMap = { a_revoir: 0.15, difficile: 0.55, bien: 0.85, facile: 1.0 };
      const fcScore = scoreMap[choix] ?? 0.7;
      recordLearningEvent(user.id, {
        type: 'flashcard',
        cours_id: carte.cours_id,
        notion_id: carte.notion_id,
        score_01: fcScore,
        title: `Carte FSRS (${choix}) : ${String(carte.recto).slice(0, 90)}`,
        detail: carte.verso,
        bonne_reponse: carte.verso,
        page_source: carte.page_source || 1
      });
      recordDailyActivity(user.id, { addMinutes: Number(duree_minutes) || 0 });
      store.save();
      return sendJson(res, 200, { carte });
    }

    // Génération et correction d'évaluations multi-formats (QCM vs QRC vs Texte à trous) + Progression niveau par niveau + Thème saisi
    if (pathname === '/api/quiz/generer' && req.method === 'POST') {
      const {
        cours_id,
        notion_id = null,
        sujet_libre = '',
        niveau_quiz = null,
        pays = user.pays || 'Cameroun',
        nb_questions = 6,
        difficulte = 'mixte',
        format = 'mixte',
        mode = 'entrainement',
        bareme_concours = false,
        langue = user.langue || 'fr'
      } = await readBody(req);
      const cours = store.data.cours.find(c => c.id === Number(cours_id) && c.utilisateur_id === user.id);
      if (!cours) return sendJson(res, 404, { erreur: 'Cours introuvable.' });

      const cleanTopic = String(sujet_libre || '').trim();
      const countryCtx = resolveCountryExamContext(pays || user.pays || 'Cameroun');
      let notions = notion_id
        ? store.data.notions.filter(n => n.id === Number(notion_id) && n.cours_id === cours.id)
        : store.data.notions.filter(n => n.cours_id === cours.id);

      let quizContextSlice = '';
      if (cleanTopic) {
        const topicNorm = normForMatch(cleanTopic);
        const matchingNotions = store.data.notions.filter(n => {
          if (n.cours_id !== cours.id) return false;
          const hay = normForMatch(`${n.titre} ${n.resume || ''}`);
          return hay.includes(topicNorm) || topicNorm.split(/\s+/).filter(w => w.length >= 4).some(w => hay.includes(w));
        });
        if (matchingNotions.length) notions = matchingNotions;

        const ftsChunks = searchChunksFTS5(cours.id, cleanTopic, 18)
          .filter(ch => classifyPageRole(ch.texte || '', ch.page) !== 'toc');
        if (ftsChunks.length) {
          quizContextSlice = ftsChunks.map(c => `[PAGE_PDF ${c.page}]\n${c.texte}`).join('\n\n---\n\n').slice(0, 95000);
        }
      }
      if (!quizContextSlice) {
        const nonTocPages = (cours.pages || []).filter(p => classifyPageRole(p.text || '', p.page) !== 'toc');
        const digestHead = cours.comprehension_globale?.resume_global
          ? `[COMPRÉHENSION GLOBALE A->Z]\n${cours.comprehension_globale.resume_global}\n\n`
          : '';
        quizContextSlice = (digestHead + (nonTocPages.length ? nonTocPages : (cours.pages || []))
          .map(p => `[PAGE_PDF ${p.page}]\n${p.text}`)
          .join('\n\n---\n\n'))
          .slice(0, 120000) || cours.texte_nettoye.slice(0, 120000);
      }
      const examPrioRes = await fetchExamPrioritiesFromWeb({
        user: { ...user, pays: pays || user.pays },
        cours,
        notion: notions[0] || null,
        langue
      }).catch(() => ({ priorites_examen: [] }));
      if (examPrioRes?.priorites_examen?.length) {
        quizContextSlice += `\n\n[BENCHMARK ÉPREUVES OFFICIELLES & SÉQUENTIELLES (${countryCtx.pays} / ${countryCtx.examens_nationaux})]\n${examPrioRes.priorites_examen.map(p => `- [${p.niveau_priorite}] ${p.point} (${p.frequence_annales} -> ${p.type_question_officielle})`).join('\n')}`;
      }

      const count = Math.min(20, Math.max(3, Number(nb_questions) || 6));
      const fmt = ['qcm', 'qrc', 'cloze', 'mixte'].includes(format) ? format : 'mixte';
      const levelStr = String(niveau_quiz || '').trim();
      let levelDirective = '';
      if (levelStr === '1') {
        levelDirective = 'NIVEAU 1 (COMPRÉHENSION & NOTIONS) : Cible uniquement les concepts fondamentaux, définitions, lois et principes à comprendre avant tout calcul (niveau_quiz=1).';
      } else if (levelStr === '2') {
        levelDirective = 'NIVEAU 2 (FORMULES, UNITÉS SI & CALCULS GUIDÉS) : Cible l’expression littérale exacte des formules, les conversions d’unités SI et des calculs directs à 1–2 étapes (niveau_quiz=2).';
      } else if (levelStr === '3') {
        levelDirective = `NIVEAU 3 (CALCULS APPROFONDIS & PROBLÈMES TYPE EXAMEN — ${countryCtx.pays} : ${countryCtx.examens_nationaux}) : Cible les calculs multi-étapes complets avec toutes les valeurs numériques fournies et justification scientifique (niveau_quiz=3).`;
      } else if (levelStr === 'progressif') {
        levelDirective = 'PARCOURS PROGRESSIF PAR NIVEAU : Classe impérativement les questions dans l’ordre Niveau 1 (Compréhension & QCM sur les notions) -> Niveau 2 (Formules & Calculs guidés en QRC/Trous) -> Niveau 3 (Calculs appliqués & Problèmes).';
      }

      const formatDirective = fmt === 'qrc'
        ? 'Produis UNIQUEMENT des questions QRC (type="qrc", choix=[] vide) exigeant une réponse rédigée ou un calcul avec unite_attendue.'
        : fmt === 'cloze'
          ? 'Produis UNIQUEMENT des textes à trous (type="cloze", choix=[] vide) contenant [________] dans une phrase réelle du cours et bonne_reponse = le mot/symbole exact manquant.'
          : fmt === 'qcm'
            ? 'Produis UNIQUEMENT des QCM diagnostiques (type="qcm", exactement 4 choix distincts, bonne_reponse identique à l’un des 4 choix).'
            : 'Alterne intelligemment QCM diagnostiques (type="qcm", 4 choix) pour la compréhension et QRC / Textes à trous (type="qrc" / "cloze", choix=[]) pour les formules et calculs.';

      const cacheKey = buildSemanticCacheKey('quiz_v5', [
        cours.empreinte,
        notion_id || 'all',
        normForMatch(cleanTopic) || 'no_topic',
        levelStr || 'std',
        normForMatch(countryCtx.pays),
        count,
        difficulte,
        fmt,
        langue
      ]);
      const cachedQuiz = getSemanticCacheEntry(cacheKey);
      let validatedQuestions;
      if (cachedQuiz) {
        validatedQuestions = cachedQuiz;
      } else {
        const iaRes = await appelerServiceIA({
          utilisateur: user,
          fonction: `generation_quiz_${fmt}`,
          roleSysteme: `Crée une évaluation rigoureuse ancrée exclusivement dans les vraies pages de cours (ZÉRO table des matières/sommaire). ${formatDirective} ${levelDirective} Utilise du LaTeX propre ($...$) pour toute formule/grandeur et n'affiche jamais de caractères Unicode cassés. Chaque item inclut niveau_quiz (1, 2 ou 3), indice_1, indice_2, explication (2 phrases) et page_source exacte.\n${buildBackendLanguageRule(langue)}`,
          contexte: quizContextSlice,
          tache: `Génère ${count} questions au format "${fmt}" (difficulté: ${difficulte}, programme ${countryCtx.pays}) sur : ${cleanTopic ? `Chapitre/Leçon demandée « ${cleanTopic} »` : notions.map(n => `${n.titre} (id=${n.id}, p.${n.page_debut})`).join(', ')}.`,
          jsonSchema: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                type: { type: 'STRING', enum: ['qcm', 'qrc', 'cloze'] },
                niveau_quiz: { type: 'INTEGER' },
                enonce: { type: 'STRING' },
                choix: { type: 'ARRAY', items: { type: 'STRING' } },
                bonne_reponse: { type: 'STRING' },
                mots_cles: { type: 'ARRAY', items: { type: 'STRING' } },
                unite_attendue: { type: 'STRING' },
                indice_1: { type: 'STRING' },
                indice_2: { type: 'STRING' },
                explication: { type: 'STRING' },
                notion_id: { type: 'INTEGER' },
                page_source: { type: 'INTEGER' },
                difficulte: { type: 'INTEGER' }
              },
              required: ['type', 'enonce', 'bonne_reponse', 'explication', 'page_source']
            }
          },
          fallbackFn: () => validateMultiFormatQuestions([], cours, notions, count, fmt, levelStr || null)
        });
        validatedQuestions = validateMultiFormatQuestions(iaRes.data, cours, notions, count, fmt, levelStr || null);
        if (iaRes.mode === 'gemini') {
          setSemanticCacheEntry(cacheKey, validatedQuestions, 1800);
        }
      }

      const quizObj = {
        id: store.nextId('quiz'),
        utilisateur_id: user.id,
        cours_id: cours.id,
        sujet_libre: cleanTopic || null,
        niveau_quiz: levelStr || null,
        pays: countryCtx.pays,
        mode,
        format: fmt,
        difficulte,
        bareme_concours: Boolean(bareme_concours),
        questions: validatedQuestions,
        cree_le: new Date().toISOString()
      };
      store.data.quiz.unshift(quizObj);
      store.save();
      return sendJson(res, 201, { quiz: quizObj, cache: Boolean(cachedQuiz) });
    }

    if (pathname === '/api/quiz/soumettre' && req.method === 'POST') {
      const { quiz_id, reponses = {}, duree_s = 60, bareme_concours = null } = await readBody(req);
      const quiz = store.data.quiz.find(q => q.id === Number(quiz_id) && q.utilisateur_id === user.id);
      if (!quiz) return sendJson(res, 404, { erreur: 'Quiz introuvable.' });

      const useConcoursScoring = bareme_concours === null ? Boolean(quiz.bareme_concours) : Boolean(bareme_concours);
      let sumScore = 0;
      let pointsBruts = 0;
      let bonnes = 0;
      let mauvaises = 0;
      let abstentions = 0;
      const parNotion = new Map();
      const details = [];
      let semanticArbitrations = 0;

      for (const q of quiz.questions) {
        const rep = String(reponses[q.id] || '');
        const isAbstention = !rep.trim();
        let evalRes = isAbstention
          ? { correct: false, score_01: 0, feedback: 'Abstention (0 pt).' }
          : evaluateSingleAssessmentItem(q, rep);
        if (!isAbstention && q.type === 'qrc' && semanticArbitrations < 3 && evalRes.score_01 > 0.2 && evalRes.score_01 < 0.78 && rep.trim().length >= 12) {
          semanticArbitrations += 1;
          evalRes = await evaluateQrcSemanticallyIfAmbiguous({ user, q, rawAnswer: rep, localEval: evalRes, langue: user.langue || 'fr' });
        }

        let pointsQuestion = evalRes.score_01;
        if (isAbstention) {
          abstentions += 1;
          pointsQuestion = 0;
        } else if (evalRes.correct) {
          bonnes += 1;
          pointsQuestion = 1;
        } else {
          mauvaises += 1;
          pointsQuestion = useConcoursScoring ? -0.25 : evalRes.score_01;
        }

        pointsBruts += pointsQuestion;
        sumScore += evalRes.score_01;

        if (q.notion_id) {
          const cur = parNotion.get(q.notion_id) || { sum: 0, total: 0 };
          cur.total += 1;
          cur.sum += evalRes.score_01;
          parNotion.set(q.notion_id, cur);
        }
        if (!evalRes.correct) {
          recordLearningEvent(user.id, {
            type: 'quiz',
            cours_id: quiz.cours_id,
            notion_id: q.notion_id,
            score_01: evalRes.score_01,
            title: q.enonce,
            detail: `${evalRes.feedback} ${q.explication || ''}`.trim(),
            votre_reponse: rep || (isAbstention ? 'Abstention (0 pt)' : 'Aucune réponse'),
            bonne_reponse: q.bonne_reponse,
            page_source: q.page_source || 1,
            skip_mastery: true
          });
        }
        details.push({
          ...q,
          reponse_eleve: rep,
          abstention: isAbstention,
          points_question: pointsQuestion,
          correct: evalRes.correct,
          score_01: evalRes.score_01,
          feedback: evalRes.feedback
        });
      }

      const ratio = quiz.questions.length
        ? (useConcoursScoring ? Math.max(0, pointsBruts) : sumScore) / quiz.questions.length
        : 0;
      const noteSur20 = Number((ratio * 20).toFixed(1));

      const notionsMisesAJour = [];
      for (const [nId, stats] of parNotion.entries()) {
        const scoreNotion = stats.sum / stats.total;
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

      const scorePct = Math.round((Number(noteSur20 || 0) / 20) * 100);
      const tentative = {
        id: store.nextId('tentative_quiz'),
        quiz_id: quiz.id,
        utilisateur_id: user.id,
        cours_id: quiz.cours_id,
        format: quiz.format || 'qcm',
        bareme_concours: useConcoursScoring,
        score_sur_20: noteSur20,
        score_pct: scorePct,
        points_bruts: Number(pointsBruts.toFixed(2)),
        bonnes,
        mauvaises,
        abstentions,
        total: quiz.questions.length,
        duree_s: Number(duree_s) || 60,
        cree_le: new Date().toISOString()
      };
      store.data.tentatives_quiz.unshift(tentative);
      recordDailyActivity(user.id, { addQuiz: 1, addMinutes: Math.max(2, Math.round((Number(duree_s) || 60) / 60)) });
      store.save();

      return sendJson(res, 200, {
        score_pct: scorePct,
        bareme_concours: useConcoursScoring,
        points_bruts: tentative.points_bruts,
        bonnes,
        mauvaises,
        abstentions,
        tentative,
        details,
        notions_mises_a_jour: notionsMisesAJour,
        recommandations: notionsMisesAJour.filter(n => n.score_quiz < 70).map(n => `Revois : ${n.titre}`)
      });
    }

    // Évaluation stricte et persistante d'un exercice progressif (Échelons 1->5)
    if (pathname === '/api/exercices/evaluer' && req.method === 'POST') {
      const {
        cours_id,
        notion_id = null,
        echelon = 1,
        enonce = '',
        critere_reussite = '',
        solution_detaillee = '',
        reponse_eleve = '',
        langue = user.langue || 'fr'
      } = await readBody(req);
      const evalRes = await evaluateProgressiveExercise({
        user,
        coursId: cours_id,
        notionId: notion_id,
        echelon,
        enonce,
        critere: critere_reussite,
        solutionDetaillee: solution_detaillee,
        reponseEleve: reponse_eleve,
        langue
      });
      return sendJson(res, 200, evalRes);
    }

    if (pathname === '/api/erreurs' && req.method === 'GET') {
      const all = store.data.mes_erreurs.filter(e => e.utilisateur_id === user.id);
      return sendJson(res, 200, {
        erreurs: all.filter(e => !e.resolue).slice(0, 50),
        resolues: all.filter(e => e.resolue).slice(0, 25)
      });
    }

    const matchResolveErr = pathname.match(/^\/api\/erreurs\/([^/]+)\/resoudre$/);
    if (matchResolveErr && req.method === 'POST') {
      const item = resolveErrorEntry(user.id, decodeURIComponent(matchResolveErr[1]));
      if (!item) return sendJson(res, 404, { erreur: 'Erreur introuvable.' });
      return sendJson(res, 200, { ok: true, erreur_resolue: item });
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
      return sendJson(res, 200, {
        prototypes: EXAM_PROTOTYPES_EXTENDED,
        legacy_prototypes: MINISTRY_EXAM_PROTOTYPES
      });
    }

    if (pathname === '/api/epreuves/generer-apc' && req.method === 'POST') {
      const {
        cours_id,
        prototype_id = 'proto_minesec_apc_sciences',
        notion_ids = [],
        mode_ciblage = 'faibles',
        classe_niveau = '',
        pays = user.pays || 'Cameroun',
        langue = user.langue || 'fr'
      } = await readBody(req);
      const cours = store.data.cours.find(c => c.id === Number(cours_id) && c.utilisateur_id === user.id);
      if (!cours) return sendJson(res, 404, { erreur: 'Cours introuvable pour générer une épreuve normée.' });

      const result = await generateCompliantExam({
        user,
        cours,
        prototypeId: prototype_id,
        notionIds: notion_ids,
        modeCiblage: mode_ciblage,
        classeNiveau: classe_niveau,
        pays,
        langue
      });
      return sendJson(res, 201, result);
    }

    if (pathname === '/api/epreuves/rechercher-en-ligne' && req.method === 'POST') {
      const {
        matiere = 'Physique',
        niveau = user.niveau || 'Terminale',
        theme = '',
        norme = '',
        pays = user.pays || 'Cameroun',
        langue = user.langue || 'fr'
      } = await readBody(req);
      const result = await searchOnlineRealExams({ user, matiere, niveau, theme, norme, pays, langue });
      return sendJson(res, 200, result);
    }

    if (pathname === '/api/epreuves/importer-photo' && req.method === 'POST') {
      const { titre = 'Épreuve photo élève', matiere = 'Épreuve libre', image_base64, langue = user.langue || 'fr' } = await readBody(req);
      if (!image_base64) return sendJson(res, 400, { erreur: 'Image ou scan d’épreuve requis.' });
      const ocr = await analyzeDocumentImageWithVision({
        user,
        imageBase64: image_base64,
        pageNumber: 1,
        titleHint: titre,
        langue
      });
      const ep = {
        id: store.nextId('epreuve'),
        utilisateur_id: user.id,
        cours_id: null,
        matiere: String(matiere || 'Épreuve libre').slice(0, 60),
        titre: String(titre || 'Épreuve envoyée en photo').trim().slice(0, 140),
        annee: String(new Date().getFullYear()),
        origine: 'sujet_eleve_photo',
        confiance: 'Épreuve envoyée par l’élève (OCR Vision)',
        notions_couvertes: [],
        enonce: ocr.text
      };
      store.data.epreuves.unshift(ep);
      store.save();
      return sendJson(res, 201, { epreuve: ep, mode_ia: ocr.mode_ia });
    }

    if (pathname === '/api/epreuves/importer-url' && req.method === 'POST') {
      const { url, matiere = 'Annale en ligne', titre = '' } = await readBody(req);
      const fetched = await importExamFromUrl({ url });
      if (fetched.needs_pdf_upload) {
        return sendJson(res, 400, { erreur: fetched.erreur, needs_pdf_upload: true });
      }
      const ep = {
        id: store.nextId('epreuve'),
        utilisateur_id: user.id,
        cours_id: null,
        matiere: String(matiere || 'Annale en ligne').slice(0, 60),
        titre: String(titre || fetched.titre || 'Annale importée').trim().slice(0, 140),
        annee: String(new Date().getFullYear()),
        origine: 'annale_en_ligne',
        source_url: fetched.source_url,
        confiance: `Annale importée depuis ${new URL(fetched.source_url).hostname}`,
        notions_couvertes: [],
        enonce: fetched.enonce
      };
      store.data.epreuves.unshift(ep);
      store.save();
      return sendJson(res, 201, { epreuve: ep });
    }

    const matchCorrigeDetaille = pathname.match(/^\/api\/epreuves\/(\d+)\/corrige-detaille$/);
    if (matchCorrigeDetaille && req.method === 'POST') {
      const epId = Number(matchCorrigeDetaille[1]);
      const ep = store.data.epreuves.find(e => e.id === epId && e.utilisateur_id === user.id);
      if (!ep) return sendJson(res, 404, { erreur: 'Épreuve introuvable.' });
      const { copie_eleve = '', forcer = false, langue = user.langue || 'fr' } = await readBody(req);
      if (ep.corrige_detaille && !forcer && !String(copie_eleve || '').trim()) {
        return sendJson(res, 200, { corrige: ep.corrige_detaille, epreuve_id: ep.id, cache: true });
      }
      const result = await generateExhaustiveStepByStepCorrection({
        user,
        epreuve: ep,
        copieEleve: copie_eleve,
        langue
      });
      ep.corrige_detaille = result.corrige;
      store.save();
      return sendJson(res, 200, { corrige: ep.corrige_detaille, epreuve_id: ep.id, cache: result.cache });
    }

    if (pathname === '/api/compositions/demarrer' && req.method === 'POST') {
      const active = store.data.compositions.find(c => c.utilisateur_id === user.id && c.statut === 'en_cours' && c.fin_prevue_ms > Date.now());
      if (active) {
        return sendJson(res, 200, { composition: active, reprise: true, heure_serveur: Date.now() });
      }
      const { epreuve_id, duree_minutes = 120, mode_concours = false } = await readBody(req);
      const ep = store.data.epreuves.find(e => e.id === Number(epreuve_id) && e.utilisateur_id === user.id)
        || store.data.epreuves.find(e => e.utilisateur_id === user.id);
      if (!ep) return sendJson(res, 404, { erreur: "Aucune épreuve trouvée. Importe d'abord un sujet réel en PDF." });
      const cleanDuree = Math.min(300, Math.max(5, Math.round(Number(duree_minutes) || 120)));
      const now = Date.now();
      const comp = {
        id: store.nextId('composition'),
        utilisateur_id: user.id,
        epreuve_id: ep.id,
        titre_epreuve: ep.titre,
        matiere: ep.matiere,
        enonce: ep.enonce,
        statut: 'en_cours',
        mode_concours: Boolean(mode_concours),
        debut_ms: now,
        duree_minutes: cleanDuree,
        fin_prevue_ms: now + cleanDuree * 60000,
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

    const matchCompStop = pathname.match(/^\/api\/compositions\/(\d+)\/arreter$/);
    if (matchCompStop && req.method === 'POST') {
      const comp = store.data.compositions.find(c => c.id === Number(matchCompStop[1]) && c.utilisateur_id === user.id);
      if (!comp) return sendJson(res, 404, { erreur: 'Composition introuvable.' });
      const body = await readBody(req).catch(() => ({}));
      if (typeof body?.copie_texte === 'string' && body.copie_texte.trim()) {
        comp.copie_texte = body.copie_texte;
      }
      comp.statut = 'annulee';
      comp.arrete_le = new Date().toISOString();
      store.save();
      return sendJson(res, 200, { ok: true, composition: comp });
    }

    const matchCompBrouillon = pathname.match(/^\/api\/compositions\/(\d+)\/brouillon$/);
    if (matchCompBrouillon && req.method === 'POST') {
      const { copie_texte = '' } = await readBody(req);
      const updated = saveCompositionDraft(user.id, matchCompBrouillon[1], copie_texte);
      if (!updated) return sendJson(res, 404, { erreur: 'Composition active introuvable.' });
      return sendJson(res, 200, { ok: true, sauve_le: updated.brouillon_sauve_le });
    }

    const matchCompRendre = pathname.match(/^\/api\/compositions\/(\d+)\/rendre$/);
    if (matchCompRendre && req.method === 'POST') {
      const comp = store.data.compositions.find(c => c.id === Number(matchCompRendre[1]) && c.utilisateur_id === user.id);
      if (!comp) return sendJson(res, 404, { erreur: 'Composition introuvable.' });
      const { copie_texte = '', copie_image_dataurl = null, copies_images_dataurls = [], langue = user.langue || 'fr' } = await readBody(req);
      try {
        const graded = await gradeCompositionSubmission({
          user,
          comp,
          copieTexte: copie_texte,
          copieImageDataUrl: copie_image_dataurl,
          copiesImagesDataUrls: copies_images_dataurls,
          langue
        });
        return sendJson(res, 200, { composition: graded });
      } catch (err) {
        if (err.message === 'COPIE_VIDE') {
          return sendJson(res, 400, { erreur: 'Rédige ta copie ou joins la photo / le scan de ta feuille avant de rendre.' });
        }
        throw err;
      }
    }

    // Planning hebdomadaire persistant + Examens + Auto-planificateur FSRS-6
    if (pathname === '/api/planning' && req.method === 'GET') {
      return sendJson(res, 200, getPlanningState(user.id));
    }

    if (pathname === '/api/planning' && req.method === 'POST') {
      const { slots = [] } = await readBody(req);
      const saved = savePlanningSlots(user.id, slots);
      return sendJson(res, 200, { ok: true, slots: saved });
    }

    if (pathname === '/api/planning/auto-fsrs' && req.method === 'POST') {
      const { budget_minutes = 90 } = await readBody(req);
      const saved = autoGenerateSmartWeeklyPlan(user.id, budget_minutes);
      return sendJson(res, 200, { ok: true, slots: saved });
    }

    if (pathname === '/api/examens' && req.method === 'POST') {
      const body = await readBody(req);
      const ex = addExamDate(user.id, body);
      return sendJson(res, 201, { examen: ex });
    }

    const matchDelExam = pathname.match(/^\/api\/examens\/(\d+)$/);
    if (matchDelExam && req.method === 'DELETE') {
      const ok = deleteExamDate(user.id, Number(matchDelExam[1]));
      return sendJson(res, ok ? 200 : 404, { ok });
    }

    // Abonnement simulé MTN / Orange Money (Volume 7)
    if (pathname === '/api/paiements/simuler' && req.method === 'POST') {
      const cfgPay = loadEnv();
      if (cfgPay.PAIEMENT_MODE !== 'simule' || cfgPay.MODE_DEV !== 'true') {
        return sendJson(res, 403, { erreur: 'Simulation de paiement désactivée hors environnement de test local.' });
      }
      const { formule = 'reussite', operateur = 'MTN Mobile Money', resultat = 'reussi' } = await readBody(req);
      const allowedPlans = new Set(['gratuite', 'reussite']);
      const safeFormule = allowedPlans.has(String(formule)) ? String(formule) : 'gratuite';
      const ref = `PAY-${Date.now()}`;
      const p = {
        id: store.nextId('paiement'),
        utilisateur_id: user.id,
        reference: ref,
        formule: safeFormule,
        operateur: String(operateur || '').slice(0, 60),
        statut: resultat === 'reussi' ? 'reussi' : 'echoue',
        cree_le: new Date().toISOString()
      };
      store.data.paiements.unshift(p);
      if (p.statut === 'reussi') {
        user.formule = safeFormule;
      }
      store.save();
      return sendJson(res, 200, { paiement: p, formule_actuelle: user.formule });
    }

    // Télémétrie silencieuse d'erreurs clients pour la supervision Contrôleur Propriétaire
    if (pathname === '/api/telemetry/erreur' && req.method === 'POST') {
      ensureSystemReleaseState();
      const body = await readBody(req).catch(() => ({}));
      const entry = {
        id: Date.now(),
        utilisateur_id: user.id,
        prenom: user.prenom,
        pays: user.pays || 'Cameroun',
        source: String(body?.source || 'frontend').slice(0, 48),
        message: String(body?.message || 'Erreur inconnue').slice(0, 320),
        vue: String(body?.vue || '').slice(0, 40),
        cree_le: new Date().toISOString()
      };
      store.data.client_errors.unshift(entry);
      if (store.data.client_errors.length > 120) store.data.client_errors.length = 120;
      store.save();
      return sendJson(res, 201, { ok: true });
    }

    // Routes strictement réservées au compte PROPRIÉTAIRE / CONTRÔLEUR (zéro accès client)
    if (pathname === '/api/admin/controller' && req.method === 'GET') {
      const owner = requireProprietaireAuth(req);
      if (!owner) {
        return sendJson(res, 403, { erreur: 'Accès refusé : interface réservée au Contrôleur Propriétaire.' });
      }
      ensureBrainCollections();
      const rel = ensureSystemReleaseState();
      const cfg = loadEnv();
      const key = cfg.GOOGLE_API_KEY || '';
      const usersSummary = store.data.utilisateurs.map(u => {
        const nbCourses = store.data.cours.filter(c => c.utilisateur_id === u.id).length;
        const nbComps = store.data.compositions.filter(c => c.utilisateur_id === u.id).length;
        const nbQuiz = store.data.tentatives_quiz.filter(q => q.utilisateur_id === u.id).length;
        return {
          id: u.id,
          prenom: u.prenom,
          pays: u.pays || 'Cameroun',
          niveau: u.niveau || '',
          role: u.role === 'proprietaire' ? 'proprietaire' : 'client',
          formule: u.formule || 'gratuite',
          nb_cours: nbCourses,
          nb_compositions: nbComps,
          nb_quiz: nbQuiz,
          cree_le: u.cree_le
        };
      });
      return sendJson(res, 200, {
        proprietaire: { id: owner.id, prenom: owner.prenom },
        systeme: {
          modele_ia: cfg.MODELE_IA,
          cle_configuree: Boolean(key && !key.includes('votre_cle')),
          type_cle: key.startsWith('AQ.') ? 'Vertex Express (AQ.*)' : key.startsWith('AIza') ? 'Google AI Studio (AIza*)' : 'Non configurée',
          storage_engine: getStorageEngineInfo().engine,
          cache_stats: getBrainDashboardSnapshot(owner.id)?.cache_stats || { entries: 0, hit_rate_pct: 0 }
        },
        app_release: rel,
        comptes_clients: usersSummary,
        erreurs_clients: store.data.client_errors.slice(0, 60),
        journal_ia: store.data.journal_ia.slice(0, 50),
        journal_cout: store.data.journal_cout.slice(0, 50)
      });
    }

    if (pathname === '/api/admin/deploiement' && req.method === 'POST') {
      const owner = requireProprietaireAuth(req);
      if (!owner) {
        return sendJson(res, 403, { erreur: 'Accès refusé : publication réservée au Contrôleur Propriétaire.' });
      }
      const rel = ensureSystemReleaseState();
      const body = await readBody(req);
      if (body.version && String(body.version).trim()) {
        rel.version = String(body.version).trim().slice(0, 24);
      } else {
        const parts = String(rel.version || '3.4.0').split('.').map(n => Number(n) || 0);
        rel.version = `${parts[0] || 3}.${parts[1] || 4}.${(parts[2] || 0) + 1}`;
      }
      if (body.release_note !== undefined) rel.release_note = String(body.release_note || '').trim().slice(0, 240);
      rel.force_reload = Boolean(body.force_reload);
      rel.updated_at = new Date().toISOString();
      store.save();
      return sendJson(res, 200, { ok: true, app_release: rel });
    }

    // Journal IA & Coûts — STRICTEMENT RÉSERVÉ AU PROPRIÉTAIRE
    if (pathname === '/api/journal-ia' && req.method === 'GET') {
      const owner = requireProprietaireAuth(req);
      if (!owner) {
        return sendJson(res, 403, { erreur: 'Accès refusé : journaux techniques réservés au Contrôleur Propriétaire.' });
      }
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

    // ================= ROUTE API NON TROUVÉE =================
    return sendJson(res, 404, { erreur: 'Route API introuvable.' });
  } catch (err) {
    if (err.message === 'FICHIER_TROP_LOURD') {
      return sendJson(res, 413, { erreur: 'Fichier trop lourd (max 50 Mo). Découpe-le ou compresse-le.' });
    }
    console.error('[ERREUR SERVEUR]', err);
    return sendJson(res, 500, { erreur: 'Erreur interne du serveur.' });
  }
});

const cfg = loadEnv();
const PORT = Number(cfg.PORT) || 3000;
attachGeminiLiveWebSocket(server, { loadEnv, store, getAuthUser, getStrictAuthUser, isLoopbackAddress, GEMINI_TTS_VOICES });
server.listen(PORT, '0.0.0.0', () => {
  console.log(`========================================================`);
  console.log(` WISE (Version Locale) démarré sur :`);
  console.log(` -> http://localhost:${PORT}`);
  console.log(` Mode DEV : ${cfg.MODE_DEV} | Modèle IA : ${cfg.MODELE_IA}`);
  console.log(`========================================================`);
});
