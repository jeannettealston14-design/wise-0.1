// Moteur de Recherche de Schémas Scientifiques & Illustrations Authentiques (SVT, Physique, Chimie, Maths, Géologie)
// Interroge Wikimedia Commons, Wikipedia (FR/EN) et les sources académiques via Gemini Web Search sans jamais inventer d'URL.

import { appelerServiceIA, normForMatch } from '../ia.mjs';
import {
  ensureBrainCollections,
  buildSemanticCacheKey,
  getSemanticCacheEntry,
  setSemanticCacheEntry
} from '../brain-engine.mjs';

const BLOCKED_MEDIA_TERMS = [
  'flag', 'drapeau', 'icon', 'logo', 'coat_of_arms', 'blason', 'portrait', 'photo_',
  'commons-logo', 'question_book', 'edit-clear', 'ambox', 'padlock', 'OOjs', 'Crystal_',
  'Nuvola_', 'Map_', 'locator', 'silhouette_question', 'Wikibooks', 'Wikimedia'
];

function isAcceptableDiagramTitle(title = '', mime = '') {
  const lower = String(title || '').toLowerCase();
  const mimeLower = String(mime || '').toLowerCase();
  if (!mimeLower.startsWith('image/') || mimeLower.includes('tiff') || mimeLower.includes('djvu')) return false;
  if (/\.(pdf|djvu|ogv|webm|tiff?|gif)$/i.test(lower)) return false;
  if (BLOCKED_MEDIA_TERMS.some(term => lower.includes(term.toLowerCase()))) return false;
  return true;
}

