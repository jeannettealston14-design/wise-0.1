// Module Fiches de Révision Haute Densité, Résumés & Fiches de Lecture Structurées A->Z, Notes Personnelles & Export Markdown
import { store } from '../db.mjs';
import { appelerServiceIA, classifyPageRole, normForMatch } from '../ia.mjs';
import {
  ensureBrainCollections,
  buildSemanticCacheKey,
  getSemanticCacheEntry,
  setSemanticCacheEntry
} from '../brain-engine.mjs';

function isStrictTocText(text) {
  const raw = String(text || '');
  const norm = normForMatch(raw);
  if (/(?:\.\s*){4,}\d{1,3}\b/.test(raw)) return true;
  if (/^(?:[ivx]+\s+)?(?:table des matieres|sommaire|table of contents)\b/.test(norm.slice(0, 260))) return true;
  return false;
}

function parseDiagramBlock(rawType, rawTitle, rawLegend, rawConfigJson) {
  const allowed = new Set(['vectors_forces', 'circuit', 'graph_curve', 'geometry', 'process_flow', 'concept_map']);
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
    titre: String(rawTitle || 'Infographie de synthèse').trim().slice(0, 110),
    legende: String(rawLegend || '').trim().slice(0, 220),
    config
  };
}

/** Sélectionne uniquement de vraies pages de leçon en excluant 100 % du sommaire (toc). */
export function selectCleanChapterPages(cours, notion = null, maxPages = 8) {
  const allPages = Array.isArray(cours?.pages) ? cours.pages : [];
  const excludedTocPages = [];
  const cleanAll = [];

  for (const p of allPages) {
    const pNum = Number(p.page);
    const role = isStrictTocText(p.text) ? 'toc' : classifyPageRole(p.text, pNum);
    if (role === 'toc') excludedTocPages.push(pNum);
    else cleanAll.push({ ...p, role });
  }

  const lessonOnly = cleanAll.filter(p => p.role === 'lesson');
  const pool = lessonOnly.length ? lessonOnly : cleanAll;

  let selected = [];
  if (notion) {
    const startP = Number(notion.page_debut || 1);
    const endP = Math.max(startP, Number(notion.page_fin || startP + 5));
    selected = pool.filter(p => Number(p.page) >= startP && Number(p.page) <= endP).slice(0, maxPages);
    // Si la plage du chapitre ne contenait que du sommaire (cas fréquent page 1..10), bascule sur les vraies pages leçon
    if (selected.length === 0) {
      selected = pool.slice(0, maxPages);
    }
  } else {
    if (pool.length <= maxPages) {
      selected = pool;
    } else {
      const stride = Math.max(1, Math.floor(pool.length / maxPages));
      for (let i = 0; i < pool.length && selected.length < maxPages; i += stride) {
        selected.push(pool[i]);
      }
    }
  }

  return { selectedPages: selected, excludedTocPages };
}

