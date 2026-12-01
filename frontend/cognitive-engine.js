// Moteur d'Évolution Neuro-Cognitive & Protocoles Scientifiques Éprouvés
// Intègre :
// 1. Modifiabilité Cognitive Structurelle (Reuven Feuerstein — élévation progressive du raisonnement fluide Gf)
// 2. Estompage d'exemples résolus & Charge Cognitive (John Sweller, Slava Kalyuga, Alexander Renkl)
// 3. Tuteur Numérique 4-Sigma par micro-résolution diagnostique (J.D. Fletcher / DARPA Digital Tutor)
// 4. Techniques Analytiques Structurées & Hypothèses Concurrentes ACH (Richards J. Heuer Jr.)
// 5. Modèle mathématique de mémoire FSRS (Jarrett Ye — Difficulté D, Stabilité S, Récupérabilité R)
// 6. Tutorat Socratique d'Oxford & Auto-explication métacognitive (Chi, Bjork, Dunlosky)

export const AGE_BRACKETS = [
  {
    id: 'primaire_8_11',
    label: '8 – 11 ans',
    vocab: 'phrases courtes, mots du quotidien, images concrètes manipulables avant tout symbole abstrait',
    chunkLimit: 2
  },
  {
    id: 'college_12_14',
    label: '12 – 14 ans',
    vocab: 'vocabulaire progressif, transition guidée entre observation concrète et première relation formelle',
    chunkLimit: 3
  },
  {
    id: 'lycee_15_18',
    label: '15 – 18 ans',
    vocab: 'rigueur scientifique structurée, démonstration étape par étape, maîtrise des unités et représentations vectorielles',
    chunkLimit: 4
  },
  {
    id: 'superieur_adulte',
    label: 'Supérieur / Adulte',
    vocab: 'précision analytique dense, conditions limites, modélisation formelle et transfert inter-domaines',
    chunkLimit: 5
  }
];

export const COGNITIVE_TIERS = [
  {
    level: 1,
    code: 'palier_1',
    shortLabel: 'Palier 1 • Fondations guidées',
    title: 'Médiation concrète pas-à-pas (Feuerstein MLE)',
    desc: 'Découpe chaque idée en micro-étapes élémentaires avec exemples entièrement résolus. Idéal pour débloquer une notion difficile quel que soit le niveau de départ.',
    directive: 'Ne saute aucune étape implicite. Explique chaque symbole avec un objet concret, limite la mémoire de travail à 2 variables simultanées et montre un exemple 100% détaillé.'
  },
  {
    level: 2,
    code: 'palier_2',
    shortLabel: 'Palier 2 • Liaison structurée',
    title: 'Estompage guidé initial (Sweller & Renkl)',
    desc: 'Relie l’intuition à la règle formelle et accompagne l’élève sur la dernière étape du raisonnement.',
    directive: 'Relie explicitement la cause physique à la formule, fournis les 2 premières étapes résolues puis guide l’élève pour conclure.'
  },
  {
    level: 3,
    code: 'palier_3',
    shortLabel: 'Palier 3 • Raisonnement autonome',
    title: 'Résolution structurée & Vérification des hypothèses',
    desc: 'Application autonome des lois du cours avec contrôle systématique des conditions de validité.',
    directive: 'Exige l’énoncé des hypothèses avant le calcul, vérifie l’homogénéité des unités et confronte l’élève aux confusions fréquentes.'
  },
  {
    level: 4,
    code: 'palier_4',
    shortLabel: 'Palier 4 • Analyse multi-facteurs',
    title: 'Hypothèses concurrentes & Entrelacement (Heuer ACH / Bjork)',
    desc: 'Croise plusieurs concepts, élimine les raisonnements biaisés et teste les cas limites.',
    directive: 'Combine deux notions liées, applique l’analyse d’hypothèses concurrentes (pourquoi les pistes intuitives fausses échouent) et teste un cas limite.'
  },
  {
    level: 5,
    code: 'palier_5',
    shortLabel: 'Palier 5 • Haute abstraction',
    title: 'Synthèse experte & Transfert inédit (4-Sigma / Oxford)',
    desc: 'Problèmes ouverts à haute exigence cognitive, modélisation sans guidage et défense rigoureuse du raisonnement.',
    directive: 'Évite toute redondance (effet d’inversion de l’expertise de Kalyuga) : pose des problèmes de synthèse multi-étapes exigeant un raisonnement abstrait élevé et une justification complète.'
  }
];

