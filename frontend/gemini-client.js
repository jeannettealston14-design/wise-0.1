// Pont Direct vers la Base Source Gemini (Interactions API v1beta / v1 — Support natif des clés Auth AQ.* et AIza*)
// Intègre : modèles actuels Gemini 4 (gemini-4-hydrogen, gemini-4-argon, gemini-4-carbon),
// recherche Google Search en direct pour tout sujet hors-canevas, vision multimodale sur les pages PDF,
// et compréhension contextuelle profonde (zéro récitation mécanique).

export const COGNITIVE_PRISMS = [
  {
    id: 'learnlm_socratique',
    iconName: 'graduationCap',
    label: 'Socratique LearnLM',
    short: 'Compréhension & guidage',
    prompt: "Applique la pédagogie active LearnLM (Google DeepMind) : ne récite JAMAIS le texte mot à mot. Explique le sens profond, le 'pourquoi' causal et le contexte concret de la notion, découpe en étapes claires, puis pose une question de réflexion ciblée. N'utilise aucun emoji."
  },
  {
    id: 'football',
    iconName: 'soccerBall',
    label: 'Analogie Terrain',
    short: 'Trajectoire & action',
    prompt: "Contextualise la notion par une analogie précise sur un terrain de sport/football (impulsion, trajectoire, équilibre, tactique), puis relie rigoureusement chaque élément de l'image à la loi ou relation du document. N'utilise aucun emoji."
  },
  {
    id: 'feynman_enfant',
    iconName: 'lightbulb',
    label: 'Méthode Feynman',
    short: 'Intuition limpide',
    prompt: "Applique la méthode de Richard Feynman : fais d'abord comprendre le phénomène avec des mots simples du quotidien sans aucun jargon, puis montre comment la formule ou définition du document traduit exactement cette intuition. N'utilise aucun emoji."
  },
  {
    id: 'quotidien_afrique',
    iconName: 'globe',
    label: 'Cas Réel & Pratique',
    short: 'Ingénierie & quotidien',
    prompt: "Ancre l'explication dans une situation réelle concrète (énergie, transport, médecine, électronique, vie courante), explique comment ce phénomène agit concrètement, puis relie-le au document. N'utilise aucun emoji."
  },
  {
    id: 'alien_scifi',
    iconName: 'orbit',
    label: 'Expérience de Pensée',
    short: 'Cas limites & Einstein',
    prompt: "Utilise une expérience de pensée à la manière d'Einstein/Galilée (que se passe-t-il dans l'espace sans gravité, ou si un paramètre tend vers zéro ou l'infini ?) pour révéler la structure profonde de la loi étudiée. N'utilise aucun emoji."
  },
  {
    id: 'excellence_bac',
    iconName: 'microscope',
    label: 'Exigence Examen / Prépa',
    short: 'Méthode, unités & pièges',
    prompt: "Adopte la rigueur d'un inspecteur/correcteur d'examen : explicite les hypothèses de validité, l'analyse dimensionnelle, la rédaction attendue pour obtenir tous les points et l'erreur de raisonnement classique à éviter. N'utilise aucun emoji."
  }
];

let cachedKeyConfig = null;

export async function getLocalKeyConfig(force = false) {
  if (cachedKeyConfig && !force) return cachedKeyConfig;
  try {
    const res = await fetch('/api/config/cle-locale');
    if (res.ok) cachedKeyConfig = await res.json();
  } catch {
    cachedKeyConfig = null;
  }
  return cachedKeyConfig;
}

export function clearCachedKeyConfig() {
  cachedKeyConfig = null;
}

