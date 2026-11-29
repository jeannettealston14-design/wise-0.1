// Référentiel Normatif Officiel des Prototypes d'Évaluations (MINESEC/OBC APC Sciences & Maths, MINEDUB CEP, GCE O/A-Level, Université LMD Bloom, Domaines Libres)
// Sert de cahier des charges structurel vérifié par audit automatique avant toute remise à l'apprenant.

export const EXAM_PROTOTYPES_EXTENDED = [
  {
    id: 'proto_minesec_apc_sciences',
    alias_ids: ['proto_minesec_examen_obc'],
    famille: 'apc_cameroun',
    ministere: 'MINESEC / OBC — APC Sciences (Physique, Chimie, PCT, SVTEEHB)',
    cycle: 'Secondaire 1er & 2nd cycle (BEPC, Probatoire, Baccalauréat C, D, E, TI)',
    code_officiel: 'MINESEC-OBC-APC-SCI',
    titre: 'Épreuve Officielle APC Sciences (Ressources 12 pts + Compétences 8 pts)',
    duree_recommandee_min: 180,
    total_points: 20,
    en_tete_modele: 'REPUBLIQUE DU CAMEROUN • MINESEC / OBC • ÉPREUVE DE SCIENCES (APC) • Durée : 3h • Coeff : 4–5 • Barème : 20 points',
    structure_officielle: [
      {
        partie: 'PARTIE A : ÉVALUATION DES RESSOURCES (12 points)',
        detail: 'Exercice 1 (4 pts) : Vérification des savoirs (définitions rigoureuses, énoncé de lois/théorèmes, QCM ou Vrai/Faux justifié). Exercice 2 (4 pts) : Application directe des savoirs et savoir-faire (calculs guidés avec formules du cours et unités SI). Exercice 3 (4 pts) : Utilisation approfondie des savoirs (problème multi-étapes ou exploitation expérimentale/graphique).'
      },
      {
        partie: 'PARTIE B : ÉVALUATION DES COMPÉTENCES (8 points)',
        detail: 'Situation-problème authentique ancrée dans la vie réelle ou technique, accompagnée d’un support chiffré complet et d’un schéma descriptif, suivie de 2 à 3 tâches complexes non guidées (sans sous-questions fléchées) exigeant initiative scientifique, choix de loi, calcul vérifiable et prise de décision. Grille officielle : Pertinence / Utilisation correcte des outils / Cohérence.'
      }
    ],
    sections_obligatoires: ['PARTIE A', 'EVALUATION DES RESSOURCES', 'EXERCICE 1', 'EXERCICE 2', 'PARTIE B', 'EVALUATION DES COMPETENCES', 'SITUATION', 'TACHE'],
    regles_redaction: [
      'Indiquer explicitement le barème entre crochets ou parenthèses pour CHAQUE question et sous-question afin que le total fasse strictement 20 points.',
      'Dans chaque exercice de calcul et dans la Situation-Problème, fournir TOUTES les données numériques et constantes physiques utiles (g, masse, longueurs, angles, intensités, perméabilité, etc.) pour que l’épreuve soit 100 % faisable sans donnée manquante.',
      'La Partie B doit placer l’élève en situation d’acteur (technicien, ingénieur, médecin, enquêteur, citoyen) avec des consignes/tâches autonomes et la mention explicite des 3 critères APC : Pertinence, Utilisation correcte des outils, Cohérence.'
    ]
  },
  {
    id: 'proto_minesec_apc_maths',
    alias_ids: [],
    famille: 'apc_cameroun',
    ministere: 'MINESEC / OBC — APC Mathématiques',
    cycle: 'Secondaire ESG / ESTP (3e BEPC, 1re Probatoire, Terminale A, C, D, E, TI)',
    code_officiel: 'MINESEC-OBC-APC-MATHS',
    titre: 'Épreuve Officielle APC Mathématiques (Ressources 15 pts + Compétences 5 pts)',
    duree_recommandee_min: 180,
    total_points: 20,
    en_tete_modele: 'REPUBLIQUE DU CAMEROUN • MINESEC / OBC • ÉPREUVE DE MATHÉMATIQUES (APC) • Durée : 3h–4h • Barème : 20 points',
    structure_officielle: [
      {
        partie: 'PARTIE A : ÉVALUATION DES RESSOURCES (15 points)',
        detail: 'Exercice 1 (5 pts) : Savoirs algébriques / numériques / complexes / arithmétique. Exercice 2 (5 pts) : Analyse (fonctions, limites, dérivées, primitives, suites) ou probabilités/statistiques. Exercice 3 (5 pts) : Géométrie / transformations / QCM de rigueur mathématique.'
      },
      {
        partie: 'PARTIE B : ÉVALUATION DES COMPÉTENCES (5 points)',
        detail: 'Situation de vie réelle contextualisée (optimisation, finance/économie locale, génie civil, topographie, démographie) comportant exactement 3 tâches indépendantes (environ 1,5 pt par tâche + 0,5 pt présentation) évaluées selon Pertinence, Correction des outils mathématiques et Cohérence.'
      }
    ],
    sections_obligatoires: ['PARTIE A', 'EVALUATION DES RESSOURCES', 'EXERCICE 1', 'PARTIE B', 'EVALUATION DES COMPETENCES', 'TACHE'],
    regles_redaction: [
      'Total strict : 15 pts en Partie A + 5 pts en Partie B = 20 points exacts.',
      'Toutes les expressions mathématiques doivent être rédigées en LaTeX propre ($...$ ou $$...$$) sans ambiguïté de parenthèses ou de bornes.',
      'Inclure au moins 3 tâches distinctes dans la Partie B résolubles sans que l’échec à la tâche 1 bloque les tâches 2 et 3.'
    ]
  },
  {
    id: 'proto_minesec_sequence_apc',
    alias_ids: [],
    famille: 'apc_cameroun',
    ministere: 'MINESEC — Évaluation Séquentielle Harmonisée (Séquences 1 à 6)',
    cycle: 'Collège & Lycée ESG / ESTP — Devoir surveillé APC (2h)',
    code_officiel: 'MINESEC-APC-SEQ',
    titre: 'Épreuve Séquentielle APC (Ressources 10 pts + Compétences 9 pts + Présentation 1 pt)',
    duree_recommandee_min: 120,
    total_points: 20,
    en_tete_modele: 'ÉVALUATION SÉQUENTIELLE HARMONISÉE (APC) • Durée : 2h • Barème : 20 points',
    structure_officielle: [
      {
        partie: 'PARTIE A : ÉVALUATION DES RESSOURCES (10 points)',
        detail: 'Exercice 1 (4 pts) : Restitution raisonnée des définitions, lois et schémas de cours. Exercice 2 (6 pts) : Application directe des formules et résolution guidée.'
      },
      {
        partie: 'PARTIE B : ÉVALUATION DES COMPÉTENCES (9 points)',
        detail: 'Situation-problème contextualisée avec support chiffré complet et 3 tâches équivalentes (3 × 3 pts) évaluées selon Pertinence (1 pt), Utilisation correcte des outils (1,5 pt), Cohérence (0,5 pt).'
      },
      {
        partie: 'PRÉSENTATION & RIGUEUR (1 point)',
        detail: 'Clarté de la démarche, schémas orientés, respect des unités SI et qualité d’expression.'
      }
    ],
    sections_obligatoires: ['PARTIE A', 'RESSOURCES', 'PARTIE B', 'COMPETENCES', 'TACHE'],
    regles_redaction: [
      'Total strict : 10 pts + 9 pts + 1 pt = 20 points.',
      'Ancrer strictement les exercices dans les chapitres réels du cours fourni (aucun contenu issu d’un sommaire).'
    ]
  },
  {
    id: 'proto_minedub_cep_apc',
    alias_ids: [],
    famille: 'apc_minedub',
    ministere: 'MINEDUB (Éducation de Base)',
    cycle: 'Primaire & CEP — Évaluation Séquentielle par Compétences',
    code_officiel: 'MINEDUB-CEP-APC',
    titre: 'Prototype MINEDUB — Savoirs de base (10 pts) & Situation d’Intégration (10 pts)',
    duree_recommandee_min: 60,
    total_points: 20,
    en_tete_modele: 'REPUBLIQUE DU CAMEROUN • MINEDUB • ÉVALUATION PAR COMPÉTENCES (CEP) • Durée : 1h • Barème : 20 points',
    structure_officielle: [
      {
        partie: 'VOLET 1 : RESSOURCES & SAVOIR-FAIRE DE BASE (10 points)',
        detail: 'Questions courtes, claires et progressives (QCM, compléter, relier, petit calcul) vérifiant chaque notion de la leçon.'
      },
      {
        partie: 'VOLET 2 : SITUATION D’INTÉGRATION CONCRÈTE (10 points)',
        detail: 'Histoire simple ancrée dans le quotidien de l’enfant suivie de 3 consignes concrètes évaluées selon les critères minimaux (pertinence, exactitude, cohérence).'
      }
    ],
    sections_obligatoires: ['VOLET 1', 'RESSOURCES', 'VOLET 2', 'SITUATION'],
    regles_redaction: [
      'Vocabulaire accessible au primaire, consignes limpides, total exact de 20 points.'
    ]
  },
  {
    id: 'proto_gce_olevel_alevel',
    alias_ids: [],
    famille: 'gce',
    ministere: 'Cameroon GCE Board — Anglophone Subsystem',
    cycle: 'Ordinary Level (O-Level) & Advanced Level (A-Level)',
    code_officiel: 'GCE-OA-LEVEL',
    titre: 'GCE Standard Paper (Paper 1 MCQ 10 marks + Paper 2 Structured & Essay 10 marks)',
    duree_recommandee_min: 150,
    total_points: 20,
    en_tete_modele: 'CAMEROON GENERAL CERTIFICATE OF EDUCATION BOARD • STANDARD MOCK PAPER • Total: 20 marks',
    structure_officielle: [
      {
        partie: 'PAPER 1 : MULTIPLE CHOICE DIAGNOSTIC (10 marks)',
        detail: '5 precision MCQs (2 marks each, 4 distinct options A/B/C/D) testing definitions, SI units, derivations and conceptual traps.'
      },
      {
        partie: 'PAPER 2 : STRUCTURED & FREE RESPONSE (10 marks)',
        detail: 'Structured multi-step problem (6 marks) with complete data + analytical essay / experimental design question (4 marks).'
      }
    ],
    sections_obligatoires: ['PAPER 1', 'PAPER 2'],
    regles_redaction: [
      'Specify marks in square brackets [2 marks], [4 marks] summing exactly to 20 marks.',
      'Provide all physical constants, units in SI, and clean LaTeX equations.'
    ]
  },
  {
    id: 'proto_univ_lmd_partiel',
    alias_ids: ['proto_universite_hors_canevas'],
    famille: 'universite_lmd',
    ministere: 'Enseignement Supérieur, Université LMD & Grandes Écoles',
    cycle: 'Licence / Master / Écoles d’Ingénieurs / Médecine / Droit / Économie',
    code_officiel: 'UNIV-LMD-BLOOM',
    titre: 'Partiel / Examen Universitaire LMD (Blueprint Bloom : Cours 5 pts + Problème 8 pts + Cas critique 7 pts)',
    duree_recommandee_min: 120,
    total_points: 20,
    en_tete_modele: 'UNIVERSITÉ — CONTRÔLE CONTINU / EXAMEN TERMINAL LMD • Durée : 2h • Documents non autorisés • Barème : 20 points',
    structure_officielle: [
      {
        partie: 'PARTIE I : MAÎTRISE CONCEPTUELLE & DÉMONSTRATION (5 points — Bloom 1–3)',
        detail: 'Questions de précision terminologique, démonstration d’un résultat fondamental ou justification rigoureuse des hypothèses et limites de validité.'
      },
      {
        partie: 'PARTIE II : PROBLÈME PROGRESSIF DE MODÉLISATION (8 points — Bloom 3–4)',
        detail: 'Problème enchaîné où les résultats intermédiaires nécessaires à la suite sont ADMIS entre parenthèses pour ne jamais bloquer le candidat, exigeant dérivations littérales puis applications numériques.'
      },
      {
        partie: 'PARTIE III : ÉTUDE DE CAS CRITIQUE & TRANSFERT INÉDIT (7 points — Bloom 5–6)',
        detail: 'Analyse d’un cas réel ou recherche/ingénierie inédit, discussion critique des hypothèses, comparaison de modèles et prise de décision argumentée.'
      }
    ],
    sections_obligatoires: ['PARTIE I', 'PARTIE II', 'PARTIE III'],
    regles_redaction: [
      'Total strict : 5 + 8 + 7 = 20 points détaillés question par question.',
      'Respecter l’équilibre cognitif LMD (40 % maîtrise technique / 60 % modélisation, analyse et évaluation critique) avec données complètes et résultats intermédiaires admissibles.'
    ]
  },
  {
    id: 'proto_domaine_libre_pro',
    alias_ids: ['proto_international_adaptive'],
    famille: 'domaine_libre',
    ministere: 'Toutes Connaissances, Concours, Certifications Pro & Curricula Internationaux (IB / AP)',
    cycle: 'Concours Administratifs/Ingénieurs, Formation Pro, Autodidactes & International',
    code_officiel: 'DOMAINE-LIBRE-INTL',
    titre: 'Épreuve Multi-Domaines & Transfert Complexe (Fondamentaux 6 pts + Technique 8 pts + Décision 6 pts)',
    duree_recommandee_min: 120,
    total_points: 20,
    en_tete_modele: 'ÉVALUATION MULTI-DOMAINES & CERTIFICATION • Durée : 2h • Barème : 20 points',
    structure_officielle: [
      {
        partie: 'SECTION A : PRINCIPES FONDAMENTAUX & PRÉCISION (6 points)',
        detail: 'Vérification des mécanismes essentiels, concepts clés et détection d’erreurs fréquentes du domaine.'
      },
      {
        partie: 'SECTION B : MISE EN SITUATION TECHNIQUE OU MÉTHODOLOGIQUE (8 points)',
        detail: 'Résolution structurée d’un scénario réaliste avec données exploitables complètes.'
      },
      {
        partie: 'SECTION C : CAS COMPLEXE & ARBITRAGE CRITIQUE (6 points)',
        detail: 'Analyse critique multi-facteurs et justification argumentée d’une solution face aux contraintes du réel.'
      }
    ],
    sections_obligatoires: ['SECTION A', 'SECTION B', 'SECTION C'],
    regles_redaction: [
      'Total strict : 6 + 8 + 6 = 20 points détaillés.',
      'Adapter fidèlement le vocabulaire technique et les standards au domaine exact du document étudié (informatique, droit, gestion, médecine, philosophie, économie, concours...).'
    ]
  },
  {
    id: 'proto_micro_comprehension',
    alias_ids: [],
    famille: 'diagnostique',
    ministere: 'Évaluation Formative Rapide WISE',
    cycle: 'Tous niveaux — Vérification rapide d’un chapitre (20 min)',
    code_officiel: 'DIAG-PDF-20M',
    titre: 'Contrôle rapide ciblé du chapitre (Compréhension 8 pts + Application 6 pts + Piège 6 pts)',
    duree_recommandee_min: 20,
    total_points: 20,
    en_tete_modele: 'CONTRÔLE FORMATIF RAPIDE • Durée : 20 min • Barème : 20 points',
    structure_officielle: [
      {
        partie: 'SECTION 1 : COMPRÉHENSION PROFONDE (8 points)',
        detail: '2 questions ciblant le sens réel des lois, définitions et mécanismes du chapitre.'
      },
      {
        partie: 'SECTION 2 : APPLICATION CHIFFRÉE OU CONCRÈTE (6 points)',
        detail: '2 mini-cas d’application directe avec toutes les données fournies.'
      },
      {
        partie: 'SECTION 3 : DÉTECTION D’ERREUR & CRITIQUE (6 points)',
        detail: '1 affirmation piège réaliste à réfuter et corriger avec rigueur.'
      }
    ],
    sections_obligatoires: ['SECTION 1', 'SECTION 2', 'SECTION 3'],
    regles_redaction: [
      'Total strict : 8 + 6 + 6 = 20 points.'
    ]
  }
];