function buildLocalMasterStudySummary({ cours, notion, mode, longueur, selectedPages }) {
  const isFullCourse = !notion;
  const titleTarget = isFullCourse ? cours.titre : notion.titre;
  const firstPage = selectedPages[0]?.page || notion?.page_debut || 1;
  const lastPage = selectedPages[selectedPages.length - 1]?.page || notion?.page_fin || firstPage;

  const cleanLines = selectedPages.flatMap(p =>
    String(p.text || '')
      .split(/\n+/)
      .map(l => ({ page: p.page, text: l.trim().replace(/^Ñ\s*/, '') }))
      .filter(x => x.text.length > 28 && !isStrictTocText(x.text) && !/^(page|chapitre)\s+\d+/i.test(x.text))
  );

  const subLessons = Array.isArray(notion?.lecons) ? notion.lecons.slice(0, 5) : [];
  const extractedFormulas = (Array.isArray(notion?.formules) ? notion.formules : [])
    .map(f => (typeof f === 'string' ? f : f.text))
    .filter(f => f && !isStrictTocText(f))
    .slice(0, 4);
  const extractedDefs = (Array.isArray(notion?.definitions) ? notion.definitions : [])
    .map(d => (typeof d === 'string' ? d : d.text))
    .filter(d => d && !isStrictTocText(d))
    .slice(0, 5);

  const formulaLines = [
    ...extractedFormulas.map(f => ({ text: f, page: firstPage })),
    ...cleanLines.filter(x => /[=∑Δ²∧]|\\frac|cos|sin|loi|théorème/i.test(x.text)).slice(0, 4)
  ].slice(0, 4);

  const sectionCount = longueur === 'court' ? 2 : 4;
  const step = Math.max(1, Math.floor(cleanLines.length / Math.max(1, sectionCount)));
  const planStructure = [];
  for (let i = 0; i < sectionCount; i += 1) {
    const chunk = cleanLines.slice(i * step, i * step + 3);
    const subTitle = subLessons[i]?.titre || chunk[0]?.text?.slice(0, 62) || `Axe ${i + 1} — ${titleTarget}`;
    if (!chunk.length && i > 0) break;
    planStructure.push({
      numero: i + 1,
      titre_section: String(subTitle),
      synthese_claire: chunk.map(c => c.text).join(' ').slice(0, 320) || `Mécanismes et relations essentiels étudiés à la page ${firstPage}.`,
      points_cles: chunk.slice(0, 3).map(c => c.text.slice(0, 150)),
      page_source: chunk[0]?.page || subLessons[i]?.page || firstPage
    });
  }

  const definitionsEssentielles = extractedDefs.length
    ? extractedDefs.map((df, i) => ({
        terme: df.split(/[:—-]/)[0]?.trim()?.slice(0, 52) || `Notion clé ${i + 1}`,
        definition_claire: df,
        exemple_concret: `Voir illustration et application directe à la page ${firstPage} du cours.`,
        page_source: firstPage
      }))
    : cleanLines.slice(0, 3).map((x, i) => ({
        terme: `Repère fondamental ${i + 1}`,
        definition_claire: x.text,
        exemple_concret: `Passage extrait de la page ${x.page} du document.`,
        page_source: x.page
      }));

  const formulaireDecode = (formulaLines.length ? formulaLines : cleanLines.slice(0, 2)).map((f, i) => ({
    titre_loi: `Relation clé ${i + 1}`,
    equation_latex: String(f.text || f).slice(0, 110),
    variables_unites: `Grandeurs définies à la page ${f.page || firstPage} (vérifier les unités SI avant application numérique).`,
    quand_utiliser: `Mobiliser cette relation dès qu'un énoncé met en jeu les grandeurs de « ${titleTarget} ».`,
    piege_classique: 'Oublier les conditions de validité ou négliger une conversion d’unité.'
  }));

  const conceptNodes = (subLessons.length >= 3
    ? subLessons.slice(0, 5).map(l => ({ label: String(l.titre || l).slice(0, 20), detail: `Page ${l.page || firstPage}` }))
    : planStructure.map(s => ({ label: s.titre_section.slice(0, 20), detail: `Page ${s.page_source}` }))
  );

  const schemaDiagram = {
    type: 'concept_map',
    titre: `Carte de synthèse — ${titleTarget}`,
    legende: `Vue d’ensemble des blocs structurants (Pages ${firstPage}–${lastPage}, sommaire exclu).`,
    config: {
      center: titleTarget.slice(0, 26),
      nodes: conceptNodes.length ? conceptNodes : [
        { label: 'Définitions', detail: `Page ${firstPage}` },
        { label: 'Lois & Formules', detail: 'Unités SI' },
        { label: 'Méthode', detail: 'Sans saut d’étape' },
        { label: 'Pièges', detail: 'Conditions limites' }
      ]
    }
  };

  const firstKeyIdea = planStructure[0]?.synthese_claire || `Synthèse structurée de « ${titleTarget} » (pages ${firstPage}–${lastPage}).`;

  return {
    mode,
    longueur,
    titre: mode === 'resume_cours'
      ? `Résumé & Fiche de lecture — ${titleTarget}`
      : `Fiche de révision — ${titleTarget}`,
    resume_executif: notion?.resume || firstKeyIdea,
    objectifs_maitrise: [
      `Comprendre avec précision les mécanismes et définitions de « ${titleTarget} » (pages ${firstPage}–${lastPage}).`,
      'Savoir isoler la bonne relation littérale et convertir toutes les grandeurs en unités SI.',
      'Éviter les erreurs de signe, d’échelle et de domaine de validité en composition.'
    ],
    plan_structure: planStructure,
    definitions_essentielles: definitionsEssentielles,
    formulaire_decode: formulaireDecode,
    schema_diagram: schemaDiagram,
    exemple_resolu_pas_a_pas: {
      enonce: `Application directe tirée de « ${titleTarget} » (Page ${firstPage}).`,
      donnees_si: cleanLines[0]?.text?.slice(0, 140) || 'Identifier les grandeurs données dans l’énoncé en unités SI.',
      etapes_latex: [
        '\\text{1. Poser le cadre, les hypothèses et les unités SI}',
        '\\text{2. Écrire la loi directrice puis isoler l’inconnue littéralement}',
        '\\text{3. Calculer numériquement et conclure avec l’unité}'
      ],
      conclusion: 'Mode hors-ligne actif : clique sur « Générer (IA) » pour une fiche et un exemple résolu complets au chiffre près.'
    },
    pieges_examen: [
      'Confondre les grandeurs scalaires et vectorielles ou inverser un signe algébrique.',
      'Appliquer une formule particulière hors de ses conditions de validité (ex. négliger un frottement ou un référentiel non galiléen).'
    ],
    auto_test_flash: [
      {
        question: `Quelle est l’idée maîtresse ou la loi centrale établie dans « ${titleTarget} » à la page ${firstPage} ?`,
        reponse_cachee: definitionsEssentielles[0]?.definition_claire || firstKeyIdea,
        page_source: firstPage
      },
      {
        question: `Quel piège classique faut-il vérifier avant d’utiliser une formule de « ${titleTarget} » ?`,
        reponse_cachee: 'Vérifier les hypothèses de validité, le signe et la conversion complète en unités SI.',
        page_source: firstPage
      }
    ],
    // Champs rétro-compatibles /api/resumes
    idees_cles: planStructure.map(s => `${s.titre_section} (p. ${s.page_source}) : ${s.synthese_claire.slice(0, 170)}`),
    definitions: definitionsEssentielles.map(d => `${d.terme} : ${d.definition_claire}`),
    formules_ou_dates: formulaireDecode.map(f => `${f.titre_loi} : ${f.equation_latex}`),
    exemple_resolu: cleanLines[0]?.text || `Exemple méthodologique page ${firstPage}.`,
    pieges_frequents: ['Oubli d’unités SI ou confusion sur les conditions de validité.'],
    mode_ia: 'hors_ligne_local'
  };
}

