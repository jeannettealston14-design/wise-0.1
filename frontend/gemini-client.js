// Pont IA 100 % sécurisé via le serveur Backend (/api/ia/generer & /api/conversations/:id/stream)
// Zéro clé API exposée côté navigateur — toute clé reste exclusivement dans le fichier .env côté serveur.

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

export function clearCachedKeyConfig() {
  // Conservé pour compatibilité ; les secrets ne sont plus jamais mis en cache côté navigateur.
}

export async function ensureLocalBearerToken() {
  const existing = localStorage.getItem('ap_token') || '';
  if (existing) return existing;
  try {
    const res = await fetch('/api/auth/session-locale', { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      if (data?.token) {
        localStorage.setItem('ap_token', data.token);
        return data.token;
      }
    }
  } catch {
    // Hors-ligne
  }
  return '';
}

// Appelle exclusivement le relais sécurisé backend (/api/ia/generer) avec Bearer token
export async function callGeminiFromBrowser({
  systemInstruction,
  userPrompt,
  imageBase64 = null,
  jsonSchema = null,
  useWebSearch = false,
  temperature = 0.4,
  fonction = 'appel_ia_frontend'
}) {
  let token = await ensureLocalBearerToken();
  const payload = JSON.stringify({
    systemInstruction,
    userPrompt,
    imageBase64,
    jsonSchema,
    useWebSearch,
    temperature,
    fonction
  });

  const doCall = t => fetch('/api/ia/generer', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(t ? { Authorization: `Bearer ${t}` } : {})
    },
    body: payload
  });

  let res = await doCall(token);
  if (res.status === 401) {
    localStorage.removeItem('ap_token');
    token = await ensureLocalBearerToken();
    if (token) res = await doCall(token);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.erreur || `HTTP ${res.status}`);
  }
  return data;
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