// Liste de 7 prototypes historiques conservée pour compatibilité stricte des tests antérieurs
export const MINISTRY_EXAM_PROTOTYPES = [
  EXAM_PROTOTYPES_EXTENDED.find(p => p.id === 'proto_micro_comprehension'),
  EXAM_PROTOTYPES_EXTENDED.find(p => p.id === 'proto_minesec_sequence_apc'),
  {
    ...EXAM_PROTOTYPES_EXTENDED.find(p => p.id === 'proto_minesec_apc_sciences'),
    id: 'proto_minesec_examen_obc'
  },
  EXAM_PROTOTYPES_EXTENDED.find(p => p.id === 'proto_minedub_cep_apc'),
  {
    ...EXAM_PROTOTYPES_EXTENDED.find(p => p.id === 'proto_univ_lmd_partiel'),
    id: 'proto_universite_hors_canevas'
  },
  EXAM_PROTOTYPES_EXTENDED.find(p => p.id === 'proto_gce_olevel_alevel'),
  {
    ...EXAM_PROTOTYPES_EXTENDED.find(p => p.id === 'proto_domaine_libre_pro'),
    id: 'proto_international_adaptive'
  }
];

/** Retrouve n'importe quel prototype normatif par ID principal ou alias historique. */
export function findExamPrototype(prototypeId) {
  const id = String(prototypeId || '').trim();
  const inExtended = EXAM_PROTOTYPES_EXTENDED.find(
    p => p.id === id || (Array.isArray(p.alias_ids) && p.alias_ids.includes(id))
  );
  if (inExtended) return inExtended;
  const inLegacy = MINISTRY_EXAM_PROTOTYPES.find(p => p.id === id);
  return inLegacy || EXAM_PROTOTYPES_EXTENDED[0];
}
