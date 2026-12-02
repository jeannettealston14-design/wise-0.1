// Analyseur Hiérarchique Profond Multilingue de Documents PDF (Chapitres -> Leçons -> Sous-notions -> Lois/Formules -> Figures)
// Détecte automatiquement la langue et la discipline d'un document sans obliger l'utilisateur à remplir de formulaire.

export function detectDocumentLanguage(sampleText = '') {
  const txt = String(sampleText || '').slice(0, 8000);
  if (!txt.trim()) return 'fr';
  const arMatches = (txt.match(/[\u0600-\u06FF]/g) || []).length;
  if (arMatches > 25) return 'ar';

  const low = txt.toLowerCase();
  const countMatches = re => (low.match(re) || []).length;
  const scores = {
    fr: countMatches(/\b(?:le|la|les|des|une|dans|pour|avec|est|sont|chapitre|force|énergie)\b/g) + (low.match(/[éèêàçùôî]/g) || []).length * 0.4,
    en: countMatches(/\b(?:the|and|for|with|that|this|from|are|is|chapter|lesson|physics|motion|energy)\b/g),
    es: countMatches(/\b(?:el|la|los|las|para|con|una|como|capítulo|tema|fuerza|energía)\b/g) + (low.match(/[ñ¿¡]/g) || []).length * 2,
    de: countMatches(/\b(?:der|die|das|und|mit|für|von|ist|sind|kapitel|kraft|energie)\b/g) + (low.match(/[äöüß]/g) || []).length * 1.5,
    pt: countMatches(/\b(?:o|os|as|para|com|uma|como|capítulo|força|energia|não|são)\b/g) + (low.match(/[ãõç]/g) || []).length * 1.5
  };

  let bestLang = 'fr';
  let bestScore = scores.fr;
  for (const [lang, sc] of Object.entries(scores)) {
    if (sc > bestScore) {
      bestScore = sc;
      bestLang = lang;
    }
  }
  return bestLang;
}

export function detectSubjectAutomatically(titre = '', sampleText = '') {
  const blob = `${titre}\n${sampleText.slice(0, 12000)}`.toLowerCase();
  const rules = [
    { nom: 'Physique', re: /gravitation|gravity|électrostatique|electrostatic|magnétique|magnetic|cinématique|kinematics|newton|oscillant|radioactiv|force|champ|mécanique|mechanics|velocity|acceleration/i },
    { nom: 'Chimie', re: /molécul|molecule|oxydoréduction|redox|acide|acid|base|stœchiométrie|stoichiometry|alcène|ester|cinétique chimique|chemical kinetics|atome|atom|ion/i },
    { nom: 'Mathématiques', re: /théorème|theorem|dérivée|derivative|intégrale|integral|probabilité|probability|suite numérique|sequence|matrice|matrix|vecteur|vector|géométrie|geometry|polynôme|calculus|algebra/i },
    { nom: 'SVT & Biologie', re: /cellule|cell|génétique|genetics|enzyme|immunologie|immunology|écosystème|ecosystem|neurone|neuron|mitose|mitosis|méiose|meiosis|métabolisme|metabolism|biology/i },
    { nom: 'Informatique', re: /algorithme|algorithm|programmation|programming|base de données|database|réseau|network|python|javascript|compilation|compiler|software engineering/i },
    { nom: 'Histoire & Géographie', re: /guerre mondiale|world war|colonisation|colonization|démographie|demography|climat|climate|continent|civilisation|civilization|géopolitique|geopolitics|history|geography/i },
    { nom: 'Philosophie & Lettres', re: /conscience|consciousness|inconscient|métaphysique|metaphysics|épistémologie|epistemology|roman|novel|poésie|poetry|dissertation|dialectique|philosophy|literature/i },
    { nom: 'Économie & Droit', re: /marché|market|inflation|contrat|contract|juridique|legal|entreprise|comptabilité|accounting|macroéconomie|macroeconomics|fiscalité|economics|law/i }
  ];
  for (const r of rules) {
    if (r.re.test(blob)) return r.nom;
  }
  return 'Culture & Études Générales';
}

