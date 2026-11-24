# Base de Données PostgreSQL v2.0 — Modèle, Migrations et RLS

## 1. Chaîne de migrations

Les migrations sont appliquées séquentiellement dans `backend/migrations/` :

| Ordre | Fichier | Tables cumulées | Rôle |
|---|---|---:|---|
| 1 | `000_create_roles.sql` | 0 | Création des rôles `app_runtime`, `app_worker`, `app_admin` (`NOBYPASSRLS`, non propriétaires). |
| 2 | `001_schema_postgresql_v1.0.sql` | **30** | Schéma initial de référence (identique au fichier fourni). Extensions `pgcrypto`, `citext`, `vector`. |
| 3 | `002_MPD_PostgreSQL_v2.0_migration.sql` | **37** | Migration additive v2.0 de référence (+7 tables : `resource_versions`, `source_blocks`, `resource_chunk_blocks`, `transcript_segments`, `mastery_evidence`, `learning_objective_prerequisites`, `guardian_consents` + RLS/FORCE RLS + grants colonnes). **Non idempotente : ne jamais rejouer deux fois.** |
| 4 | `003_v2_0_1_p0_hardening.sql` | **37 + 1** (`course_invitations`) | Correctif additif documenté (décisions D-21 à D-29) : accès membre sur cours privés sans récursion RLS, colonnes P0 manquantes (`assessment_items.objective_id/source_block_id/difficulty/question_fingerprint`, `processing_jobs.correlation_id`, `user_profiles.age_band`, `learner_mastery.next_review_at`, `message_citations.flagged_incorrect`, `users.deleted_at`), nettoyage double FK `source_blocks.parent_block_id`, suppression index HNSW v1.0 non filtré, trigger `BEFORE DELETE` immuabilité, policies `app_admin` & `usage_ledger` & `audit_events`, grants complets sur le schéma `app` et les tables. |

## 2. Les 7 nouvelles tables du socle v2.0 (30 → 37)

1. `resource_versions` : versions immuables des fichiers (SHA-256, `storage_key`, `extractor_name/version`, `extraction_confidence_avg`, `extraction_warnings`, `published_at`).
2. `source_blocks` : unités canoniques de preuve (paragraphe, titre, tableau, cellule, zone OCR, équation, segment) avec `locator` JSON et `extraction_confidence` (`0..1`, `NULL` = non mesurée).
3. `resource_chunk_blocks` : table d'association N:N matérialisant les offsets exacts (`char_start`, `char_end`) entre `resource_chunks` et `source_blocks`.
4. `transcript_segments` : segments audio/vidéo horodatés avec `speaker_label` non nominatif (`speaker_1`, P1/P2).
5. `mastery_evidence` : journal append-only d'évidences de maîtrise recalculables (`question_fingerprint`, `score_ratio`, `difficulty_weight`, `assistance_factor`, `source_weight`, `occurred_at`, `algorithm_version`, `idempotency_key`).
6. `learning_objective_prerequisites` : DAG des prérequis entre objectifs pédagogiques pour la remédiation.
7. `guardian_consents` : consentements parentaux versionnés (`consent_scope`, `notice_version`, `consent_status`, `verification_method`, `evidence_reference_hash`, `granted_at`, `revoked_at`).

## 3. Embeddings et recherche plein texte

- **FTS** : colonne générée stockée `resource_chunks.search_vector` utilisant `french` pour `language_code LIKE 'fr%'` et `simple` en fallback multilingue.
- **Embeddings P0** : espace `openai:text-embedding-3-small:1536:v1` (`vector(1536)`), index partiel HNSW `idx_chunks_embedding_hnsw_v2` filtré strictement sur cet espace. Les chunks hérités (`legacy-unverified-1536`) sont exclus du retrieval sémantique jusqu'à ré-embedding.
- **Procédure de migration d'espace d'embedding** : créer un nouvel espace/colonne ou partition d'index, ré-embedder de manière asynchrone, mesurer `Recall@5` et latence sur le corpus annoté, basculer par variable de configuration (`EMBEDDING_SPACE_ID`), conserver l'ancien espace en rollback avant suppression.