/** Génère une Fiche de Révision haute densité OU un Résumé/Fiche de Lecture complet A->Z (avec cache SHA-256 + zéro sommaire). */
export async function generateMasterStudySummary({
  user,
  cours,
  notion = null,
  mode = 'fiche_revision',
  longueur = 'detaille',
  forcer = false,
  langue = 'fr'
}) {
  ensureBrainCollections();
  const { selectedPages, excludedTocPages } = selectCleanChapterPages(cours, notion, 8);
  const scopeKey = notion?.id ? `n${notion.id}` : 'all';
  const cacheKey = buildSemanticCacheKey('study_master_v6', [
    cours.empreinte || cours.id,
    scopeKey,
    mode,
    longueur,
    langue
  ]);

  if (!forcer) {
    const cached = getSemanticCacheEntry(cacheKey);
    if (cached) {
      return { fiche: cached, cache: true, pages_sources: selectedPages.map(p => p.page), excluded_toc_pages: excludedTocPages };
    }
  }

  const contextText = selectedPages
    .map(p => `[Page PDF ${p.page}]\n${String(p.text || '').trim()}`)
    .join('\n\n---\n\n')
    .slice(0, 32000);

  const summarySchema = {
    type: 'OBJECT',
    properties: {
      titre: { type: 'STRING' },
      resume_executif: { type: 'STRING' },
      objectifs_maitrise: { type: 'ARRAY', items: { type: 'STRING' } },
      plan_structure: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            numero: { type: 'INTEGER' },
            titre_section: { type: 'STRING' },
            synthese_claire: { type: 'STRING' },
            points_cles: { type: 'ARRAY', items: { type: 'STRING' } },
            page_source: { type: 'INTEGER' }
          },
          required: ['numero', 'titre_section', 'synthese_claire', 'points_cles', 'page_source']
        }
      },
      definitions_essentielles: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            terme: { type: 'STRING' },
            definition_claire: { type: 'STRING' },
            exemple_concret: { type: 'STRING' },
            page_source: { type: 'INTEGER' }
          },
          required: ['terme', 'definition_claire', 'page_source']
        }
      },
      formulaire_decode: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            titre_loi: { type: 'STRING' },
            equation_latex: { type: 'STRING' },
            variables_unites: { type: 'STRING' },
            quand_utiliser: { type: 'STRING' },
            piege_classique: { type: 'STRING' }
          },
          required: ['titre_loi', 'equation_latex', 'variables_unites', 'quand_utiliser']
        }
      },
      schema_type: { type: 'STRING' },
      schema_titre: { type: 'STRING' },
      schema_legende: { type: 'STRING' },
      schema_config_json: { type: 'STRING' },
      exemple_enonce: { type: 'STRING' },
      exemple_donnees_si: { type: 'STRING' },
      exemple_etapes_latex: { type: 'ARRAY', items: { type: 'STRING' } },
      exemple_conclusion: { type: 'STRING' },
      pieges_examen: { type: 'ARRAY', items: { type: 'STRING' } },
      auto_test_flash: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            question: { type: 'STRING' },
            reponse_cachee: { type: 'STRING' },
            page_source: { type: 'INTEGER' }
          },
          required: ['question', 'reponse_cachee', 'page_source']
        }
      }
    },
    required: [
      'titre',
      'resume_executif',
      'objectifs_maitrise',
      'plan_structure',
      'definitions_essentielles',
      'formulaire_decode',
      'pieges_examen',
      'auto_test_flash'
    ]
  };

  const targetName = notion ? `Chapitre « ${notion.titre} »` : `Cours complet « ${cours.titre} »`;
  const modePrompt = mode === 'resume_cours'
    ? (longueur === 'court'
        ? `Tu produis un RÉSUMÉ EXÉCUTIF ultra-clair et percutant de ${targetName}, lisible en 2 minutes, couvrant toutes les notions critiques sans blabla ni jargon académique creux.`
        : `Tu produis un RÉSUMÉ DE COURS & FICHE DE LECTURE COMPLÈTE (A→Z) de ${targetName} : architecture logique complète section par section, sens réel des phénomènes/concepts, chaque définition clé expliquée clairement, toutes les formules avec mode d'emploi et exemple résolu sans saut d'étape.`)
    : `Tu produis une FICHE DE RÉVISION D'ÉLITE « prête pour l'examen » sur ${targetName} : haute densité visuelle, zéro phrase vague, zéro jargon psychologique (ne jamais écrire "Feuerstein", "Heuer ACH" ou "Kalyuga"), uniquement de la substance disciplinaire pure, du LaTeX propre, des pièges d'examen et un mini auto-test actif.`;

  const iaRes = await appelerServiceIA({
    utilisateur: user,
    fonction: mode === 'resume_cours' ? 'generation_resume_cours_v6' : 'generation_fiche_revision_v6',
    temperature: 0.22,
    roleSysteme: `${modePrompt}
RÈGLES STRICTES DE QUALITÉ :
1. Base-toi d'abord fidèlement sur les pages du PDF fournies en indiquant le vrai \`page_source\`, et complète si nécessaire pour rendre les explications cristallines (n'invente jamais une page).
2. FORMATAGE LATEX PROPRE :
   - Dans \`equation_latex\` et \`exemple_etapes_latex\`, écris du LaTeX pur SANS entourer par \`$\` (ex: \`\\vec{F} = q\\,\\vec{v} \\times \\vec{B}\`).
   - Dans les autres champs textuels, entoure les petites formules de \`$...$\`.
3. INFOGRAPHIE SVG : choisis le \`schema_type\` le plus parlant parmi [concept_map, process_flow, vectors_forces, circuit, graph_curve, geometry] et remplis \`schema_config_json\` en JSON compact valide (ex: \`{"center":"Force de Lorentz","nodes":[{"label":"Expression","detail":"F = q v x B"},{"label":"Direction","detail":"Ortho à v et B"},{"label":"Travail","detail":"W = 0 (v cte)"},{"label":"Trajectoire","detail":"R = mv/(|q|B)"}]}\`).
4. Zéro emoji. Langue impérative : ${langue}.`,
    contexte: contextText || String(cours.texte_nettoye || '').slice(0, 26000),
    tache: `Construis la ${mode === 'resume_cours' ? `fiche de lecture / résumé (${longueur})` : 'fiche de révision 1-page complète'} pour : ${targetName}.`,
    jsonSchema: summarySchema,
    fallbackFn: () => buildLocalMasterStudySummary({ cours, notion, mode, longueur, selectedPages })
  });

  const raw = iaRes.data || {};
  const fallbackData = buildLocalMasterStudySummary({ cours, notion, mode, longueur, selectedPages });

  const plan = Array.isArray(raw.plan_structure) && raw.plan_structure.length ? raw.plan_structure : fallbackData.plan_structure;
  const defs = Array.isArray(raw.definitions_essentielles) && raw.definitions_essentielles.length ? raw.definitions_essentielles : fallbackData.definitions_essentielles;
  const forms = Array.isArray(raw.formulaire_decode) && raw.formulaire_decode.length ? raw.formulaire_decode : fallbackData.formulaire_decode;
  const parsedDiagram = raw.schema_diagram
    || parseDiagramBlock(raw.schema_type, raw.schema_titre, raw.schema_legende, raw.schema_config_json)
    || fallbackData.schema_diagram;

  const exObj = raw.exemple_resolu_pas_a_pas || (raw.exemple_enonce
    ? {
        enonce: String(raw.exemple_enonce || ''),
        donnees_si: String(raw.exemple_donnees_si || ''),
        etapes_latex: Array.isArray(raw.exemple_etapes_latex) ? raw.exemple_etapes_latex : [],
        conclusion: String(raw.exemple_conclusion || '')
      }
    : fallbackData.exemple_resolu_pas_a_pas);

  const normalized = {
    mode,
    longueur,
    titre: String(raw.titre || fallbackData.titre),
    resume_executif: String(raw.resume_executif || fallbackData.resume_executif),
    objectifs_maitrise: Array.isArray(raw.objectifs_maitrise) && raw.objectifs_maitrise.length ? raw.objectifs_maitrise : fallbackData.objectifs_maitrise,
    plan_structure: plan,
    definitions_essentielles: defs,
    formulaire_decode: forms,
    schema_diagram: parsedDiagram,
    exemple_resolu_pas_a_pas: exObj,
    pieges_examen: Array.isArray(raw.pieges_examen) && raw.pieges_examen.length ? raw.pieges_examen : fallbackData.pieges_examen,
    auto_test_flash: Array.isArray(raw.auto_test_flash) && raw.auto_test_flash.length ? raw.auto_test_flash : fallbackData.auto_test_flash,
    // Champs rétro-compatibles /api/resumes & Markdown export
    idees_cles: plan.map(s => `${s.titre_section} (p.${s.page_source || 1}) : ${s.synthese_claire}`),
    definitions: defs.map(d => `${d.terme} : ${d.definition_claire}`),
    formules_ou_dates: forms.map(f => `${f.titre_loi} : $${String(f.equation_latex || '').replace(/^\$+|\$+$/g, '')}$ (${f.variables_unites})`),
    exemple_resolu: `${exObj.enonce}\n${(exObj.etapes_latex || []).join(' -> ')}\n${exObj.conclusion}`.trim(),
    pieges_frequents: Array.isArray(raw.pieges_examen) ? raw.pieges_examen : fallbackData.pieges_examen,
    pages_sources: selectedPages.map(p => Number(p.page)),
    mode_ia: iaRes.mode || raw.mode_ia || 'gemini',
    genere_le: new Date().toISOString()
  };

  if (iaRes.mode === 'gemini') {
    setSemanticCacheEntry(cacheKey, normalized, 2200);
  }

  return {
    fiche: normalized,
    cache: false,
    pages_sources: normalized.pages_sources,
    excluded_toc_pages: excludedTocPages
  };
}

