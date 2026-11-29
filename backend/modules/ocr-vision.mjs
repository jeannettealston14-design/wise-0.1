// Module OCR & Vision + Recherche plein texte dans les documents PDF / Images
import { appelerServiceIA, classifyPageRole, normForMatch, tokenizeFr } from '../ia.mjs';
import { searchChunksFTS5 } from '../db.mjs';

/** Analyse une image (photo de cahier, tableau, polycopié ou page PDF scannée) via Gemini Vision. */
export async function analyzeDocumentImageWithVision({
  user,
  imageBase64,
  pageNumber = 1,
  titleHint = 'Document',
  langue = 'fr'
}) {
  if (!imageBase64) {
    throw new Error('IMAGE_MANQUANTE');
  }

  const iaRes = await appelerServiceIA({
    utilisateur: user,
    fonction: 'ocr_vision_document',
    roleSysteme: `Tu es un moteur OCR académique et scientifique de haute précision.
RÈGLES STRICTES :
1. Transcris fidèlement tout le texte lisible de l'image, les titres et les définitions.
2. Convertis les formules mathématiques ou chimiques en LaTeX propre ($...$ ou $$...$$).
3. Décris brièvement tout schéma, graphique ou circuit avec ses grandeurs et axes entre crochets [Schéma : ...].
4. Réponds dans la langue demandée (${langue}), sans emoji et sans inventer ce qui est illisible.`,
    contexte: '',
    tache: `Transcris et structure le contenu de cette image (Document « ${titleHint} », Page ${pageNumber}).`,
    imageBase64,
    temperature: 0.15,
    fallbackFn: () =>
      `[Page ${pageNumber} — Image enregistrée (« ${titleHint} »)]\nNote : l'extraction automatique par vision IA est momentanément indisponible hors ligne. Tu peux poser une question directe au tuteur ou réessayer la lecture Vision dès que la connexion Gemini est active.`
  });

  return {
    text: String(iaRes.data || '').trim(),
    mode_ia: iaRes.mode,
    modele: iaRes.modele || 'local'
  };
}

/** Recherche rapide multi-critères à l'intérieur d'un document, en priorisant les vraies pages de leçon. */
export function searchInsideCoursePages(cours, query, limit = 8) {
  const qRaw = String(query || '').trim();
  if (!qRaw || !cours?.pages) return [];

  const qNorm = normForMatch(qRaw);
  const qTokens = tokenizeFr(qRaw);
  const wantsExo = /\b(exercice|exo|probleme|td|corrige)\b/i.test(qRaw);
  const wantsToc = /\b(sommaire|table des matieres|plan)\b/i.test(qRaw);

  const ftsHits = cours.id ? searchChunksFTS5(cours.id, qRaw, 20) : [];
  const ftsPageBonus = new Map();
  ftsHits.forEach((h, idx) => {
    const p = Number(h.page);
    if (!ftsPageBonus.has(p)) {
      ftsPageBonus.set(p, 1.0 - idx * 0.04);
    }
  });

  const results = [];
  for (const p of cours.pages) {
    const pageText = String(p.text || '');
    const pNorm = normForMatch(pageText);
    const exactMatch = qNorm.length >= 3 && pNorm.includes(qNorm);
    const tokenHits = qTokens.filter(t => pNorm.includes(t)).length;
    const ftsBonus = ftsPageBonus.get(Number(p.page)) || 0;

    if (!exactMatch && tokenHits === 0 && ftsBonus === 0) continue;

    const role = classifyPageRole(pageText, p.page);
    let score = (exactMatch ? 2.0 : 0) + (qTokens.length ? tokenHits / qTokens.length : 0) + ftsBonus;
    if (role === 'lesson') score += 0.65;
    else if (role === 'exercises') score += wantsExo ? 0.5 : -0.35;
    else if (role === 'toc') score += wantsToc ? 0.35 : -0.9;

    const lines = pageText.split(/\n+/).map(l => l.trim()).filter(l => l.length > 8);
    const bestLine =
      lines.find(l => exactMatch && normForMatch(l).includes(qNorm)) ||
      lines.find(l => qTokens.some(t => normForMatch(l).includes(t))) ||
      lines[0] ||
      '';

    results.push({
      page: Number(p.page),
      role,
      score: Number(score.toFixed(3)),
      extrait: bestLine.slice(0, 140)
    });
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}