export const PROVEN_RESEARCH_PROTOCOLS = [
  {
    institution: 'Institute for Defense Analyses / DARPA (J.D. Fletcher)',
    mechanism: 'Tutorat diagnostique 4-Sigma par micro-problèmes',
    evidence: 'Gain empirique mesuré de 3 à 4 écarts-types au-dessus d’un cours magistral classique en remplaçant la lecture passive par une boucle continue de diagnostic et correction immédiate.'
  },
  {
    institution: 'Institut Feuerstein (Reuven Feuerstein)',
    mechanism: 'Modifiabilité Cognitive Structurelle (SCM) & Enrichissement Instrumental',
    evidence: 'Démontre que le raisonnement fluide (Gf) n’est pas figé : la médiation intentionnelle fait progresser un apprenant depuis des opérations concrètes élémentaires vers l’abstraction complexe.'
  },
  {
    institution: 'UNSW & Université de Fribourg (John Sweller, Slava Kalyuga, Alexander Renkl)',
    mechanism: 'Estompage progressif d’exemples résolus & Inversion de l’expertise',
    evidence: 'Thèses expérimentales prouvant qu’un novice apprend beaucoup plus vite par exemples résolus à retrait graduel d’indices, tandis qu’un profil avancé progresse par défis ouverts sans guidage superflu.'
  },
  {
    institution: 'Analyse Structurée du Renseignement (Richards J. Heuer Jr. — SAT / ACH)',
    mechanism: 'Analyse des Hypothèses Concurrentes & Contrôle des Postulats',
    evidence: 'Neutralise le biais de confirmation et l’illusion de compréhension en forçant l’apprenant à réfuter méthodiquement les pistes erronées à partir des preuves du document.'
  },
  {
    institution: 'Modélisation Computationnelle de la Mémoire (Jarrett Ye — IEEE TKDE / FSRS, Pékin & NTU)',
    mechanism: 'Planification stochastique DSR (Difficulté, Stabilité, Récupérabilité)',
    evidence: 'Calcule la probabilité exacte de rappel R(t) = (1 + t / (9·S))^(-1) pour déclencher chaque révision juste avant le seuil d’oubli.'
  },
  {
    institution: 'Université d’Oxford & UCLA Bjork Learning Lab',
    mechanism: 'Défense socratique orale, Entrelacement & Difficultés désirables',
    evidence: 'Alterner les types de problèmes et justifier oralement chaque étape consolide le transfert durable face aux sujets inédits.'
  }
];

export function loadLearnerCalibration() {
  try {
    const raw = localStorage.getItem('ap_cognitive_calibration');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ageId: parsed.ageId || 'lycee_15_18',
        currentTier: Math.max(1, Math.min(5, Number(parsed.currentTier) || 2)),
        targetTier: Math.max(2, Math.min(5, Number(parsed.targetTier) || 5)),
        completedSteps: Number(parsed.completedSteps) || 0
      };
    }
  } catch {}
  return {
    ageId: 'lycee_15_18',
    currentTier: 2,
    targetTier: 5,
    completedSteps: 0
  };
}

export function saveLearnerCalibration(cal) {
  localStorage.setItem('ap_cognitive_calibration', JSON.stringify(cal));
}