export function getCourseStudioBundle(userId, coursId) {
  ensureBrainCollections();
  const cId = Number(coursId);
  return {
    visual_sheets: store.data.visual_sheets.filter(s => s.cours_id === cId),
    deep_dossiers: store.data.deep_dossiers.filter(d => d.cours_id === cId),
    notes_perso: store.data.notes_perso.filter(n => n.cours_id === cId && n.utilisateur_id === userId),
    resumes: store.data.resumes.filter(r => r.cours_id === cId),
    schemas: store.data.schemas.filter(s => s.cours_id === cId)
  };
}

export function upsertVisualSheet({ userId, coursId, notionId = null, tier = 2, data }) {
  ensureBrainCollections();
  const cId = Number(coursId);
  const nId = notionId ? Number(notionId) : null;
  const key = `${cId}_${nId || 'all'}_t${Number(tier) || 2}`;

  store.data.visual_sheets = store.data.visual_sheets.filter(s => s.cache_key !== key);
  const entry = {
    id: store.nextId('fiche'),
    cache_key: key,
    utilisateur_id: userId,
    cours_id: cId,
    notion_id: nId,
    tier: Number(tier) || 2,
    data,
    modifie_le: new Date().toISOString()
  };
  store.data.visual_sheets.unshift(entry);
  store.save();
  return entry;
}

