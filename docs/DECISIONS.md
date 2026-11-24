# Registre des Décisions d'Architecture et Corrections — v2.0

Ce document reprend les décisions actées (D-01 à D-20) du cahier des charges v2.0 ainsi que les décisions techniques complémentaires (D-21+) prises lors de l'audit initial (Phase 0) pour corriger les incohérences identifiées entre les spécifications et les scripts SQL.

## 1. Décisions issues du Cahier des Charges v2.0 (D-01 à D-20)

| ID | Domaine | Décision actée | Justification synthétique |
|---|---|---|---|
| D-01 | Produit | Tuteur ancré dans le support et la progression mesurée | Évite le piège du chatbot généraliste sans continuité pédagogique. |
| D-02 | Concurrence | Moat = provenance versionnée + boucle de mastery | Aucune exclusivité artificielle face à NotebookLM, Penseum ou Khanmigo. |
| D-03 | XLSX | Hors P0 ; lecture structurée en P1 (sauf arbitrage utilisateur) | Formules/graphiques complexes exposent à des erreurs silencieuses. |
| D-04 | Image/OCR | P0 limité aux images statiques, PDF scannés et texte imprimé | Manuscrit avancé trop variable sans validation dédiée (P1). |
| D-05 | Audio/Vidéo | Audio P1 avec diarisation ; Vidéo P2 (sauf arbitrage utilisateur) | Coûts de calcul/stockage et tests de qualité distincts. |
| D-06 | URL | P0 exclu ; P1 téléchargement HTTPS direct anti-SSRF | Aucun scraping général ni iframe canonique. |
| D-07 | Voix temps réel | P2 (`F-025`, ex-`F-036`) sauf arbitrage utilisateur | Exige une boucle temps réel et une modération audio continue. |
| D-08 | Versionnement | Table `resource_versions` immuable + `current_version_id` | Préserve la validité historique des citations après mise à jour. |
| D-09 | Confiance | `source_blocks.extraction_confidence` + seuils 0,85 / 0,70 | Décision d'usage prise au niveau du bloc, pas de la moyenne globale. |
| D-10 | SourceBlock | `source_blocks` + `resource_chunk_blocks` (offsets exacts) | Relie chaque chunk de recherche à sa preuve localisable. |
| D-11 | Diarisation | `transcript_segments.speaker_label` non nominatif (P1) | Un segment audio temporel peut contenir plusieurs locuteurs. |
| D-12 | RLS | `SET LOCAL app.user_id` / `app.org_id` + `ENABLE` & `FORCE RLS` | Cloisonnement multi-tenant au niveau PostgreSQL, deny-by-default. |
| D-13 | Recherche FTS | `regconfig 'french'` pour `fr*`, fallback `'simple'` | Normalisation morphologique française pour le marché de lancement. |
| D-14 | Embedding | 1536 dims (`text-embedding-3-small`), espaces isolés | Dans la limite HNSW 2000 dims de pgvector ; pas de mélange d'espaces. |
| D-15 | Diagnostic | `assessment_kind = 'diagnostic'` conservé, poids 0,50 | Positionnement initial non certificatif pour le plan de révision. |
| D-16 | Mastery | Formule pondérée `mastery-v2.0` + 5 états + empreinte question | Évite le 100 % artificiel et le gonflement par répétition du même item. |
| D-17 | Architecture | Monolithe modulaire FastAPI + workers séparés | Réduit le coût d'exploitation au MVP (pas de 9 microservices ni K8s). |
| D-18 | Capacité | 5 000 sessions connectées ; 100 générations IA nominales (200 burst) | Distingue sessions web actives et concurrence LLM réelle. |
| D-19 | Recette produit | Gain moyen ΔScore J+7 ≥ +12 pts sur ≥ 30 apprenants (pilote) | Mesure la rétention réelle plutôt que la simple satisfaction. |
| D-20 | Hébergement | AWS Paris (`eu-west-3`), multi-AZ, ECS Fargate, RDS, Redis, SQS, S3 | Base sécurisée et reproductible localement via Docker. |

## 2. Décisions d'ingénierie issues de l'audit Phase 0 (D-21 à D-29)

Chaque correction ci-dessous fait l'objet d'une migration additive dédiée (`003_v2_0_1_p0_hardening.sql`) appliquée **après** `schema_postgresql_v1.0.sql` (30 tables) et `MPD_PostgreSQL_v2.0_migration.sql` (37 tables), sans jamais modifier les scripts de référence fournis ni désactiver RLS.

