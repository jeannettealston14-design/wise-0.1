# État d'Avancement du Projet — Agent Pédagogique Multimodal v2.0

Date de mise à jour : 24 novembre 2026

> Règle stricte de contrôle qualité (§16) :
> - **PASS** : fonctionnalité implémentée ET validée par des tests exécutés avec succès.
> - **PARTIAL** : fonctionnalité implémentée mais validation complète en attente d'infrastructure externe (PostgreSQL 16+ / Docker / PyPI / npm / k6 bloqués ou absents sur ce poste).
> - **FAIL** : fonctionnalité absente ou test en échec.

## Tableau de bord réel des phases

| Phase | Intitulé | État honnête | Preuves exécutées & Reste à valider |
|---|---|---|---|
| **Phase 0** | Audit initial & Cadrage | **PASS** | 6 documents de référence lus et copiés dans `docs/reference/`, 3 diagrammes extraits (`architecture_v2.png`, `lineage_v2.png`, `mcd_v2.png`), 9 anomalies SQL/RLS/CDC documentées (`docs/KNOWN_ISSUES.md`, `docs/DECISIONS.md`). |
| **Phase 1** | Fondation technique | **PARTIAL** | Monorepo complet créé (`apps/web/`, `backend/`, `infrastructure/`, `scripts/`, `tests/`, `docs/`), `docker-compose.yml`, Dockerfiles, `.env.example`, `Makefile`. *Blocage poste local* : `docker` absent et connexion HTTPS sortante vers PyPI/npm réinitialisée par le réseau local (`ConnectionResetError 10054` / timeout TLS). |
| **Phase 2** | Base de données & Sécurité RLS | **PARTIAL** | `000_create_roles.sql`, `001` (30 tables), `002` (37 tables), `003_v2_0_1_p0_hardening.sql` (39 tables, D-21..D-29) écrits ; **16/16 checks statiques SQL/RLS PASS** (`scripts/verify_sql_migrations.py`). *Reste* : exécution réelle sur PostgreSQL 16+ (`pytest backend/tests/test_database_rls.py`, configuré dans CI et Docker). |
| **Phase 3** | Frontend Next.js & Comptes / Cours | **PARTIAL** | 100 % des composants frontend (`AuthView`, `AppShell`, `TutorWorkspace`, `LibraryAndViewer`, `AssessmentsAndMastery`, `TeacherSpace`, `ParentConsentSpace`, `AdminSpace`) + API Identity/Orgs/Courses implémentés ; **18/18 checks statiques frontend + AST backend PASS** ; sécurité scrypt/consentement pays **PASS**. *Reste* : `npm install && npm test && npm run build` sur un hôte avec accès npm. |
| **Phase 4** | Documents, Ingestion, OCR & SourceBlocks | **PARTIAL** | Pipeline asynchrone idempotent (`ingestion/pipeline.py`, `workers/runner.py`), Document Analyst (PDF/DOCX/PPTX/TXT/MD + quarantaine EICAR/VBA + XLSX P1), Vision OCR (seuils 0,85/0,70/<0,70/NULL) et Chunker (`resource_chunk_blocks`) implémentés ; tests stdlib quarantaine/Markdown/OCR/chunking **PASS**. *Reste* : tests binaires `pypdf`/`python-docx`/`python-pptx`/`Pillow` + Tesseract après `pip install`. |
| **Phase 5** | IA, RAG hybride, Citations & SSE | **PARTIAL** | Hybrid Retriever (SQL FTS `french` + pgvector 1536d + RRF + rerank 45/30/15/10), LLM Gateway (OpenAI + `mock-pedagogical-v2` explicite + circuit breaker), Verifier & Safety Critic, Orchestrator & SSE streaming implémentés ; **10/10 scénarios corpus IA + Recall@5 ≥ 90 % + Précision ≥ 95 % + Non-sourcé ≤ 2 % PASS** en exécution locale. *Reste* : exécution intégrée contre pgvector/PostgreSQL 16+. |
| **Phase 6** | Professeur IA, Évaluations & Mastery | **PASS** (moteurs métier) / **PARTIAL** (E2E DB) | Mastery Engine exact (§8.4, 5 états, anti-gonflement, DAG prérequis, remédiation 3 étapes, J+1/J+3/J+7), Pedagogy Tutor (3 modes + socratique) et Assessment Engine (items sourcés, notation déterministe + grille) **100 % PASS** en tests exécutés (`test_core_engines_stdlib.py`, 17/17 OK en 0,40 s). |
| **Phase 7** | Espaces Enseignant, Parent & Admin | **PARTIAL** | Routes API (`courses/analytics`, `guardians/*`, `admin/*`, `billing/quota`, `notifications`) et interfaces Next.js complètes implémentées et vérifiées statiquement (AST + frontend static verifier). *Reste* : tests E2E HTTP avec FastAPI + PostgreSQL 16+. |
| **Phase 8** | Industrialisation, Charge & Recette | **PARTIAL** | Terraform AWS (`eu-west-3`), CI GitHub Actions (`.github/workflows/ci.yml`), runbook incident, alertes Prometheus, scripts de migration/backup/vérification, corpus non confidentiel, scripts k6 (5 000 sessions, 300 req/s, 4 h endurance) et tous les rapports livrés. *Reste* : exécution k6 en staging, test d'intrusion, pilote pédagogique J+7 (≥ 30 apprenants). |

## Synthèse des exécutions réelles sur ce poste (24/11/2026)

- `scripts/verify_sql_migrations.py` : **16/16 PASS**
- `backend/tests/test_core_engines_stdlib.py` : **17/17 PASS** (dont 1 faille SSRF découverte et corrigée avec non-régression)
- `backend/tests/test_multimodal_extensions.py` : **6/6 PASS** (Excel `.xlsx` réel + blocage macro VBA, WAV audio FFmpeg réel, MP4 vidéo H.264/AAC + images-clés JPEG réelles via FFmpeg 8.1.2, Appel vocal live F-025 + citations & fallback)
- `scripts/verify_frontend_static.mjs` : **19/19 PASS** (incluant `LiveVoiceCallModal.tsx`)
- `scripts/benchmark_local_engines.py` : **4/4 PASS** (p95 < 0,20 ms pour Mastery/Chunker/Verifier, 10,7 ms pour embeddings 1536d simulés)