function stripHtmlTags(raw = '') {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchJsonWithTimeout(url, timeoutMs = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'WISE-Edu-Agent/1.0 (https://localhost; educational research)',
        Accept: 'application/json'
      },
      signal: controller.signal
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const VISUAL_META_STOPWORDS = new Set([
  'schema', 'schemas', 'diagram', 'diagramme', 'figure', 'illustration', 'image', 'photo',
  'biologie', 'svt', 'svteehb', 'physique', 'chimie', 'mathematiques', 'maths', 'geologie',
  'science', 'sciences', 'anatomie', 'anatomy', 'structure', 'fonctionnement', 'cours',
  'explication', 'avec', 'sans', 'dans', 'pour', 'sur', 'par', 'des', 'les', 'une', 'the', 'and', 'with', 'from'
]);

function extractDomainTokens(terms = []) {
  const out = new Set();
  for (const t of terms) {
    const clean = normForMatch(t);
    for (const tok of clean.split(/\s+/)) {
      if (tok.length >= 3 && !VISUAL_META_STOPWORDS.has(tok)) {
        out.add(tok);
      }
    }
  }
  return [...out];
}

function countTokenMatches(haystack, domainTokens) {
  if (!domainTokens.length) return 1;
  const normHay = normForMatch(haystack);
  let hits = 0;
  for (const tok of domainTokens) {
    const stem = tok.length >= 6 ? tok.slice(0, -1) : tok;
    if (normHay.includes(tok) || (stem.length >= 5 && normHay.includes(stem))) {
      hits += 1;
    }
  }
  return hits;
}

/** Recherche des schémas / diagrammes vectoriels ou PNG directement sur Wikimedia Commons (namespace File:). */
async function queryWikimediaCommonsDiagrams(searchTerm, limit = 6, domainTokens = []) {
  const q = String(searchTerm || '').trim();
  if (!q) return [];
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: q,
    gsrlimit: String(Math.min(14, Math.max(6, limit * 3))),
    prop: 'imageinfo',
    iiprop: 'url|mime|size|extmetadata',
    iiurlwidth: '920',
    format: 'json'
  });

  let data = await fetchJsonWithTimeout(`https://commons.wikimedia.org/w/api.php?${params.toString()}`);
  let pages = Object.values(data?.query?.pages || {});

  if (pages.length < 2) {
    params.set('gsrsearch', `(${q}) (diagram OR anatomy OR structure OR svg)`);
    data = await fetchJsonWithTimeout(`https://commons.wikimedia.org/w/api.php?${params.toString()}`);
    const extraPages = Object.values(data?.query?.pages || {});
    const seenIds = new Set(pages.map(p => p.pageid));
    for (const ep of extraPages) {
      if (!seenIds.has(ep.pageid)) pages.push(ep);
    }
  }

  const results = [];
  for (const p of pages) {
    const info = Array.isArray(p?.imageinfo) ? p.imageinfo[0] : null;
    if (!info) continue;
    const title = String(p.title || '').replace(/^File:/i, '');
    if (!isAcceptableDiagramTitle(title, info.mime)) continue;
    if ((info.width && info.width < 220) || (info.height && info.height < 160)) continue;

    const imageUrl = info.thumburl || info.url;
    if (!imageUrl || !/^https:\/\//i.test(imageUrl)) continue;

    const meta = info.extmetadata || {};
    const rawDesc = stripHtmlTags(meta.ImageDescription?.value || '');
    const cleanTitle = title.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const tokenHits = countTokenMatches(`${cleanTitle} ${rawDesc}`, domainTokens);
    if (domainTokens.length > 0 && tokenHits === 0) continue;

    const isSvg = String(info.mime || '').includes('svg') || /\.svg$/i.test(title);
    const hasLangMatch = /\b(fr|diagram|labeled|anatom|cell|mitochon|synapse|coeur|heart)\b/i.test(`${title} ${rawDesc}`);
    const rank = tokenHits * 45 + (isSvg ? 28 : 12) + (hasLangMatch ? 12 : 0) + (rawDesc.length > 20 ? 8 : 0);

    results.push({
      titre: cleanTitle.slice(0, 110),
      legende: (rawDesc || cleanTitle).slice(0, 220),
      image_url: imageUrl,
      source_url: info.descriptionurl || imageUrl,
      source_nom: 'Wikimedia Commons',
      licence: stripHtmlTags(meta.LicenseShortName?.value || 'Licence libre éducative').slice(0, 48),
      type_media: isSvg ? 'schema_svg' : 'illustration_scientifique',
      score: rank
    });
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}

/** Recherche d'illustrations de référence associées aux articles Wikipedia FR / EN. */
async function queryWikipediaLeadFigures(searchTerm, lang = 'fr', limit = 4) {
  const host = lang === 'en' ? 'en.wikipedia.org' : 'fr.wikipedia.org';
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: searchTerm,
    gsrlimit: String(limit),
    prop: 'pageimages|extracts|info',
    piprop: 'thumbnail|original',
    pithumbsize: '900',
    exintro: '1',
    explaintext: '1',
    exsentences: '2',
    inprop: 'url',
    format: 'json'
  });

  const data = await fetchJsonWithTimeout(`https://${host}/w/api.php?${params.toString()}`);
  const pages = Object.values(data?.query?.pages || {});
  const out = [];
  for (const p of pages) {
    const thumb = p?.thumbnail?.source || p?.original?.source;
    if (!thumb || !/^https:\/\//i.test(thumb)) continue;
    if ((p.thumbnail?.width && p.thumbnail.width < 220) || !isAcceptableDiagramTitle(thumb, 'image/png')) continue;
    out.push({
      titre: String(p.title || searchTerm).slice(0, 100),
      legende: String(p.extract || `Illustration encyclopédique : ${p.title}`).slice(0, 220),
      image_url: thumb,
      source_url: p.fullurl || `https://${host}/?curid=${p.pageid}`,
      source_nom: `Wikipedia (${lang.toUpperCase()})`,
      licence: 'CC BY-SA / Wikimedia',
      type_media: 'encyclopedie_illustree',
      score: lang === 'fr' ? 22 : 16
    });
  }
  return out.slice(0, limit);
}

/**
 * Recherche multi-sources de schémas scientifiques (SVT, Physique, Chimie, Maths) cadrant exactement avec la notion.
 * Retourne exclusivement des URLs d'images vérifiées par Wikimedia / Wikipedia et des références académiques Google / Google Scholar.
 */