| ID | Problème détecté lors de l'audit | Décision technique retenue |
|---|---|---|
| D-21 | `courses_shared_read` exclut les apprenants inscrits via `course_memberships` sur un cours privé (bloque F-003 pour un enseignant indépendant). | Ajouter une fonction `SECURITY DEFINER` bornée `app.is_course_member(uuid)` et l'intégrer dans `courses_shared_read` afin d'autoriser les membres inscrits sans récursion RLS et sans rendre le cours public. |
| D-22 | `REVOKE ALL` sur `assessments/items/choices` bloque la création/publication de quiz par l'enseignant via `app_runtime`, rendant mortes les policies `created_by`. | Conserver la protection stricte d'`app_runtime` (jamais de `SELECT` sur `is_correct`, `explanation`, `rubric`, `awarded_points`, `feedback`) et router la création/publication/correction d'évaluations par un service serveur dédié utilisant le rôle `app_worker` après vérification RBAC stricte de propriété du cours. |
| D-23 | `app_admin` n'a aucune policy `SELECT` sur `courses` (bloque l'inscription via `course_memberships_admin_write`) et aucun rôle ne peut passer `learner_guardians` de `pending` à `active`. | Ajouter les policies `app_admin` auditées sur `courses` (lecture contrôle), `learner_guardians` (activation), `guardian_consents` (validation vérifiée), `users`, `organizations` et `audit_events` ; interdire à `app_runtime` de s'auto-accorder un consentement `granted`. |
| D-24 | `assessment_items` ne porte ni `objective_id`, ni `difficulty`, ni `source_block_id`, ni `resource_version_id`, ni `question_fingerprint` (requis par F-013 et le moteur Mastery). | Ajouter ces colonnes sur `assessment_items` et `source_resource_version_id` sur `assessments` dans `003_v2_0_1_p0_hardening.sql`, avec contrainte garantissant qu'un item publié est rattaché à une source vérifiable. |
| D-25 | Colonnes P0 manquantes pour F-003 (codes d'invitation), F-009 (signalement citation), F-017 (tranche d'âge mineur), 8.5 (rappels J+1/J+3/J+7), 11.5 (`processing_jobs.correlation_id`), 12.5 (`deleted_at`). | Ajouter ces colonnes dans `003_v2_0_1_p0_hardening.sql` et une table opérationnelle `course_invitations` (documentée distinctement du socle 37 tables v2.0) + `review_schedules` (ou colonnes dédiées sur `learner_mastery`) pour le suivi J+1/J+3/J+7. |
| D-26 | `source_blocks.parent_block_id` comporte deux FK contradictoires (`ON DELETE SET NULL` vs `ON DELETE CASCADE`) ; `idx_chunks_embedding_hnsw` v1.0 non filtré coexiste avec l'index v2. | Supprimer la FK simple redondante `source_blocks_parent_block_id_fkey` et supprimer l'index HNSW non filtré v1.0 `idx_chunks_embedding_hnsw` pour éviter tout mélange d'espaces d'embedding. |
| D-27 | `usage_ledger` interdit `INSERT` à `app_runtime` (empêche la journalisation F-020 des appels SSE synchrones) et `audit_events_actor_read` expose les journaux d'audit aux utilisateurs standards (contraire au CDC p. 19). | Autoriser `app_runtime` en `INSERT` uniquement sur `usage_ledger` pour `user_id = app.current_user_id()` (ou via worker asynchrone), et restreindre `SELECT` sur `audit_events` au seul rôle `app_admin`. |
| D-28 | `mastery_evidence.evidence_source` contient `'tutor_guided'` absent du tableau des poids `s_i` de la section 8.4 du CDC. | Définir explicitement `tutor_guided = 0.70` (entre diagnostic `0.50` et quiz `0.80`) dans le moteur `mastery-v2.0`, et aligner `algorithm_version = 'mastery-v2.0'`. |
| D-29 | `trg_resource_version_immutable` protège `UPDATE` mais pas `DELETE` sur une version publiée. | Ajouter un trigger `BEFORE DELETE` bloquant la suppression directe d'une `resource_version` publiée référencée par des citations. |
| D-30 | Arbitrage utilisateur (24/11/2026) : activation immédiate d'Excel (`.xlsx`), de l'audio/vidéo horodatée et de l'appel vocal live (`F-021`, `F-022`, `F-024`, `F-025`) en complément du socle P0. | Activer ces 4 capacités derrière des drapeaux configurables (`ENABLE_P1_XLSX`, `ENABLE_P1_AUDIO`, `ENABLE_P2_VIDEO`, `ENABLE_P2_LIVE_VOICE`) tout en maintenant strictement toutes les garanties P0 : zéro macro Excel + signalement formules non recalculées, `speaker_label` technique non nominatif, extraction réelle d'images-clés FFmpeg + minutages, et appel vocal live sur `gemini-3.8-live` (outils RAG `NON_BLOCKING`) avec repli vocal navigateur explicitement identifié `mock-live-voice-v2` sans clé API. |
