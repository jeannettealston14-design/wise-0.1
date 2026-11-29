// Référentiel Officiel des Prototypes d'Évaluations Séquentielles & Examens (MINEDUB & MINESEC — Approche Par les Compétences APC)
// Sert de matrice structurelle pour générer dynamiquement des compositions et micro-évaluations à partir de n'importe quel PDF importé.

export const MINISTRY_EXAM_PROTOTYPES = [
  {
    id: 'proto_micro_comprehension',
    ministere: 'Évaluation Formative Rapide',
    cycle: 'Tous niveaux (Primaire, Secondaire, Supérieur, Hors-canevas)',
    code_officiel: 'DIAG-PDF-15M',
    titre: 'Contrôle rapide de compréhension du chapitre (5 questions ciblées)',
    duree_recommandee_min: 20,
    structure_officielle: [
      { partie: 'Questions de compréhension directe (8 pts)', detail: '2 questions vérifiant le sens profond des définitions et mécanismes du chapitre avec tes propres mots.' },
      { partie: 'Application & Relation clé (6 pts)', detail: '2 cas courts testant l’utilisation correcte des lois, règles ou relations du document.' },
      { partie: 'Détection d’erreur & Esprit critique (6 pts)', detail: '1 affirmation piège à analyser et corriger en citant le passage exact du PDF.' }
    ]
  },
  {
    id: 'proto_minesec_sequence_apc',
    ministere: 'MINESEC (Enseignements Secondaires)',
    cycle: ' Secondaire ESG / ESTP — Évaluation Séquentielle Harmonisée (Séquences 1 à 6)',
    code_officiel: 'MINESEC-APC-SEQ',
    titre: 'Épreuve Séquentielle Type APC (Ressources + Situation-Problème)',
    duree_recommandee_min: 120,
    structure_officielle: [
      { partie: 'PARTIE A : ÉVALUATION DES RESSOURCES (10 points)', detail: 'Exercice 1 : Restitution raisonnée des savoirs essentiels (4 pts) • Exercice 2 : Application directe des savoir-faire et formules du cours (6 pts).' },
      { partie: 'PARTIE B : ÉVALUATION DES COMPÉTENCES (9 points)', detail: 'Situation-problème contextualisée ancrée dans le réel avec support documentaire/schéma et 3 tâches indépendantes équivalentes (3 × 3 pts) mobilisant les chapitres étudiés.' },
      { partie: 'PRÉSENTATION & RIGUEUR (1 point)', detail: 'Clarté de la démarche, schémas orientés, respect des unités SI et expression.' }
    ]
  },
  {
    id: 'proto_minesec_examen_obc',
    ministere: 'MINESEC / OBC (BEPC, Probatoire, Baccalauréat C, D, E, TI, A)',
    cycle: 'Examen Officiel National — Session Complète',
    code_officiel: 'MINESEC-OBC-4H',
    titre: 'Examen Blanc Officiel Complet (Structure OBC / Baccalauréat)',
    duree_recommandee_min: 180,
    structure_officielle: [
      { partie: 'PARTIE I : ÉVALUATION DES RESSOURCES (12 points)', detail: 'Exercice 1 (4 pts) : Lois fondamentales et analyse théorique • Exercice 2 (4 pts) : Étude expérimentale ou graphique • Exercice 3 (4 pts) : Problème d’application multi-notions.' },
      { partie: 'PARTIE II : ÉVALUATION DES COMPÉTENCES (8 points)', detail: 'Situation d’intégration complexe à caractère scientifique ou technique exigeant prise d’initiative, modélisation et jugement critique en 2 ou 3 tâches.' }
    ]
  },
  {
    id: 'proto_minedub_cep_apc',
    ministere: 'MINEDUB (Éducation de Base)',
    cycle: 'Primaire & CEP — Évaluation Mensuelle / Séquentielle par Compétences',
    code_officiel: 'MINEDUB-CEP-APC',
    titre: 'Prototype MINEDUB — Savoirs de base & Situation d’Intégration (CEP)',
    duree_recommandee_min: 60,
    structure_officielle: [
      { partie: 'VOLET 1 : RESSOURCES & SAVOIR-FAIRE DE BASE (10 points)', detail: 'Questions courtes, simples et progressives vérifiant chaque notion essentielle de la leçon.' },
      { partie: 'VOLET 2 : SITUATION D’INTÉGRATION CONCRÈTE (10 points)', detail: 'Petite histoire de la vie quotidienne de l’enfant suivie de 2 ou 3 consignes guidées évaluées selon les critères minimaux (pertinence, exactitude, cohérence).' }
    ]
  },
  {
    id: 'proto_universite_hors_canevas',
    ministere: 'Enseignement Supérieur & Domaines Libres Hors-Canevas',
    cycle: 'Université, Concours, Formation Professionnelle & Auto-apprentissage',
    code_officiel: 'UNIV-SYNTHESE',
    titre: 'Évaluation Analytique & Étude de Cas Approfondie (Tout document)',
    duree_recommandee_min: 120,
    structure_officielle: [
      { partie: '1. Maîtrise Conceptuelle & Modélisation (8 points)', detail: 'Analyse critique des concepts clés du document et démonstration/justification des mécanismes.' },
      { partie: '2. Étude de Cas Inédite & Transfert (12 points)', detail: 'Résolution d’un cas réel complexe combinant le document importé et l’état de l’art du domaine.' }
    ]
  }
];