export function upsertDeepDossier({ userId, coursId, notionId = null, tier = 2, data }) {
  ensureBrainCollections();
  const cId = Number(coursId);
  const nId = notionId ? Number(notionId) : null;
  const key = `${cId}_${nId || 'all'}_p${Number(tier) || 2}`;

  store.data.deep_dossiers = store.data.deep_dossiers.filter(d => d.cache_key !== key);
  const entry = {
    id: store.nextId('fiche'),
    cache_key: key,
    utilisateur_id: userId,
    cours_id: cId,
    notion_id: nId,
    tier: Number(tier) || 2,
    data,
    modifie_le: new Date().toISOString()
  };
  store.data.deep_dossiers.unshift(entry);
  store.save();
  return entry;
}

export function savePersonalNote({ userId, id = null, coursId, notionId = null, titre, contenu }) {
  ensureBrainCollections();
  if (id) {
    const existing = store.data.notes_perso.find(n => n.id === Number(id) && n.utilisateur_id === userId);
    if (existing) {
      existing.titre = String(titre || 'Note').trim();
      existing.contenu = String(contenu || '');
      existing.notion_id = notionId ? Number(notionId) : existing.notion_id;
      existing.modifie_le = new Date().toISOString();
      store.save();
      return { note: existing, created: false };
    }
  }
  const note = {
    id: store.nextId('fiche'),
    utilisateur_id: userId,
    cours_id: Number(coursId),
    notion_id: notionId ? Number(notionId) : null,
    titre: String(titre || 'Nouvelle fiche de notes').trim(),
    contenu: String(contenu || ''),
    modifie_le: new Date().toISOString()
  };
  store.data.notes_perso.unshift(note);
  store.save();
  return { note, created: true };
}