export const COGNITIVE_PHASES = [
  {
    index: 1,
    id: 'accueil_intuition',
    shortLabel: '1. Intuition',
    title: 'Accueil & Intuition humaine',
    desc: 'Rencontre chaleureuse avec le phénomène par une image vivante du quotidien, avant tout jargon.',
    directive: 'Phase active : 1 (Accueil & Intuition). Ouvre par une image simple, concrète et humaine qui donne le déclic immédiat sans submerger de symboles.'
  },
  {
    index: 2,
    id: 'modele_cours',
    shortLabel: '2. Modèle',
    title: 'Modélisation ancrée dans le cours',
    desc: 'Relie le déclic intuitif à la mécanique exacte de la page du document en expliquant le pourquoi.',
    directive: 'Phase active : 2 (Modélisation ancrée). Relie clairement ton intuition à la loi du document PDF en expliquant pourquoi chaque terme compte.'
  },
  {
    index: 3,
    id: 'dialogue_diagnostic',
    shortLabel: '3. Échange',
    title: 'Échange diagnostique vivant',
    desc: 'Dialogue socratique souple et bienveillant qui vérifie la compréhension réelle sans ton scolaire.',
    directive: 'Phase active : 3 (Échange vivant). Pose une question ouverte courte, humaine et stimulante qui teste le raisonnement sans jugement, et ajuste l’angle si besoin.'
  },
  {
    index: 4,
    id: 'transfert_envol',
    shortLabel: '4. Envol',
    title: 'Autonomie & Transfert',
    desc: 'Consolidation sur une situation légèrement nouvelle ou un cas limite en toute confiance.',
    directive: 'Phase active : 4 (Autonomie & Envol). Encourage l’apprenant à tester son raisonnement sur un cas limite ou une variation neuve en autonomie.'
  }
];

export function inferConversationPhase(messages = [], latestText = '') {
  const txt = String(latestText || '').toLowerCase();
  const userTurns = (Array.isArray(messages) ? messages : []).filter(m => m.role === 'eleve');
  const turnCount = userTurns.length + (txt ? 1 : 0);

  if (/\b(cas limite|exercice|probleme|applique|transfer|defi|compose|si on double|que devient)\b/i.test(txt) || turnCount >= 4) {
    return COGNITIVE_PHASES[3];
  }
  if (/\b(pourquoi|comment savoir|je crois|j.ai compris|est-ce que|donc|parce que|mais alors)\b/i.test(txt) || turnCount === 3) {
    return COGNITIVE_PHASES[2];
  }
  if (turnCount === 2 || /\b(formule|theoreme|loi|equation|demonstration|dans le cours)\b/i.test(txt)) {
    return COGNITIVE_PHASES[1];
  }
  return COGNITIVE_PHASES[0];
}

export function buildCognitiveAdaptationDirective(cal) {
  const age = AGE_BRACKETS.find(a => a.id === cal.ageId) || AGE_BRACKETS[2];
  const tier = COGNITIVE_TIERS.find(t => t.level === cal.currentTier) || COGNITIVE_TIERS[1];
  const target = COGNITIVE_TIERS.find(t => t.level === cal.targetTier) || COGNITIVE_TIERS[4];
  return `CALIBRAGE COGNITIF DE L'APPRENANT :
- Tranche d'âge : ${age.label} (${age.vocab} ; expliquer chaque point sans fragmentation artificielle).
- Niveau de raisonnement actuel : ${tier.shortLabel} (${tier.directive}).
- Objectif d'élévation cognitive : faire maîtriser le sujet de A à Z en amont comme en aval jusqu'au niveau ${target.shortLabel}.`;
}

// Calcul mathématique FSRS (DSR : Difficulty, Stability, Retrievability)
export function computeFsrsMetrics(card, elapsedDays = 1) {
  const reps = Number(card?.repetitions || 0);
  const interval = Math.max(0.5, Number(card?.intervalle_jours || 1));
  const ease = Number(card?.facilite || 2.5);
  const difficulty = Math.max(1, Math.min(10, Number((11 - ease * 3.1).toFixed(1))));
  const stability = Number((interval * (1 + reps * 0.35)).toFixed(1));
  const retrievability = Math.round(100 * Math.pow(1 + elapsedDays / (9 * stability), -1));
  return { difficulty, stability, retrievability: Math.max(12, Math.min(99, retrievability)) };
}

