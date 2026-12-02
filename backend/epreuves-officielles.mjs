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

export const COUNTRY_EXAM_SYSTEMS = {
  cameroun: {
    pays: 'Cameroun',
    ministere_principal: 'MINESEC / MINEDUB / Office du Baccalauréat du Cameroun (OBC) / Cameroon GCE Board',
    examens_nationaux: 'BEPC, Probatoire, Baccalauréat C/D/E/TI/A, CEP, GCE Ordinary & Advanced Level, Concours Nationaux (ENSP, FMSB, ENS, ESSTIC, IUT)',
    sites_annales_recommandes: 'sujetexa.com, camerecole.org, epreuvesetcorriges.com, kamerpower.com, grandprof.org, cameroongcerevision.com, mongosukulu.com, lechaya.com, houselewa.com, scribd.com, obc.cm',
    approche_pedagogique: 'Approche par les Compétences (APC Cameroun : Partie Ressources + Situation-Problème Compétences avec Pertinence/Outils/Cohérence)'
  },
  france: {
    pays: 'France',
    ministere_principal: "Ministère de l'Éducation nationale et de la Jeunesse / Éduscol / SIEC",
    examens_nationaux: 'DNB (Brevet), Baccalauréat Général & Technologique, E3C, CPGE / Concours',
    sites_annales_recommandes: 'eduscol.education.fr, apmep.fr, labolycee.org, sujetdebac.fr, sujetsdebac.fr, ilemaths.net, annales2maths.com, scribd.com',
    approche_pedagogique: 'Sujets nationaux métropole / centres étrangers avec problèmes contextualisés et synthèse argumentée'
  },
  cote_ivoire: {
    pays: "Côte d'Ivoire",
    ministere_principal: 'MENETFP / MENA / Direction des Examens et Concours (DECO)',
    examens_nationaux: 'BEPC, Baccalauréat C/D/A/E, CEPE',
    sites_annales_recommandes: 'mendeco.org, epreuvesetcorriges.com, samaschool.sn, lechaya.com, ecole-ci.online, fasoeducation.net, scribd.com',
    approche_pedagogique: 'Approche par Compétences (APC ivoirienne : Situation d’évaluation contextualisée + exercices de restitution/application)'
  },
  senegal: {
    pays: 'Sénégal',
    ministere_principal: "Ministère de l'Éducation nationale (MEN) / Office du Baccalauréat (UCAD)",
    examens_nationaux: 'BFEM, Baccalauréat S1/S2/L1/L2, CFEE',
    sites_annales_recommandes: 'officedubac.sn, education.gouv.sn, samaschool.sn, epreuvesetcorriges.com, lechaya.com, houselewa.com, senrevision.com, scribd.com',
    approche_pedagogique: 'Maîtrise des connaissances, compétences méthodologiques et résolution de problèmes scientifiques structurés'
  },
  maroc: {
    pays: 'Maroc',
    ministere_principal: "Ministère de l'Éducation nationale du Maroc (MEN)",
    examens_nationaux: 'Baccalauréat National & Régional (Sciences Mathématiques A/B, PC, SVT), Brevet collégial',
    sites_annales_recommandes: 'moutamadris.ma, alloschool.com, 9rayti.ma, al3abkari-pro.com, examenbac.com, scribd.com',
    approche_pedagogique: 'Restitution des connaissances + Raisonnement scientifique et communication écrite et graphique'
  },
  gabon: {
    pays: 'Gabon',
    ministere_principal: "Ministère de l'Éducation nationale du Gabon / Direction Générale des Examens et Concours (DGEC)",
    examens_nationaux: 'BEPC, Baccalauréat C/D/B/A',
    sites_annales_recommandes: 'education.gouv.ga, epreuvesetcorriges.com, lechaya.com, sujetexa.com, x-maths-gabon, scribd.com',
    approche_pedagogique: 'Approche par les Compétences (APC) et situations d’intégration nationales'
  },
  togo: {
    pays: 'Togo',
    ministere_principal: 'MEPSTA / Office du Baccalauréat du Togo',
    examens_nationaux: 'BEPC, Probatoire, Baccalauréat II (C/D/A4)',
    sites_annales_recommandes: 'officedubactogo.tg, epreuvesetcorriges.com, allosujets.com, edu.tg, scribd.com',
    approche_pedagogique: 'Approche par Compétences (APC) et épreuves séquentielles harmonisées'
  },
  benin: {
    pays: 'Bénin',
    ministere_principal: "MEMP / MESTFP / Office du Baccalauréat du Bénin (OB)",
    examens_nationaux: 'BEPC, Baccalauréat C/D/A/B',
    sites_annales_recommandes: 'officedubac.bj, educmaster.bj, epreuvesetcorriges.com, samaschool.sn, esoucoulou.com, allosujets.com, scribd.com',
    approche_pedagogique: 'Situations d’évaluation APC (Partie Ressources + Tâche problème complexe)'
  },
  rdc: {
    pays: 'RDC',
    ministere_principal: 'EPST / Inspection Générale EXETAT',
    examens_nationaux: 'EXETAT (Examen d’État), TENAFEP',
    sites_annales_recommandes: 'eduquepsst.cd, minesu.gouv.cd, epreuvesetcorriges.com, lechaya.com, scribd.com',
    approche_pedagogique: 'Items à choix multiples + résolution de situations scientifiques nationales'
  },
  belgique: {
    pays: 'Belgique',
    ministere_principal: 'Fédération Wallonie-Bruxelles / Enseignement.be / CESS',
    examens_nationaux: 'CE1D, CESS (Certificat d’Enseignement Secondaire Supérieur)',
    sites_annales_recommandes: 'enseignement.be, epf.be, ressources-pedagogiques.be',
    approche_pedagogique: 'Évaluation par compétences, analyse documentaire et argumentation rigoureuse'
  },
  suisse: {
    pays: 'Suisse',
    ministere_principal: 'CDIP / Maturité Fédérale & Gymnases cantonaux',
    examens_nationaux: 'Maturité gymnasiale, CFC / Maturité professionnelle',
    sites_annales_recommandes: 'sbfi.admin.ch, edk.ch, crm.ch',
    approche_pedagogique: 'Problèmes synthétiques multi-étapes et rigueur formelle de maturité'
  },
  canada: {
    pays: 'Canada',
    ministere_principal: 'MEQ (Épreuves ministérielles du Québec) / Provincial Ministries of Education',
    examens_nationaux: 'Épreuves uniques ministérielles (4e/5e secondaire), Grade 12 Diploma Exams',
    sites_annales_recommandes: 'alloprof.qc.ca, education.gouv.qc.ca, ontario.ca/education, scribd.com',
    approche_pedagogique: 'Maîtrise conceptuelle, modélisation et résolution de situations-problèmes (Compétences CD1/CD2)'
  },
  burkina_faso: {
    pays: 'Burkina Faso',
    ministere_principal: 'MENAPLN / Office du Baccalauréat du Burkina Faso',
    examens_nationaux: 'CEP, BEPC, Baccalauréat C/D/A, Concours nationaux',
    sites_annales_recommandes: 'fasoeducation.net, epreuvesetcorriges.com, lechaya.com, allosujets.com, scribd.com',
    approche_pedagogique: 'Approche Par les Compétences (APC secondaire) : mobilisation des ressources et résolution de situation-problème'
  },
  mali: {
    pays: 'Mali',
    ministere_principal: 'MEN Mali / Centre National des Examens et Concours de l’Éducation (CNECE)',
    examens_nationaux: 'DEF, Baccalauréat TSE / TSEXP / TLL / TSS, Concours',
    sites_annales_recommandes: 'epreuvesetcorriges.com, lechaya.com, allosujets.com, scribd.com',
    approche_pedagogique: 'Approche Par les Compétences (APC) et résolution analytique structurée'
  },
  guinee: {
    pays: 'Guinée',
    ministere_principal: 'MEPU-A / Service National des Examens et Contrôle Scolaire',
    examens_nationaux: 'CEE, BEPC, Baccalauréat Unique (Sciences Mathématiques, Expérimentales, Sociales)',
    sites_annales_recommandes: 'epreuvesetcorriges.com, allosujets.com, lechaya.com, scribd.com',
    approche_pedagogique: 'Restitution rigoureuse, modélisation scientifique et résolution de problèmes du programme guinéen'
  },
  niger: {
    pays: 'Niger',
    ministere_principal: 'MEN Niger / Office du Baccalauréat et des Examens et Concours (OBECN)',
    examens_nationaux: 'CFEPD, BEPC, Baccalauréat séries C, D, A',
    sites_annales_recommandes: 'epreuvesetcorriges.com, lechaya.com, allosujets.com, scribd.com',
    approche_pedagogique: 'Approche Par les Compétences (APC) et évaluation critériée'
  },
  congo_brazza: {
    pays: 'Congo-Brazzaville',
    ministere_principal: 'MEPPSA / Direction des Examens et Concours',
    examens_nationaux: 'CEPE, BEPC, Baccalauréat C, D, A, Concours nationaux',
    sites_annales_recommandes: 'epreuvesetcorriges.com, lechaya.com, scribd.com',
    approche_pedagogique: 'Approche Par les Compétences (APC) et épreuves structurées par exercices + situation complexe'
  },
  madagascar: {
    pays: 'Madagascar',
    ministere_principal: 'MEN Madagascar / Office du Baccalauréat',
    examens_nationaux: 'CEPE, BEPC, Baccalauréat séries S, C, D, L, OSE',
    sites_annales_recommandes: 'sujetdebac.fr, ilemaths.net, epreuvesetcorriges.com, scribd.com',
    approche_pedagogique: 'Exercices progressifs, démonstrations et problèmes contextualisés'
  },
  tunisie: {
    pays: 'Tunisie',
    ministere_principal: 'Ministère de l’Éducation (Tunisie) / Direction Générale des Examens',
    examens_nationaux: 'Diplôme de fin d’études de l’enseignement de base (9e), Baccalauréat (Maths, Sciences exp., Technique, Éco)',
    sites_annales_recommandes: 'devoir.tn, education.tn, bacweb.tn, ilemaths.net, scribd.com',
    approche_pedagogique: 'Devoirs de synthèse et épreuves nationales avec raisonnement rigoureux et barème détaillé'
  },
  algerie: {
    pays: 'Algérie',
    ministere_principal: 'Ministère de l’Éducation Nationale / ONEC',
    examens_nationaux: 'BEM, Baccalauréat (Mathématiques, Sciences Expérimentales, Technique Mathématique)',
    sites_annales_recommandes: 'onec.dz, ency-education.com, dzexams.com, scribd.com',
    approche_pedagogique: 'Double sujet au choix, démonstrations graduées et rigueur de rédaction scientifique'
  },
  nigeria: {
    pays: 'Nigeria',
    ministere_principal: 'WAEC / NECO / JAMB',
    examens_nationaux: 'WASSCE (WAEC), NECO SSCE, JAMB UTME',
    sites_annales_recommandes: 'waeconline.org.ng, myschool.ng, pass.ng, nigerianinfopedia.com, scribd.com',
    approche_pedagogique: 'Objective MCQ + Structured Theory & Practical Examination (WAEC/JAMB standards)'
  },
  ghana: {
    pays: 'Ghana',
    ministere_principal: 'GES / WAEC Ghana',
    examens_nationaux: 'BECE, WASSCE (WAEC Ghana)',
    sites_annales_recommandes: 'waecgh.org, pasco360.com, ghstudents.com, scribd.com',
    approche_pedagogique: 'Objective Paper 1 + Essay & Practical Paper 2 (WAEC standards)'
  },
  royaume_uni_gce: {
    pays: 'International Anglophone (GCE / IGCSE / A-Level)',
    ministere_principal: 'Cambridge Assessment / Edexcel / AQA / OCR',
    examens_nationaux: 'IGCSE, GCSE, GCE O-Level & A-Level',
    sites_annales_recommandes: 'physicsandmathstutor.com, savemyexams.com, xtremepape.rs, pastpapers.co, scribd.com',
    approche_pedagogique: 'Mark-scheme aligned structured derivations, practical data analysis and extended response'
  }
};