// Normalise tout schéma (y compris anciens types majuscules OBJECT/STRING) vers le JSON Schema strict de l'API Interactions Gemini
function toInteractionsJsonSchema(schema) {
  if (!schema || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) return schema.map(toInteractionsJsonSchema);

  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === 'type' && typeof v === 'string') {
      out.type = v.toLowerCase();
    } else if (k === 'properties' && v && typeof v === 'object') {
      out.properties = {};
      for (const [pk, pv] of Object.entries(v)) {
        out.properties[pk] = toInteractionsJsonSchema(pv);
      }
    } else if (k === 'items' && v && typeof v === 'object') {
      out.items = toInteractionsJsonSchema(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function extractInteractionOutput(data) {
  // 1. Format officiel Interactions API (v1 / v1beta : data.steps[] -> type === 'model_output')
  if (Array.isArray(data?.steps)) {
    const texts = [];
    const sourcesWeb = [];
    for (const step of data.steps) {
      if (step.type === 'model_output' && Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block.type === 'text' && block.text) texts.push(block.text);
        }
      }
      if (step.type === 'google_search_result' && Array.isArray(step.result || step.results || step.content)) {
        const items = step.result || step.results || step.content;
        for (const it of items) {
          const uri = it.url || it.uri || it.web?.uri;
          const title = it.title || it.web?.title || 'Source Gemini Search';
          if (uri && sourcesWeb.length < 5) sourcesWeb.push({ titre: title, lien: uri });
        }
      }
    }
    if (texts.length) {
      return {
        rawText: texts.join('\n').trim(),
        sourcesWeb,
        tokensIn: data.usage?.input_tokens || 0,
        tokensOut: data.usage?.output_tokens || 0
      };
    }
  }

  // 2. Compatibilité éventuelle generateContent classique
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const rawText = parts.map(p => p.text || '').join('').trim();
  const grounding = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const sourcesWeb = grounding
    .filter(c => c.web?.uri)
    .map(c => ({ titre: c.web.title || 'Source web', lien: c.web.uri }))
    .slice(0, 4);
  return {
    rawText,
    sourcesWeb,
    tokensIn: data?.usageMetadata?.promptTokenCount || 0,
    tokensOut: data?.usageMetadata?.candidatesTokenCount || 0
  };
}

// Appelle directement l'API officielle Gemini Interactions (generativelanguage.googleapis.com)
// Compatible nativement avec les clés d'autorisation Google AI Studio (AQ.*) et les clés standard restreintes (AIza*)
export async function callGeminiFromBrowser({
  systemInstruction,
  userPrompt,
  imageBase64 = null,
  jsonSchema = null,
  useWebSearch = false,
  temperature = 0.45
}) {
  const cfg = await getLocalKeyConfig();
  const apiKey = (cfg?.api_key || '').trim();
  if (!apiKey || apiKey.includes('votre_cle')) {
    throw new Error('CLE_ABSENTE');
  }

  // Modèles officiels Gemini 4 actuels (avec repli automatique si un modèle est indisponible sur le forfait)
  const rawPref = (cfg?.modele_ia || 'gemini-4-hydrogen').trim();
  const safePref = /^gemini-[12]\./.test(rawPref) ? 'gemini-4-hydrogen' : rawPref;
  const candidateModels = [...new Set([safePref, 'gemini-4-hydrogen', 'gemini-4-argon', 'gemini-3.5-flash-lite'])].slice(0, 3);

  const normalizedSchema = jsonSchema ? toInteractionsJsonSchema(jsonSchema) : null;
  const t0 = performance.now();
  let lastErr = null;

  for (const model of candidateModels) {
    // 1. Appel principal : Gemini Interactions API (v1beta avec Api-Revision 2026-05-20, supporte AQ.* + Google Search + JSON Schema combinés !)
    const inputPayload = imageBase64
      ? [
          { type: 'text', text: userPrompt },
          { type: 'image', mime_type: 'image/jpeg', data: imageBase64 }
        ]
      : userPrompt;

    const interactionsBody = {
      model,
      input: inputPayload,
      store: false
    };

    if (systemInstruction) {
      interactionsBody.system_instruction = systemInstruction;
    }
    if (typeof temperature === 'number') {
      interactionsBody.generation_config = { temperature };
    }
    if (useWebSearch) {
      interactionsBody.tools = [{ type: 'google_search' }];
    }
    if (normalizedSchema) {
      interactionsBody.response_format = {
        type: 'text',
        mime_type: 'application/json',
        schema: normalizedSchema
      };
    }

    const endpoints = [
      'https://generativelanguage.googleapis.com/v1beta/interactions',
      'https://generativelanguage.googleapis.com/v1/interactions'
    ];

    for (const url of endpoints) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 24000);
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
            'Api-Revision': '2026-05-20'
          },
          body: JSON.stringify(interactionsBody),
          signal: ctrl.signal
        });
        clearTimeout(timer);

        if (!res.ok) {
          const errTxt = await res.text();
          lastErr = new Error(`HTTP ${res.status} (${model}): ${errTxt.slice(0, 200)}`);
          // Si 404/400 sur v1, on tente l'autre version ou le modèle suivant sans bloquer la clé
          continue;
        }

        const data = await res.json();
        const { rawText, sourcesWeb, tokensIn, tokensOut } = extractInteractionOutput(data);
        if (!rawText) continue;

        let parsed = rawText;
        if (normalizedSchema) {
          const cleaned = rawText.replace(/^```json\s*|```$/gi, '').trim();
          parsed = JSON.parse(cleaned);
        }

        return {
          ok: true,
          data: parsed,
          rawText,
          sourcesWeb,
          modele: model,
          fournisseur: 'gemini-interactions-api',
          duree_ms: Math.round(performance.now() - t0),
          tokens_entree: tokensIn || Math.ceil(userPrompt.length / 4),
          tokens_sortie: tokensOut || Math.ceil(rawText.length / 4)
        };
      } catch (err) {
        lastErr = err;
      }
    }
  }

  throw lastErr || new Error('ECHEC_CONNEXION_GEMINI');
}