// Génère localement un Dossier Cognitif Approfondi structuré à partir des définitions, formules et pages réelles du chapitre
export function buildLocalDeepCognitiveDossier(coursData, notion, calibration) {
  const d = coursData;
  const startP = notion?.page_debut || 1;
  const endP = Math.min(d.cours.nb_pages, notion?.page_fin || startP + 4);
  const pages = (d.cours.pages || []).filter(p => p.page >= startP && p.page <= endP);
  const rawLines = pages
    .flatMap(p =>
      String(p.text || '')
        .split(/\n+/)
        .map(l => ({ page: p.page, text: l.trim().replace(/^Ñ\s*/, '') }))
        .filter(x => x.text.length > 22 && !/^(table des matières|sommaire|\d+\s+chapitre)/i.test(x.text))
    );

  const extractedDefs = Array.isArray(notion?.definitions) ? notion.definitions.slice(0, 3) : [];
  const extractedFormulas = Array.isArray(notion?.formules) ? notion.formules.slice(0, 4) : [];
  const coreStatements = [
    ...extractedDefs.map(def => `${def} (p. ${startP})`),
    ...rawLines.slice(0, 4).map(x => `${x.text} (p. ${x.page})`)
  ].slice(0, 4);
  const formulas = [
    ...extractedFormulas.map(f => ({ text: f, page: startP })),
    ...rawLines.filter(x => /[=∑Δ²∧]|cos|sin|loi|principe|théorème/i.test(x.text)).slice(0, 4)
  ].slice(0, 4);
  const tier = COGNITIVE_TIERS.find(t => t.level === calibration.currentTier) || COGNITIVE_TIERS[1];
  const age = AGE_BRACKETS.find(a => a.id === calibration.ageId) || AGE_BRACKETS[2];

  return {
    titre: notion?.titre || d.cours.titre,
    plage_pages: `Pages ${startP} à ${endP}`,
    calibrage: `${age.label} • ${tier.shortLabel}`,
    ancrage_concret: notion?.resume || coreStatements[0] || `Étude structurée du chapitre « ${notion?.titre || d.cours.titre} ».`,
    chaine_deductive: coreStatements.length >= 2
      ? coreStatements
      : [
          `1. Repérage du cadre étudié dans « ${notion?.titre || d.cours.titre} » (page ${startP}).`,
          `2. Mise en relation des notions et lois directrices du document.`,
          `3. Vérification des conditions d’application et conclusion raisonnée.`
        ],
    relations_fondamentales: (formulas.length ? formulas : rawLines.slice(0, 3)).map(f => ({
      formule: String(f.text || f).slice(0, 120),
      page: f.page || startP,
      condition_validite: `Repère page ${f.page || startP} : vérifier les hypothèses, le domaine de validité et les unités.`
    })),
    analyse_heuer_ach: [
      {
        hypothese_erronee: `Appliquer mécaniquement un résultat de « ${notion?.titre || d.cours.titre} » sans vérifier ses conditions d’application.`,
        refutation_factuelle: `Réfuté par le cours (p. ${startP}) : toute loi ou règle dépend du cadre posé au départ.`
      },
      {
        hypothese_erronee: 'Confondre corrélation simple ou proportionnalité directe sans tester le comportement des variables.',
        refutation_factuelle: 'Tester mentalement un cas nul ou le doublement d’un paramètre révèle immédiatement la vraie structure.'
      }
    ],
    estompage_sweller: {
      niveau_1_guide: `Exemple décodé (p. ${startP}) : identifier les données du passage, relier à la notion centrale, puis dérouler chaque étape sans raccourci.`,
      niveau_2_completion: `Étape semi-guidée : le cadre de la page ${startP} est posé ; formule toi-même le lien intermédiaire avant de conclure.`,
      niveau_3_transfert: `Défi d’abstraction (Palier ${Math.min(5, calibration.currentTier + 1)}) : que devient le phénomène dans un cas limite ou contraire ? Justifie sans support.`
    },
    defense_oxford: `Explique à voix haute en 45 secondes l’idée directrice de « ${notion?.titre || d.cours.titre} » et son utilité concrète, comme face à un jury.`
  };
}

