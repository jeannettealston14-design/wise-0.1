# Rapport Final de Recette — Agent Pédagogique Multimodal v2.0

Date : 24 novembre 2026

> **Verdict global honnête (CDC §18)** : Le dépôt logiciel complet v2.0 est **construit, cohérent et vérifié sur l'ensemble de ses moteurs métier déterministes, règles de sécurité applicatives, corpus IA (10 scénarios) et invariants SQL/RLS statiques (51/51 vérifications locales PASS)**. Il reste toutefois au statut **CANDIDAT PRÉ-STAGING (PARTIAL)** et **ne peut pas être déclaré prêt pour la production** tant que les 4 gates d'exécution terrain/infrastructure (PostgreSQL 16+ réel, build/test Next.js avec registre npm, campagne k6 5 000 sessions et pilote J+7 ≥ 30 apprenants) n'ont pas été exécutés sur un environnement disposant de Docker/PostgreSQL et d'un accès réseau aux registres de paquets.

## Matrice de traçabilité des exigences (F-001 à F-025)

| ID | Prio | Exigence | Implémentation | Preuve de test | État honnête |
|---|---|---|---|---|---|
| F-001 | P0 | Compte & vérification email | `identity/routes.py`, `identity/deps.py`, `AuthView.tsx` | `test_password_scrypt_and_minor_consent_by_country` + `test_api_e2e.py` | **PARTIAL** (unit PASS, E2E DB à jouer) |
| F-002 | P0 | Rôles apprenant, enseignant, parent, admin | `identity/deps.py` (`require_roles`), `AppShell.tsx`, `003` RLS | AST + frontend static + `apps/web/tests/app.test.tsx` | **PARTIAL** (E2E DB à jouer) |
| F-003 | P0 | Cours, objectifs & codes d'invitation expirants | `courses/routes.py`, `003` (`course_invitations`, `app.is_course_member`) | `verify_sql_migrations.py` PASS + `test_api_e2e.py` | **PARTIAL** (E2E DB à jouer) |
| F-004 | P0 | Import PDF, DOCX, PPTX, TXT/MD, image (MIME réel) | `document_analyst/extractor.py`, `resources/routes.py` | `test_quarantine_blocks_eicar_macros_and_xlsx_p0` **PASS** | **PARTIAL** (MD/MIME/quarantaine PASS ; PDF/DOCX/PPTX après `pip install`) |
| F-005 | P0 | Versionnement immuable des ressources | `002` + `003` triggers UPDATE/DELETE, `resources/routes.py`, `core/storage.py` | `verify_sql_migrations.py` + `test_private_storage_immutability_and_traversal_block` **PASS** | **PARTIAL** (triggers PG16 à rejouer) |
| F-006 | P0 | Extraction pages, titres, tableaux simples, OCR imprimé | `document_analyst/extractor.py`, `vision_ocr/ocr_engine.py` | `test_markdown_extraction_sourceblocks_and_chunk_offsets`, `test_ocr_confidence_policy_thresholds` **PASS** | **PARTIAL** (Tesseract en Docker) |
| F-007 | P0 | Matérialisation `SourceBlock` & `resource_chunk_blocks` | `retrieval/chunker.py`, `ingestion/pipeline.py`, `002` | `test_markdown_extraction_sourceblocks_and_chunk_offsets` **PASS** | **PARTIAL** (DB persistence à jouer) |
| F-008 | P0 | Retrieval hybride FTS `french` + pgvector + RRF | `retrieval/retriever.py`, `retrieval/embeddings.py` | `test_quantitative_corpus_benchmark_thresholds` (**Recall@5 = 100 % ≥ 90 %**) **PASS** | **PARTIAL** (pgvector SQL en CI/Docker) |
| F-009 | P0 | Citations page/diapo, version exacte & signalement | `verifier/critic.py`, `tutor/routes.py`, `TutorWorkspace.tsx` | `test_quantitative_corpus_benchmark_thresholds` (**Précision = 100 % ≥ 95 %**) **PASS** | **PARTIAL** (E2E DB à jouer) |
| F-010 | P0 | Refus / nuance hors corpus (≤ 2 % non sourcé) | `verifier/critic.py` (`HONEST_FALLBACK_MESSAGE`) | `test_quantitative_corpus_benchmark_thresholds` (**0 % ≤ 2 %**) **PASS** | **PASS** (moteur vérifié) |
| F-011 | P0 | Explication adaptée au niveau (`Explique-moi`) | `tutor/pedagogy.py`, `tutor/llm_gateway.py` | `test_all_10_scenarios_and_metrics` **PASS** (mode simulé explicite) | **PARTIAL** (revue humaine enseignants requise) |
| F-012 | P0 | Dialogue socratique 1 question/tour + bascule directe | `tutor/pedagogy.py`, `orchestrator/router.py`, `TutorWorkspace.tsx` | `test_socratic_dialogue_rules_and_direct_switch` **PASS** | **PASS** (règles vérifiées) |
| F-013 | P0 | Génération diagnostic/quiz sourcé sans item sans source | `assessment/engine.py`, `assessment/routes.py`, `003` | `test_grounded_assessment_generation_and_grading` **PASS** | **PARTIAL** (E2E DB à jouer) |
| F-014 | P0 | Correction formative (déterministe + grille critères) | `assessment/engine.py`, `assessment/routes.py` | `test_grounded_assessment_generation_and_grading` **PASS** | **PASS** (moteur vérifié) |
| F-015 | P0 | Calcul Mastery déterministe recalculable (`mastery-v2.0`) | `mastery/engine.py`, `assessment/routes.py`, `mastery/routes.py` | `TestMasteryEngineV2` (3 suites) **PASS** | **PASS** (formule & 5 états vérifiés) |
| F-016 | P0 | Remédiation ciblée 3 étapes + prérequis + J+1/J+3/J+7 | `mastery/engine.py`, `mastery/routes.py`, `AssessmentsAndMastery.tsx` | `test_to_review_and_in_progress_and_prerequisite_remediation` **PASS** | **PASS** (moteur vérifié) |
| F-017 | P0 | Consentement parental mineur bloquant par pays | `core/security.py`, `orchestrator/router.py`, `identity/routes.py`, `003` | `test_password_scrypt_and_minor_consent_by_country` **PASS** + `003` | **PARTIAL** (E2E DB à jouer) |
| F-018 | P0 | Cloisonnement RLS multi-utilisateurs & multi-orgs | `000`..`003`, `core/db.py`, `test_database_rls.py` | `verify_sql_migrations.py` (**16/16 PASS**) | **PARTIAL** (exécution PG16+ obligatoire avant prod) |
| F-019 | P0 | État des traitements asynchrones & reprise | `ingestion/pipeline.py`, `workers/runner.py`, `resources/routes.py` | AST + `003` (`processing_jobs.progress_pct/correlation_id/dead_lettered_at`) | **PARTIAL** (worker live en Docker) |
| F-020 | P0 | Traçabilité consommation, latence, erreurs & coûts | `orchestrator/router.py`, `audit/routes.py`, `core/observability.py` | `test_metrics_percentiles_and_invite_code` **PASS** + `usage_ledger` | **PARTIAL** (E2E DB à jouer) |
| F-021 | P1 (Activé D-30) | Importer un fichier XLSX en lecture structurée sans macros | `document_analyst/extractor.py` (`_extract_xlsx_p1` stdlib OOXML), `LibraryAndViewer.tsx` | `TestExcelStructuredIngestionF021` (2 tests : feuilles, références A1, formules non recalculées, blocage macro VBA) **PASS** | **PASS** (moteur vérifié ; persistance DB en CI/Docker) |
| F-022 | P1 (Activé D-30) | Transcrire un fichier audio et conserver `speaker_label` | `audio_video/processor.py`, `ingestion/pipeline.py`, `resources/routes.py` (`/transcript`) | `test_real_audio_ffmpeg_ingestion_and_diarized_segments` (WAV réel généré & analysé via FFmpeg 8.1.2) **PASS** | **PARTIAL** (FFmpeg/segments PASS ; ASR externe nécessite clé API) |
| F-023 | P1 | Téléchargement HTTPS direct anti-SSRF OWASP | `audio_video/contracts.py` (`validate_safe_https_url`) | `test_ssrf_blocks_private_loopback_metadata_and_http` **PASS** | **P1 — Reporté (D-06)** |
| F-024 | P2 (Activé D-30) | Analyser une vidéo avec sources horodatées et images-clés | `audio_video/processor.py` (`extract_video_resource`), `ingestion/pipeline.py`, `LibraryAndViewer.tsx` | `test_real_video_ffmpeg_extracts_timestamped_keyframes_and_transcript` (MP4 réel H.264/AAC + extraction réelle d'images-clés JPEG horodatées via FFmpeg 8.1.2) **PASS** | **PARTIAL** (FFmpeg/keyframes PASS ; persistance DB & ASR externe en staging) |
| F-025 | P2 (Activé D-30) | Tutorat vocal bidirectionnel temps réel (appel live) | `live_voice/service.py`, `live_voice/routes.py` (`gemini-3.8-live` WS + RAG `NON_BLOCKING` + fallback vocal navigateur), `LiveVoiceCallModal.tsx` | `TestLiveVoiceTutorF025` (2 tests : contrat PCM 16/24 kHz, outil `NON_BLOCKING`, tours sourcés, bascule socratique→direct, refus hors corpus) **PASS** | **PARTIAL** (logique & contrat PASS ; latence audio réelle `gemini-3.8-live` à valider en pilote avec `GEMINI_API_KEY`) |

## État des 4 Gates obligatoires de mise en production (CDC §15.4)

1. **Qualité citations (≥ 95 %), Recall@5 (≥ 90 %), fallback (≤ 2 %)** : **PASS** sur corpus local contrôlé (`100 % / 100 % / 0 %` avec fournisseur simulé `mock-pedagogical-v2`) ; à re-calibrer avec le fournisseur LLM retenu et annotations d'enseignants.
2. **Séparation RLS PostgreSQL 16+** : **PARTIAL** (16/16 invariants statiques vérifiés ; `pytest backend/tests/test_database_rls.py` prêt pour exécution sur PostgreSQL 16+ réel).
3. **Test de charge 5 000 sessions + endurance 4 h** : **PARTIAL** (scripts `k6` prêts dans `tests/load/`, non encore exécutés sur ce poste).
4. **Pilote pédagogique ΔScore J+7 ≥ +12 pts sur ≥ 30 apprenants** : **NON DÉMARRÉ** (validation terrain post-déploiement pilote, jamais revendiquée à l'avance).
