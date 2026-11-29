# Architecture MCD, MLD & SQL — Agent Pédagogue (Hybride Graspr AI × Spécifications Locales)

## 1. Positionnement architectural (Graspr AI × Agent Pédagogue)

L'application combine :
- **L'ergonomie d'étude active de Graspr AI** : organisation par *Dossiers / Cahiers (Folders & Notebooks)*, espace d'étude côte-à-côte PDF + Tuteur, menu contextuel au surlignage d'un passage, cartes mémoire à répétition espacée, minuteur de concentration intégré et tableau de maîtrise par notion.
- **La rigueur métier et pédagogique d'Agent Pédagogue** : provenance vérifiée de chaque réponse (`cours`, `connaissance_generale`, `web`, `mixte`), fonction unique `aller_a` avec flèche animée en courbe de Bézier, estimation de progression distinguant `non_evaluee` (< 3 observations) de `en_difficulte` (< 40 %), mode **Composition blanche** à horloge serveur et **Service IA centralisé** (`FournisseurIA` + `journal_ia` + `journal_cout`).

---

## 2. Modèle Conceptuel de Données (MCD — Diagramme Entité-Association)

```mermaid
erDiagram
  UTILISATEUR ||--o{ DOSSIER : "organise"
  DOSSIER ||--o{ CAHIER : "contient"
  DOSSIER ||--o{ COURS : "regroupe"
  CAHIER ||--o{ COURS : "classe"
  COURS ||--o{ NOTION : "decoupe_en"
  COURS ||--o{ MORCEAU : "indexe_en"
  UTILISATEUR ||--o{ PROGRESSION_NOTION : "suit"
  NOTION ||--o{ PROGRESSION_NOTION : "mesure"
  COURS ||--o{ CONVERSATION : "ouvre"
  CONVERSATION ||--o{ MESSAGE : "historise"
  COURS ||--o{ FICHE : "synthetise"
  COURS ||--o{ CARTE : "genere"
  COURS ||--o{ QUIZ : "evalue"
  QUIZ ||--o{ TENTATIVE_QUIZ : "produit"
  UTILISATEUR ||--o{ EPREUVE : "importe"
  EPREUVE ||--o{ COMPOSITION : "chronometre"
  UTILISATEUR ||--o{ ACTIVITE_JOUR : "cumule"
```

---

## 3. Modèle Logique de Données (MLD Relationnel)

- **UTILISATEUR** (`#id`, `prenom`, `telephone`, `pays`, `niveau`, `annee_naissance`, `code_hash`, `formule`, `cree_le`)
- **DOSSIER** (`#id`, `@utilisateur_id`, `@parent_id`, `nom`, `type`)
- **CAHIER** (`#id`, `@utilisateur_id`, `@dossier_id`, `nom`)
- **COURS** (`#id`, `@utilisateur_id`, `@dossier_id`, `@cahier_id`, `titre`, `type_fichier`, `statut`, `chemin_fichier`, `empreinte`, `nb_pages`, `texte_nettoye`, `cree_le`)
- **NOTION** (`#id`, `@cours_id`, `@parent_id`, `titre`, `resume`, `niveau`, `page_debut`, `page_fin`, `debut_char`, `fin_char`)
- **MORCEAU** (`#id`, `@cours_id`, `@notion_id`, `rang`, `page`, `texte`, `embedding`)
- **PROGRESSION_NOTION** (`#id`, `@utilisateur_id`, `@notion_id`, `maitrise`, `nb_observations`, `nb_succes_consecutifs`, `nb_erreurs`, `derniere_revision`, `prochaine_revision`)
- **ACTIVITE_JOUR** (`#id`, `@utilisateur_id`, `jour`, `minutes_etude`, `nb_quiz`, `nb_messages`)
- **CONVERSATION** (`#id`, `@utilisateur_id`, `@cours_id`, `resume`, `cree_le`)
- **MESSAGE** (`#id`, `@conversation_id`, `role`, `texte_reponse`, `provenance`, `citations_json`, `action_interface`, `cree_le`)
- **FICHE** (`#id`, `@utilisateur_id`, `@cours_id`, `@notion_id`, `type_fiche`, `titre`, `contenu_json`, `empreinte_source`)
- **CARTE** (`#id`, `@utilisateur_id`, `@cours_id`, `@notion_id`, `recto`, `verso`, `page_source`, `facilite`, `intervalle_jours`, `prochaine_revision`)
- **QUIZ** (`#id`, `@utilisateur_id`, `@cours_id`, `mode`, `difficulte`, `questions_json`, `cree_le`)
- **TENTATIVE_QUIZ** (`#id`, `@quiz_id`, `@utilisateur_id`, `score`, `duree_s`, `cree_le`)
- **EPREUVE** (`#id`, `@utilisateur_id`, `matiere`, `titre`, `origine`, `url_verifiee`, `empreinte`, `enonce`)
- **COMPOSITION** (`#id`, `@utilisateur_id`, `@epreuve_id`, `statut`, `debut`, `fin_prevue`, `copie_texte`, `correction_json`)
- **JOURNAL_IA** (`#id`, `@utilisateur_id`, `fonction`, `texte_envoye`, `reponse`, `duree_ms`, `erreur`, `cree_le`)
- **JOURNAL_COUT** (`#id`, `@utilisateur_id`, `fonction`, `fournisseur`, `modele`, `tokens_entree`, `tokens_sortie`, `cout_estime`, `duree_ms`, `statut`, `version_prompt`, `cree_le`)

Le script DDL complet se trouve dans `database/schema.sql`.