// Extrait la hiérarchie réelle (Chapitres, Leçons numérotées 1.1, Notions 1.1.1, Formules et Figures)
export function extractDeepCourseHierarchy(pages = [], fallbackTitle = 'Document') {
  if (!Array.isArray(pages) || pages.length === 0) return [];

  // 1. Cherche d'abord une Table des matières structurée (ex: "1 Forces et champs ... 1", "1.1 Les forces ... 2")
  const tocEntries = [];
  const tocScanLimit = Math.min(pages.length, 16);
  let lastTocPageIndex = 0;

  for (let i = 0; i < tocScanLimit; i++) {
    const p = pages[i];
    const txt = String(p.text || '');
    if (!/table des mati[èe]res|sommaire|table of contents|contents|inhaltsverzeichnis|[íi]ndice|\.\s*\.\s*\.\s*\d+/i.test(txt)) continue;
    lastTocPageIndex = Math.max(lastTocPageIndex, p.page);

    const lines = txt.split(/\n+/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      // Exemple : "1 Forces et champs . . . . . 1" ou "1.2.3 Loi de Coulomb . . . 6"
      const m = line.match(/^(\d{1,2}(?:\.\d{1,2}){0,2})\s+([A-Za-zÀ-ÿ0-9][^\n.]{3,110}?)\s*(?:\.\s*){2,}\s*(\d{1,3})\s*$/);
      if (m) {
        const num = m[1];
        const title = m[2].replace(/\s+/g, ' ').trim();
        const bookPage = Number(m[3]);
        const depth = num.split('.').length; // 1 = Chapitre, 2 = Leçon, 3 = Notion
        tocEntries.push({ num, title, bookPage, depth });
      }
    }
  }

  // Calcule le décalage entre la numérotation interne du livre (p.1 du chapitre 1) et la page réelle du PDF (ex: p.11)
  let pageOffset = 0;
  if (tocEntries.length >= 4) {
    const firstChap = tocEntries.find(e => e.depth === 1 && e.bookPage <= 5);
    if (firstChap) {
      for (let i = lastTocPageIndex; i < Math.min(pages.length, lastTocPageIndex + 10); i++) {
        const txt = String(pages[i].text || '');
        if (txt.toLowerCase().includes(firstChap.title.toLowerCase().slice(0, 14))) {
          pageOffset = pages[i].page - firstChap.bookPage;
          break;
        }
      }
      if (!pageOffset) pageOffset = lastTocPageIndex;
    }

    const chapters = tocEntries.filter(e => e.depth === 1);
    if (chapters.length >= 2) {
      const richNotions = [];
      for (let cIdx = 0; cIdx < chapters.length; cIdx++) {
        const ch = chapters[cIdx];
        const nextCh = chapters[cIdx + 1];
        const pdfStart = Math.max(1, Math.min(pages.length, ch.bookPage + pageOffset));
        const pdfEnd = nextCh
          ? Math.max(pdfStart, Math.min(pages.length, nextCh.bookPage + pageOffset - 1))
          : pages.length;

        // Ignore les chapitres situés au-delà des pages extraites
        if (ch.bookPage + pageOffset > pages.length) continue;

        const subLessons = tocEntries
          .filter(e => e.depth === 2 && e.num.startsWith(`${ch.num}.`))
          .map(les => {
            const subNotions = tocEntries
              .filter(n => n.depth === 3 && n.num.startsWith(`${les.num}.`))
              .map(sn => ({
                code: sn.num,
                titre: sn.title,
                page: Math.max(1, Math.min(pages.length, sn.bookPage + pageOffset))
              }));
            return {
              code: les.num,
              titre: les.title,
              page: Math.max(1, Math.min(pages.length, les.bookPage + pageOffset)),
              notions: subNotions
            };
          });

        const meta = extractPageRangeInsights(pages, pdfStart, pdfEnd);

        richNotions.push({
          code: `Chapitre ${ch.num}`,
          titre: `Chapitre ${ch.num} — ${ch.title}`,
          resume: meta.summary || subLessons.map(l => `${l.code} ${l.titre}`).slice(0, 4).join(' • '),
          page_debut: pdfStart,
          page_fin: pdfEnd,
          niveau: 1,
          lecons: subLessons,
          formules: meta.formulas,
          figures: meta.figures,
          definitions: meta.definitions
        });
      }

      if (richNotions.length >= 2) return richNotions;
    }
  }

  // 2. Analyse sémantique des titres de chapitres et sections dans le corps du PDF (hors en-têtes courants)
  const detected = [];
  const runningHeaderNoise = /^(?:[IVX]+\s+table des mati|\d+\s+\d+$|\d+\s+chapitre\s+\d+)/i;

  for (const p of pages) {
    const lines = String(p.text || '').split(/\n+/).map(l => l.trim()).filter(Boolean);
    for (const line of lines.slice(0, 12)) {
      if (runningHeaderNoise.test(line)) continue;
      const mChap = line.match(/^(?:chapitre|chapter|unit|lesson|leçon|module|partie|part|séquence|kapitel|cap[íi]tulo|tema)\s+(\d+|[IVX]+)\s*[:.—-]?\s*(.{4,90})$/i);
      const mSec = line.match(/^(\d{1,2}\.\d{1,2})\s+([A-ZÀ-Ÿ][^\n]{5,85})$/);
      if (mChap) {
        const cleanT = `Chapitre ${mChap[1]} — ${mChap[2].trim()}`;
        if (!detected.some(d => d.titre.toLowerCase() === cleanT.toLowerCase())) {
          detected.push({ titre: cleanT, page_debut: p.page, isChap: true, lecons: [] });
        }
      } else if (mSec && detected.length > 0) {
        const last = detected[detected.length - 1];
        if (!last.lecons.some(l => l.code === mSec[1])) {
          last.lecons.push({ code: mSec[1], titre: mSec[2].trim(), page: p.page, notions: [] });
        }
      }
    }
  }

  if (detected.length >= 2) {
    return detected.slice(0, 24).map((d, idx, arr) => {
      const endP = arr[idx + 1] ? Math.max(d.page_debut, arr[idx + 1].page_debut - 1) : pages.length;
      const meta = extractPageRangeInsights(pages, d.page_debut, endP);
      return {
        code: `Section ${idx + 1}`,
        titre: d.titre,
        resume: meta.summary,
        page_debut: d.page_debut,
        page_fin: endP,
        niveau: 1,
        lecons: d.lecons,
        formules: meta.formulas,
        figures: meta.figures,
        definitions: meta.definitions
      };
    });
  }

  // 3. Découpage thématique intelligent pour documents courts ou notes libres
  const step = Math.max(1, Math.ceil(pages.length / Math.min(8, pages.length)));
  const fallbackList = [];
  for (let i = 0; i < pages.length; i += step) {
    const startP = pages[i].page;
    const endP = pages[Math.min(pages.length - 1, i + step - 1)].page;
    const meta = extractPageRangeInsights(pages, startP, endP);
    const firstHeading = String(pages[i].text || '')
      .split(/\n+/)
      .map(l => l.trim())
      .find(l => l.length >= 6 && l.length <= 78 && !runningHeaderNoise.test(l)) || `${fallbackTitle} (p. ${startP})`;

    fallbackList.push({
      code: `Unité ${fallbackList.length + 1}`,
      titre: firstHeading,
      resume: meta.summary,
      page_debut: startP,
      page_fin: endP,
      niveau: 1,
      lecons: meta.definitions.slice(0, 3).map((df, k) => ({
        code: `${fallbackList.length + 1}.${k + 1}`,
        titre: df.text.slice(0, 65),
        page: df.page,
        notions: []
      })),
      formules: meta.formulas,
      figures: meta.figures,
      definitions: meta.definitions
    });
  }
  return fallbackList;
}