function normCountryKey(rawPays = '') {
  return String(rawPays || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Résout dynamiquement les institutions officielles, examens nationaux et dépôts d'annales pour n'importe quel pays saisi. */
export function resolveCountryExamContext(pays = 'Cameroun') {
  const cleanPays = String(pays || 'Cameroun').trim() || 'Cameroun';
  const norm = normCountryKey(cleanPays);
  if (norm.includes('cameroun') || norm === 'cm' || norm === 'cmr' || norm === 'cameroon') return COUNTRY_EXAM_SYSTEMS.cameroun;
  if (norm === 'france' || norm === 'fr') return COUNTRY_EXAM_SYSTEMS.france;
  if (norm.includes('ivoire') || norm === 'ci') return COUNTRY_EXAM_SYSTEMS.cote_ivoire;
  if (norm.includes('senegal') || norm === 'sn') return COUNTRY_EXAM_SYSTEMS.senegal;
  if (norm.includes('maroc') || norm === 'ma' || norm === 'morocco') return COUNTRY_EXAM_SYSTEMS.maroc;
  if (norm.includes('gabon') || norm === 'ga') return COUNTRY_EXAM_SYSTEMS.gabon;
  if (norm.includes('togo') || norm === 'tg') return COUNTRY_EXAM_SYSTEMS.togo;
  if (norm.includes('benin') || norm === 'bj') return COUNTRY_EXAM_SYSTEMS.benin;
  if (norm === 'rdc' || norm.includes('kinshasa') || norm === 'cd' || norm.includes('democratique')) return COUNTRY_EXAM_SYSTEMS.rdc;
  if (norm.includes('congo') || norm.includes('brazza') || norm === 'cg') return COUNTRY_EXAM_SYSTEMS.congo_brazza;
  if (norm.includes('burkina') || norm === 'bf') return COUNTRY_EXAM_SYSTEMS.burkina_faso;
  if (norm.includes('mali') || norm === 'ml') return COUNTRY_EXAM_SYSTEMS.mali;
  if (norm.includes('guinee') || norm === 'gn') return COUNTRY_EXAM_SYSTEMS.guinee;
  if (norm.includes('niger') && !norm.includes('nigeria')) return COUNTRY_EXAM_SYSTEMS.niger;
  if (norm.includes('madagascar') || norm === 'mg') return COUNTRY_EXAM_SYSTEMS.madagascar;
  if (norm.includes('tunisie') || norm === 'tn') return COUNTRY_EXAM_SYSTEMS.tunisie;
  if (norm.includes('algerie') || norm === 'dz') return COUNTRY_EXAM_SYSTEMS.algerie;
  if (norm.includes('nigeria') || norm === 'ng') return COUNTRY_EXAM_SYSTEMS.nigeria;
  if (norm.includes('ghana') || norm === 'gh') return COUNTRY_EXAM_SYSTEMS.ghana;
  if (norm.includes('uk') || norm.includes('angleterre') || norm.includes('royaume') || norm.includes('gce') || norm.includes('igcse')) return COUNTRY_EXAM_SYSTEMS.royaume_uni_gce;
  if (norm.includes('belg') || norm === 'be') return COUNTRY_EXAM_SYSTEMS.belgique;
  if (norm.includes('suisse') || norm === 'switzerland' || norm === 'ch') return COUNTRY_EXAM_SYSTEMS.suisse;
  if (norm.includes('canada') || norm.includes('quebec') || norm === 'ca') return COUNTRY_EXAM_SYSTEMS.canada;

  return {
    pays: cleanPays,
    ministere_principal: `Ministère de l'Éducation nationale & Office des Examens Officiels (${cleanPays})`,
    examens_nationaux: `Examens nationaux officiels, Baccalauréat / Diplôme de fin d'études secondaires, Brevet et concours (${cleanPays})`,
    sites_annales_recommandes: `epreuvesetcorriges.com, lechaya.com, scribd.com, portails officiels du Ministère de l'Éducation de ${cleanPays}`,
    approche_pedagogique: `Approche Par les Compétences (APC) et standards officiels de ${cleanPays} : restitution des notions, calculs approfondis et situation-problème complexe`
  };
}
