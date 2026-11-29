-- ============================================================================
-- AGENT PÉDAGOGUE — SCHÉMA SQL RELATIONNEL COMPLET (SQLite / PostgreSQL)
-- Hybride : Rigueur métier Agent Pédagogue + Espace d'étude actif Graspr AI
-- ============================================================================

CREATE TABLE IF NOT EXISTS utilisateur (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prenom VARCHAR(80) NOT NULL,
  telephone VARCHAR(20) NOT NULL UNIQUE,
  pays VARCHAR(8) NOT NULL DEFAULT 'CM',
  niveau VARCHAR(30) NOT NULL,
  annee_naissance INT NOT NULL,
  code_hash VARCHAR(160) NOT NULL,
  formule VARCHAR(20) NOT NULL DEFAULT 'gratuite',
  cree_le TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS dossier (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  parent_id INT NULL REFERENCES dossier(id) ON DELETE CASCADE,
  nom VARCHAR(100) NOT NULL,
  type VARCHAR(10) NOT NULL DEFAULT 'dossier' CHECK (type IN ('dossier', 'cahier'))
);

CREATE TABLE IF NOT EXISTS cahier (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  dossier_id INT NOT NULL REFERENCES dossier(id) ON DELETE CASCADE,
  nom VARCHAR(120) NOT NULL
);

CREATE TABLE IF NOT EXISTS cours (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  dossier_id INT NOT NULL REFERENCES dossier(id) ON DELETE CASCADE,
  cahier_id INT NULL REFERENCES cahier(id) ON DELETE SET NULL,
  titre VARCHAR(200) NOT NULL,
  type_fichier VARCHAR(12) NOT NULL DEFAULT 'pdf',
  statut VARCHAR(20) NOT NULL DEFAULT 'en_cours' CHECK (statut IN ('en_cours', 'pret', 'erreur')),
  chemin_fichier VARCHAR(255) NULL,
  empreinte VARCHAR(64) NOT NULL,
  nb_pages INT NOT NULL DEFAULT 1,
  texte_nettoye TEXT NOT NULL,
  cree_le TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tache_import (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cours_id INT NOT NULL REFERENCES cours(id) ON DELETE CASCADE,
  statut VARCHAR(20) NOT NULL,
  etape VARCHAR(40) NOT NULL,
  progression INT NOT NULL DEFAULT 0,
  erreur TEXT NULL,
  cree_le TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notion (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cours_id INT NOT NULL REFERENCES cours(id) ON DELETE CASCADE,
  parent_id INT NULL REFERENCES notion(id) ON DELETE CASCADE,
  titre VARCHAR(160) NOT NULL,
  resume TEXT NOT NULL,
  niveau INT NOT NULL DEFAULT 1 CHECK (niveau IN (1, 2)),
  page_debut INT NOT NULL DEFAULT 1,
  page_fin INT NOT NULL DEFAULT 1,
  debut_char INT NOT NULL DEFAULT 0,
  fin_char INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS morceau (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cours_id INT NOT NULL REFERENCES cours(id) ON DELETE CASCADE,
  notion_id INT NULL REFERENCES notion(id) ON DELETE SET NULL,
  rang INT NOT NULL,
  page INT NULL,
  texte TEXT NOT NULL,
  embedding TEXT NULL
);

CREATE TABLE IF NOT EXISTS progression_notion (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  notion_id INT NOT NULL REFERENCES notion(id) ON DELETE CASCADE,
  maitrise REAL NOT NULL DEFAULT 0,
  nb_observations INT NOT NULL DEFAULT 0,
  nb_succes_consecutifs INT NOT NULL DEFAULT 0,
  nb_erreurs INT NOT NULL DEFAULT 0,
  derniere_observation TIMESTAMP NULL,
  derniere_revision DATE NULL,
  prochaine_revision DATE NULL,
  UNIQUE (utilisateur_id, notion_id)
);

CREATE TABLE IF NOT EXISTS activite_jour (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  jour DATE NOT NULL,
  minutes_etude INT NOT NULL DEFAULT 0,
  nb_quiz INT NOT NULL DEFAULT 0,
  nb_messages INT NOT NULL DEFAULT 0,
  UNIQUE (utilisateur_id, jour)
);

CREATE TABLE IF NOT EXISTS plan_tache (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  cours_id INT NOT NULL REFERENCES cours(id) ON DELETE CASCADE,
  notion_id INT NOT NULL REFERENCES notion(id) ON DELETE CASCADE,
  jour DATE NOT NULL,
  minutes INT NOT NULL DEFAULT 20,
  titre VARCHAR(200) NOT NULL,
  statut VARCHAR(12) NOT NULL DEFAULT 'a_faire'
);

CREATE TABLE IF NOT EXISTS conversation (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  cours_id INT NOT NULL REFERENCES cours(id) ON DELETE CASCADE,
  resume TEXT NULL,
  cree_le TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS message (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INT NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
  role VARCHAR(12) NOT NULL CHECK (role IN ('eleve', 'tuteur')),
  texte_reponse TEXT NOT NULL,
  provenance VARCHAR(30) NULL,
  citations_json TEXT NULL,
  action_interface VARCHAR(30) NULL,
  cree_le TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS fiche (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  cours_id INT NOT NULL REFERENCES cours(id) ON DELETE CASCADE,
  notion_id INT NULL REFERENCES notion(id) ON DELETE SET NULL,
  type_fiche VARCHAR(20) NOT NULL DEFAULT 'resume',
  titre VARCHAR(200) NOT NULL,
  contenu_json TEXT NOT NULL,
  empreinte_source VARCHAR(64) NULL,
  cree_le TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS carte (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  cours_id INT NOT NULL REFERENCES cours(id) ON DELETE CASCADE,
  notion_id INT NULL REFERENCES notion(id) ON DELETE SET NULL,
  recto TEXT NOT NULL,
  verso TEXT NOT NULL,
  page_source INT NULL,
  facilite REAL NOT NULL DEFAULT 2.5,
  intervalle_jours INT NOT NULL DEFAULT 0,
  prochaine_revision DATE NULL
);

CREATE TABLE IF NOT EXISTS quiz (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  cours_id INT NOT NULL REFERENCES cours(id) ON DELETE CASCADE,
  mode VARCHAR(16) NOT NULL DEFAULT 'entrainement',
  difficulte VARCHAR(16) NOT NULL DEFAULT 'mixte',
  questions_json TEXT NOT NULL,
  cree_le TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tentative_quiz (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quiz_id INT NOT NULL REFERENCES quiz(id) ON DELETE CASCADE,
  utilisateur_id INT NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  score REAL NOT NULL,
  duree_s INT NOT NULL,
  cree_le TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS epreuve (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  matiere VARCHAR(100) NOT NULL,
  titre VARCHAR(200) NOT NULL,
  origine VARCHAR(20) NOT NULL DEFAULT 'sujet_eleve',
  url_verifiee BOOLEAN NOT NULL DEFAULT 0,
  empreinte VARCHAR(64) NULL,
  enonce TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS composition (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NOT NULL REFERENCES utilisateur(id) ON DELETE CASCADE,
  epreuve_id INT NOT NULL REFERENCES epreuve(id) ON DELETE CASCADE,
  statut VARCHAR(20) NOT NULL DEFAULT 'preparation',
  debut TIMESTAMP NULL,
  fin_prevue TIMESTAMP NULL,
  copie_texte TEXT NULL,
  correction_json TEXT NULL
);

CREATE TABLE IF NOT EXISTS journal_ia (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NULL,
  fonction VARCHAR(40) NOT NULL,
  texte_envoye TEXT NULL,
  reponse TEXT NULL,
  duree_ms INT NOT NULL,
  erreur TEXT NULL,
  cree_le TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS journal_cout (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INT NULL,
  fonction VARCHAR(40) NOT NULL,
  fournisseur VARCHAR(30) NOT NULL,
  modele VARCHAR(60) NOT NULL,
  tokens_entree INT NOT NULL DEFAULT 0,
  tokens_sortie INT NOT NULL DEFAULT 0,
  cout_estime REAL NOT NULL DEFAULT 0,
  duree_ms INT NOT NULL DEFAULT 0,
  statut VARCHAR(20) NOT NULL,
  version_prompt VARCHAR(20) NOT NULL,
  cree_le TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