export function extractPageRangeInsights(pages, startPage, endPage) {
  const slice = pages.filter(p => p.page >= startPage && p.page <= Math.min(endPage, startPage + 22));
  const formulas = [];
  const figures = [];
  const definitions = [];
  const cleanSentences = [];

  for (const p of slice) {
    const lines = String(p.text || '').split(/\n+/).map(l => l.trim().replace(/^Ñ\s*/, '')).filter(Boolean);
    for (const l of lines) {
      if (/^(?:\d+\s+\d+|\d+\s+chapitre)/i.test(l)) continue;

      if (/^figure\s+\d+(?:\.\d+)?/i.test(l) && figures.length < 8) {
        figures.push({ label: l.slice(0, 80), page: p.page });
      }
      if (l.length >= 7 && l.length <= 95 && (/[=∑Δ²∧~]|→|\b(?:cos|sin|tan|ln|log)\s*\(/.test(l)) && formulas.length < 10) {
        if (!formulas.some(f => f.text === l)) {
          formulas.push({ text: l, page: p.page });
        }
      }
      if (/(?:on appelle|définition|loi de|théorème|principe|caractéristiques|propriété)/i.test(l) && l.length > 22 && definitions.length < 8) {
        definitions.push({ text: l.slice(0, 160), page: p.page });
      }
      if (l.length > 35 && cleanSentences.length < 5) {
        cleanSentences.push(l);
      }
    }
  }

  return {
    summary: cleanSentences.slice(0, 2).join(' ').slice(0, 260),
    formulas,
    figures,
    definitions
  };
}
