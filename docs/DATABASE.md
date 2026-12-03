# Base de Données PostgreSQL v2.5.1 — Modèle, Migrations et RLS

Date de mise à jour : **03 décembre 2026**  
Socle vérifié sur PostgreSQL 16 (PGlite) via `scripts/migrate_python.py` et `scripts/verify_sql_migrations.py` (**40/40 contrôles PASS**).

## 1. Chaîne de migrations (`000` → `008`)

Les migrations sont appliquées séquentiellement dans `backend/migrations/` :

| Ordre | Fichier | Tables `public` cumulées | Rôle |
|---|---|---:|---|
| 1 | `000_create_roles.sql` | 0 | Création des rôles `app_runtime`, `app_worker`, `app_admin` (`NOBYPASSRLS`, non propriétaires). |
| 2 | `001_schema_postgresql_v1.0.sql` | **30** | Schéma initial de référence. Extensions `pgcrypto`, `citext`, `vector`. |
| 3 | `002_MPD_PostgreSQL_v2.0_migration.sql` | **37** | Migration additive v2.0 (+7 tables : `resource_versions`, `source_blocks`, `resource_chunk_blocks`, `transcript_segments`, `mastery_evidence`, `learning_objective_prerequisites`, `guardian_consents` + RLS/FORCE RLS + grants colonnes). **Non idempotente : ne jamais rejouer deux fois.** |
| 4 | `003_v2_0_1_p0_hardening.sql` | **39** | Correctif additif P0 (+2 tables : `course_invitations`, `user_refresh_tokens`) : `app.is_course_member`, colonnes P0 manquantes, suppression double FK `source_blocks.parent_block_id`, trigger `BEFORE DELETE` immuabilité, policies `app_admin`, `usage_ledger` & `audit_events`. |
| 5 | `004_v2_1_security_hardening.sql` | **39** | Durcissement sécurité v2.1 : colonnes et index de verrouillage brute-force (`failed_login_attempts`, `locked_until`), réutilisation refresh token, preuve confirmation lien parental (`F-017`). |
| 6 | `005_v2_2_convergence_and_rls_hardening.sql` | **45** | Convergence Lot B (+6 tables `public` : `exam_compositions`, `composition_submission_pages`, `learner_error_entries`, `fsrs_flashcards`, `study_schedule_slots`, `semantic_cache`, plus `app.schema_migrations` dans le schéma `app`). |
| 7 | `006_v2_4_lot_c_sheets_exams_diagrams.sql` | **48** | Lot C (+3 tables : `study_sheets`, `exam_bank_papers`, `exam_bank_questions` avec masquage des corrigés à `app_runtime`). |
| 8 | `007_v2_5_lot_d_cognitive_sessions.sql` | **49** | Lot D (+1 table : `active_recall_sessions` pour l'atelier Feynman / *Active Recall* sous RLS). |
| 9 | `008_v2_5_1_iso_hardening.sql` | **49** | Durcissement ISO v2.5.1 : RLS `COALESCE(app.current_org_id(), app.current_user_id())` sur 6 tables, `UPDATE` `app_runtime` restreint par colonnes sur `exam_compositions`, `exam_bank_papers_write` scopé org, index `paper_id`/`created_by`, `GRANT DELETE` & policies RGPD pour `app_worker` sur **13 tables**, et assertion bloquante **49 tables `public` + 100 % `ENABLE + FORCE ROW LEVEL SECURITY`**. |

## 2. Inventaire synthétique des couches de données (49 tables `public`)

- **Socle v1.0 & v2.0 (37 tables)** : identité, organisations, cours/modules/objectifs/prérequis, ressources immuables (`resource_versions`, `source_blocks`, `resource_chunk_blocks`, `transcript_segments`), tuteur/messages/citations, évaluations/tentatives, `mastery_evidence`, `learner_mastery`, `guardian_consents`, `usage_ledger`, `audit_events`.
- **Hardening P0 & v2.1 (`003`–`004`, +2 tables → 39)** : `course_invitations`, `user_refresh_tokens`.
- **Lot B (`005`, +6 tables → 45)** : `exam_compositions`, `composition_submission_pages`, `learner_error_entries`, `fsrs_flashcards`, `study_schedule_slots`, `semantic_cache`.
- **Lot C (`006`, +3 tables → 48)** : `study_sheets`, `exam_bank_papers`, `exam_bank_questions`.
- **Lot D (`007`–`008`, +1 table → 49)** : `active_recall_sessions` + durcissement multi-tenant & purge RGPD `app_worker` sur **13 tables** (`conversations`, `notifications`, `assessment_attempts`, `mastery_evidence`, `learner_mastery`, `subscriptions`, `composition_submission_pages`, `exam_compositions`, `learner_error_entries`, `fsrs_flashcards`, `study_schedule_slots`, `study_sheets`, `active_recall_sessions`).

## 3. Embeddings et recherche plein texte

- **FTS** : colonne générée stockée `resource_chunks.search_vector` utilisant `french` pour `language_code LIKE 'fr%'` et `simple` en fallback multilingue (avec normalisation des accents et repli `OR`).
- **Embeddings** : vecteur 1536 dimensions (`openai:text-embedding-3-small:1536:v1` ou `gemini-embedding-001` normalisé 1536d), index partiel HNSW `idx_chunks_embedding_hnsw_v2` filtré strictement sur cet espace. Les chunks hérités (`legacy-unverified-1536`) restent exclus du retrieval sémantique jusqu'à ré-embedding.
- **Ingestion hors transaction** : le calcul des embeddings est exécuté par lots de 100 **en dehors** des transactions PostgreSQL afin d'éviter le maintien de verrous pendant les appels réseau.
- **Procédure de migration d'espace d'embedding** : créer un nouvel espace/index, ré-embedder de manière asynchrone, mesurer `Recall@5` et latence sur le corpus annoté, basculer par `EMBEDDING_SPACE_ID`, conserver l'ancien espace en rollback avant suppression.