function cleanLadderText(raw = '') {
  return String(raw || '')
    .replace(/\u0304/g, '')
    .replace(/\u2212/g, '-')
    .replace(/\u00a0/g, ' ')
    .replace(/^[Ñ•\-\s]+/, '')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function clipCleanWords(raw = '', maxLen = 120) {
  const s = cleanLadderText(raw);
  if (s.length <= maxLen) return s;
  const sub = s.slice(0, maxLen);
  const sp = sub.lastIndexOf(' ');
  const base = sp > Math.floor(maxLen * 0.55) ? sub.slice(0, sp) : sub;
  return `${base.replace(/[,;:\s]+$/, '')}…`;
}

// Génère une échelle progressive de 3 types d'exercices (Secondaire Cameroun / OBC / APC ou pays actif) sans sommaire
export function buildProgressiveExerciseLadder(coursData, notion, calibration, options = {}) {
  const typedTopic = String(options?.typedTopic || '').trim();
  const pays = String(options?.pays || 'Cameroun').trim() || 'Cameroun';
  const startP = notion?.page_debut || 1;
  const endP = Math.max(startP + 8, Number(notion?.page_fin) || startP + 8);
  const frontMatterRe = /table des mati[eè]res|\bsommaire\b|avant[- ]propos|pr[eé]face|remerciement|d[eé]p[oô]t l[eé]gal|imprim[eé]|isbn|sch[eé]mas d.illustration|nouveaux programmes|emmanuel simo|maurice noumbissi|(?:\.\s*){4,}\d+/i;
  const topicWords = typedTopic
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/\s+/)
    .filter(w => w.length >= 3);

  const scoreLessonPage = p => {
    const raw = String(p?.text || '');
    const cleanLen = raw.replace(/\s+/g, '').length;
    if (cleanLen < 120) return -100;
    if (frontMatterRe.test(raw.slice(0, 600))) return -80;
    let sc = Math.min(30, cleanLen / 40);
    if (/[=∑Δ²∧]|\\frac|cos|sin|→/.test(raw)) sc += 35;
    if (/\b(?:loi|th[eé]or[eè]me|principe|d[eé]finition|vecteur|champ|force|vitesse|[eé]nergie|relation)\b/i.test(raw)) sc += 25;
    if (topicWords.length) {
      const pNorm = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const hits = topicWords.filter(w => pNorm.includes(w)).length;
      sc += hits * 28;
    }
    if (p.page >= startP && p.page <= endP) sc += 15;
    if (p.page <= 12 && !/[=∑Δ²]/.test(raw)) sc -= 30;
    return sc;
  };

  const allPages = (coursData?.cours?.pages || []).slice();
  const rankedPages = allPages
    .map(p => ({ p, score: scoreLessonPage(p) }))
    .sort((a, b) => b.score - a.score);

  const pageObj = (rankedPages[0] && rankedPages[0].score > 0 ? rankedPages[0].p : null)
    || allPages.find(p => p.page >= startP && !frontMatterRe.test(String(p.text || '').slice(0, 400)))
    || allPages[0]
    || { page: 1, text: '' };

  const lines = String(pageObj.text || '')
    .split(/\n+/)
    .map(l => cleanLadderText(l))
    .filter(l => l.length > 26 && !frontMatterRe.test(l) && !/^(?:terminales?|premi[èe]re|seconde|edition|collection|chapitre\s+\d+|page\s+\d+)/i.test(l));

  const targetTitle = typedTopic || cleanLadderText(notion?.titre || coursData.cours.titre);
  const excerpt = clipCleanWords(lines[0] || targetTitle, 130);
  const formula = clipCleanWords(lines.find(l => /[=∑Δ²∧]|cos|sin/.test(l)) || lines[1] || excerpt, 105);
  const baseTier = calibration.currentTier;
  const isCameroun = /cameroun|cameroon|\bcm\b/i.test(pays);
  const examTag = isCameroun ? 'OBC / MINESEC (Type Bac & Séquentiel)' : `Standard Ministère & Examen National (${pays})`;

  return [
    {
      echelon: 1,
      palier_cible: Math.max(1, baseTier),
      type: `Compréhension & Ressources • ${examTag}`,
      page_source: pageObj.page,
      enonce: `1) Vérification des savoirs sur « ${targetTitle} » (Page ${pageObj.page}) :\nÀ partir du passage (« ${excerpt} »), définis les grandeurs physiques ou concepts mis en jeu, précise leurs unités SI et indique le sens d’évolution lorsqu’on augmente la grandeur motrice.`,
      indice_mediation: 'Procède en deux temps : 1) Nomme ce qui agit et ce qui subit l’action ; 2) Relie chaque mot du cours à son symbole et son unité.',
      critere_reussite: `Distinguer clairement les définitions, hypothèses d'application et grandeurs SI de la page ${pageObj.page}.`,
      solution_detaillee: `1. Identification du système étudié à la page ${pageObj.page} (« ${targetTitle} »).\n2. Expression / relation clé repérée : ${formula}.\n3. Précision systématique des unités SI et du cadre de validité.`
    },
    {
      echelon: 2,
      palier_cible: Math.min(5, baseTier + 1),
      type: `Approfondissement & Calculs • Type ${isCameroun ? 'Probatoire / Baccalauréat' : `Examen (${pays})`}`,
      page_source: pageObj.page,
      enonce: `2) Utilisation approfondie des savoirs sur « ${targetTitle} » (Page ${pageObj.page}) :\nUn élève applique la relation « ${formula} » sans vérifier ses hypothèses ni homogénéiser ses unités, puis affirme qu’en doublant la grandeur au numérateur et en doublant la distance/paramètre caractéristique, le résultat reste inchangé. Analyse rigoureusement cette affirmation par calcul littéral et détaille la résolution correcte.`,
      indice_mediation: 'Pose l’expression littérale complète $R_1$, remplace ensuite les paramètres par $2x$ pour calculer $R_2$, puis calcule le rapport $R_2 / R_1$.',
      critere_reussite: 'Réfuter ou nuancer par calcul littéral rigoureux, vérifier l’homogénéité des unités SI et formuler la méthode exacte.',
      solution_detaillee: `1. Rappel de la loi exacte (Page ${pageObj.page}) : ${formula}.\n2. Calcul littéral du facteur de variation avec puissances et signes exacts.\n3. Conclusion chiffrée et vérification d'homogénéité dimensionnelle.`
    },
    {
      echelon: 3,
      palier_cible: Math.min(5, Math.max(baseTier + 2, calibration.targetTier)),
      type: `Situation-Problème Compétences (APC ${pays})`,
      page_source: pageObj.page,
      enonce: `3) Situation-problème par compétences sur « ${targetTitle} » :\nUn laboratoire technique de ton établissement doit dimensionner un dispositif s’appuyant sur deux phénomènes antagonistes de la leçon « ${targetTitle} ». Propose un protocole complet : identifie les grandeurs à mesurer, établis la condition littérale d’équilibre ou de fonctionnement optimal et justifie ton arbitrage de sécurité.`,
      indice_mediation: 'Grille APC : pose d’abord la problématique (Pertinence), choisis la bonne loi du cours (Utilisation des outils) puis vérifie l’ordre de grandeur final (Cohérence).',
      critere_reussite: 'Pertinence du choix de modèle, exactitude de la mise en équation et cohérence argumentée de la décision.',
      solution_detaillee: `1. Pertinence : reformulation de l’objectif technique et inventaire des contraintes.\n2. Utilisation des outils : mise en équation simultanée issue du chapitre (p. ${pageObj.page}).\n3. Cohérence : validation des unités, cas limite et décision finale argumentée.`
    }
  ];
}