export function deletePersonalNote(userId, noteId) {
  ensureBrainCollections();
  const before = store.data.notes_perso.length;
  store.data.notes_perso = store.data.notes_perso.filter(
    n => !(n.id === Number(noteId) && n.utilisateur_id === userId)
  );
  if (store.data.notes_perso.length !== before) {
    store.save();
    return true;
  }
  return false;
}

export function buildCourseMarkdownExport({ cours, notions, userId }) {
  ensureBrainCollections();
  const bundle = getCourseStudioBundle(userId, cours.id);
  const lines = [
    `# ${cours.titre}`,
    '',
    `- Matière : ${cours.matiere_detectee || 'Cours'}`,
    `- Pages : ${cours.nb_pages || 1} | Chapitres : ${notions.length}`,
    ''
  ];

  lines.push('## Chapitres & Définitions Clés', '');
  for (const n of notions) {
    lines.push(`### ${n.titre} (Pages ${n.page_debut}–${n.page_fin})`);
    if (n.resume) lines.push(n.resume, '');
    if (Array.isArray(n.definitions) && n.definitions.length) {
      lines.push('**Définitions :**');
      for (const d of n.definitions) lines.push(`- ${typeof d === 'string' ? d : d.text}`);
      lines.push('');
    }
    if (Array.isArray(n.formules) && n.formules.length) {
      lines.push('**Relations & Formules :**');
      for (const f of n.formules) lines.push(`- \`${typeof f === 'string' ? f : f.text}\``);
      lines.push('');
    }
  }

  if (bundle.visual_sheets.length) {
    lines.push('## Fiches de Révision Enregistrées', '');
    for (const s of bundle.visual_sheets) {
      const d = s.data || {};
      lines.push(`### ${d.titre || 'Fiche de révision'}`);
      if (d.resume_executif || d.image_mentale) lines.push(`> ${d.resume_executif || d.image_mentale}`, '');
      for (const f of d.formulaire_decode || []) {
        lines.push(`- **${f.titre_loi}** : $$${f.equation_latex}$$ — ${f.variables_unites}`);
      }
      for (const f of d.formules_cles || []) {
        lines.push(`- **${f.expression}** : ${f.sens_physique}`);
      }
      for (const p of d.pieges_examen || []) {
        lines.push(`- Piège : ${p}`);
      }
      lines.push('');
    }
  }

  if (bundle.deep_dossiers.length) {
    lines.push('## Résumés de Cours & Fiches de Lecture', '');
    for (const r of bundle.deep_dossiers) {
      const d = r.data || {};
      lines.push(`### ${d.titre || 'Résumé de cours'}`);
      if (d.resume_executif) lines.push(d.resume_executif, '');
      for (const sec of d.plan_structure || []) {
        lines.push(`#### ${sec.numero}. ${sec.titre_section} (p.${sec.page_source})`);
        lines.push(sec.synthese_claire, '');
      }
    }
  }

  if (bundle.notes_perso.length) {
    lines.push('## Notes Personnelles', '');
    for (const np of bundle.notes_perso) {
      lines.push(`### ${np.titre}`, '', np.contenu, '');
    }
  }

  return lines.join('\n');
}