export async function searchScientificVisuals({ user, query, matiere = '', langue = 'fr', limit = 3 }) {
  ensureBrainCollections();
  const cleanQuery = String(query || '').replace(/[?？!]+/g, ' ').trim();
  if (!cleanQuery) return { visuels: [], sources_academiques: [], requete_cible: '' };

  const cacheKey = buildSemanticCacheKey('sci_visual_v2', [
    normForMatch(cleanQuery),
    normForMatch(matiere),
    langue
  ]);
  const cached = getSemanticCacheEntry(cacheKey);
  if (cached) return cached;

  // 1) Normalisation du terme de recherche scientifique (+ traduction anglaise courte via Gemini/Web si disponible)
  let refinedTerms = [cleanQuery];
  let webSources = [];

  if (user) {
    try {
      const geminiHelp = await appelerServiceIA({
        utilisateur: user,
        fonction: 'recherche_schema_scientifique_web',
        useWebSearch: true,
        temperature: 0.15,
        roleSysteme: `Tu es assistant de documentation scientifique et pédagogique (SVT, biologie, physique, chimie, médecine, sciences de l'ingénieur).
Identifie le nom exact du schéma/diagramme scientifique étudié et les sources académiques de référence (Google Scholar, Wikimedia Commons, OpenStax, éditeurs scientifiques).`,
        contexte: matiere ? `Matière : ${matiere}` : '',
        tache: `Pour la demande élève « ${cleanQuery} », donne :
1) requete_commons_fr : 2 à 5 mots-clés français précis pour trouver un schéma anatomique/scientifique propre.
2) requete_commons_en : l'équivalent anglais scientifique court (ex: "human heart anatomy diagram", "synapse structure").
3) commentaire_schema : 1 phrase décrivant ce que l'élève doit observer sur le schéma.`,
        jsonSchema: {
          type: 'OBJECT',
          properties: {
            requete_commons_fr: { type: 'STRING' },
            requete_commons_en: { type: 'STRING' },
            commentaire_schema: { type: 'STRING' }
          },
          required: ['requete_commons_fr', 'requete_commons_en']
        },
        fallbackFn: () => ({
          requete_commons_fr: cleanQuery,
          requete_commons_en: cleanQuery,
          commentaire_schema: ''
        })
      });

      const d = geminiHelp.data || {};
      refinedTerms = [...new Set([
        String(d.requete_commons_fr || '').trim(),
        cleanQuery,
        String(d.requete_commons_en || '').trim()
      ].filter(t => t.length >= 2))];
      webSources = Array.isArray(geminiHelp.sourcesWeb) ? geminiHelp.sourcesWeb.slice(0, 4) : [];
    } catch {
      refinedTerms = [cleanQuery];
    }
  }

  // 2) Interrogation parallèle Wikimedia Commons + Wikipedia FR/EN sur les meilleurs termes (filtrage domaine strict)
  const domainTokens = extractDomainTokens([cleanQuery, ...refinedTerms]);
  const primaryTerm = refinedTerms[0] || cleanQuery;
  const englishTerm = refinedTerms.find(t => t !== primaryTerm) || cleanQuery;

  const [commonsFr, commonsEn, wikiFr, wikiEn] = await Promise.all([
    queryWikimediaCommonsDiagrams(primaryTerm, 5, domainTokens),
    englishTerm !== primaryTerm ? queryWikimediaCommonsDiagrams(englishTerm, 4, domainTokens) : Promise.resolve([]),
    queryWikipediaLeadFigures(primaryTerm, 'fr', 3),
    queryWikipediaLeadFigures(englishTerm, 'en', 2)
  ]);

  const seenUrls = new Set();
  const merged = [];
  for (const item of [...commonsFr, ...commonsEn, ...wikiFr, ...wikiEn]) {
    if (!item?.image_url || seenUrls.has(item.image_url)) continue;
    const hits = countTokenMatches(`${item.titre || ''} ${item.legende || ''}`, domainTokens);
    if (domainTokens.length > 0 && hits === 0) continue;
    seenUrls.add(item.image_url);
    merged.push({ ...item, score: (item.score || 0) + hits * 18 });
  }
  merged.sort((a, b) => (b.score || 0) - (a.score || 0));
  const topVisuals = merged.slice(0, Math.max(1, Number(limit) || 3));

  const payload = {
    requete_cible: primaryTerm,
    visuels: topVisuals,
    sources_academiques: webSources
  };
  if (topVisuals.length || webSources.length) {
    setSemanticCacheEntry(cacheKey, payload, 3600);
  }
  return payload;
}