// Synthétiseur contextuel de secours hors-ligne (analyse les relations causales et définitions au lieu de réciter)
export function synthesizeAdaptiveLocalReply({ question, prismId, cours, activeNotion, relevantPages, modeVocal }) {
  const q = question.toLowerCase();
  const pageObj = relevantPages[0] || cours.pages?.[0] || { page: 1, text: '' };
  const cleanLines = String(pageObj.text || '')
    .split(/\n+/)
    .map(l => l.trim().replace(/^Ñ\s*/, ''))
    .filter(l => l.length > 18 && !/^\d+\s+\d+$/.test(l));

  const formulaLine = cleanLines.find(l => /[=∑Δ²∧~]|cos|sin/.test(l)) || '';
  const defLine = cleanLines.find(l => /appelle|définit|loi|principe|caractéris/i.test(l)) || cleanLines[0] || '';
  const quote = (defLine || activeNotion?.titre || cours.titre).slice(0, 105);

  const wantsFootball = prismId === 'football' || /foot|ballon|match|joueur|terrain/.test(q);
  const wantsChild = prismId === 'feynman_enfant' || /enfant|simple|facile|10 ans|feynman/.test(q);

  let synthesis = '';
  if (wantsFootball) {
    synthesis = `**Mise en situation concrète (terrain) :** sur un terrain, un ballon ne modifie sa vitesse ou sa courbure que lorsqu'une action extérieure précise s'exerce sur lui. Plus la masse est grande ou la distance change, plus l'intensité de l'interaction varie selon une règle mathématique stricte.`;
  } else if (wantsChild) {
    synthesis = `**Compréhension intuitive (sans jargon) :** avant toute formule, retiens le mécanisme physique : deux acteurs interagissent à distance ou par contact, et ce chapitre mesure exactement comment la cause (masse, charge, courant ou mouvement) produit l'effet observé.`;
  } else {
    synthesis = `**Analyse contextuelle de « ${activeNotion?.titre || cours.titre} » :** plutôt que d'apprendre par cœur la page ${pageObj.page}, observons la logique qui relie les grandeurs en présence.`;
  }

  const body = modeVocal
    ? `${synthesis.replace(/\*\*/g, '')} Sur la page ${pageObj.page} que j'encadre devant toi, le point clé est : ${defLine.slice(0, 220)}. Dis-moi si tu veux qu'on décortique le schéma ou qu'on passe à un cas pratique.`
    : `${synthesis}\n\n**Ce qu'établit ton document (Page ${pageObj.page}) :**\n${defLine}\n${formulaLine ? `\n**Modèle formel associé :** \`${formulaLine}\` — vérifie toujours le sens physique de chaque terme et son unité SI avant de calculer.` : ''}`;

  return {
    texte_reponse: body,
    provenance: 'mixte',
    citations: [{ extrait: quote, page: pageObj.page, notion_id: activeNotion?.id || null }],
    notion_principale: activeNotion?.id || null,
    action_interface: 'aller_a_passage',
    suggestions: [
      'Explique le pourquoi physique de cette loi',
      'Analyse le schéma de cette page',
      'Génère une mini-évaluation sur ce chapitre'
    ],
    question_verification: `Si l'on double la grandeur principale à la page ${pageObj.page}, comment évolue concrètement le phénomène et pourquoi ?`
  };
}
