# Architecture Technique et Fonctionnelle — Agent Pédagogique Multimodal v2.5.1

Date de mise à jour : **03 décembre 2026**  
Branche : `feat/wise-design-v3`

## 1. Principes directeurs

- **Application unifiée FastAPI + Next.js (`apps/web`)** : le monolithe modulaire FastAPI (`backend/app/main.py` + `backend/app/extensions.py`) et le frontend Next.js 15 (`apps/web/app/page.tsx`) forment l'unique pile applicative. L'ancien prototype `/wise` (`app/wise/page.tsx`, `local_dev_server.py`, `wise_*.py`) a été retiré.
- **Boucle pédagogique vérifiable** : `Support versionné → SourceBlock localisable → Explication / Guidage / Socratique / CAG CAS → Évaluation & Concours APC → Mastery Evidence → Calcul déterministe de maîtrise + FSRS-6 + Active Recall → Remédiation & Rappels (J+1 / J+3 / J+7)`.
- **Source prioritaire** : le support sélectionné par l'apprenant ou l'enseignant prime toujours. Le complément web (`google_search`) est séparé dans `web_sources` et désactivé en mode `support_only`.
- **Déterminisme vs LLM** : ACL, RLS, quotas, budget, versions actives, notations objectives, calcul de maîtrise, planification FSRS-6, vérificateur/solveur CAS AST pur (`cas/engine.py`) et résolution des identifiants de citations sont exécutés par code déterministe.

## 2. Topologie logique

```text
[Clients Web Next.js 15 / TypeScript / Design System WISE v3 OKLCH / PWA]
          │ HTTPS / SSE (retract mineurs) / WS (ws_ticket GETDEL)
          │ next.config.ts: proxyTimeout=600_000, middlewareClientMaxBodySize="210mb"
          ▼
[Edge : CloudFront + AWS WAFv2 + ALB TLS 1.3]
          │
          ▼
[API Backend FastAPI (stateless, modulaire)]
   ├── Auth JWT + cookies HttpOnly + X-Org-Id strict (400/403) + CSP durcie
   ├── Middleware SET LOCAL (app.user_id, app.org_id) + Rate limit Redis
   ├── Core AI Guards (core/ai_guards.py) — mineurs, budget 429, quotas, concurrence
   ├── 1. AI Orchestrator & Routeur (brief cognitif sanitisé + CAG CAS local)
   ├── 5. Evidence Retriever (ACL + version active + FTS french + pgvector + RRF)
   ├── 6. Pedagogy Tutor (Explique-moi, Guide-moi, Interroge-moi + web_sources)
   ├── 7. Assessment Engine (quiz sourcés, correction, anti-fuite barème)
   ├── 8. Verifier & Safety Critic (citations[].id, 0.80/0.60, MinorStreamSafetyBuffer)
   ├── 9. Memory & Mastery Engine (formule mastery-v2.0, remédiation, J+1/J+3/J+7)
   └── Extensions Lots B/C/D (backend/app/extensions.py) :
       ├── brain (FSRS-6, erreurs, planning, Active Recall / Feynman)
       ├── cas (AST Python pur sans eval(), équations, dérivées, unités SI)
       ├── compositions & exam_bank (épreuves officielles & copies APC)
       ├── study_sheets (fiches de révision sourcées -> flashcards)
       └── media_search (schémas multi-couches, Wikimedia, PhET CC BY-NC 4.0)
          │                                │
          │ Jobs asynchrones               │ Transactions RLS (app_runtime)
          ▼                                ▼
[Queue SQS Standard + DLQ]         [PgBouncer (transaction pooling)]
          │                                │
          ▼                                ▼
[Workers conteneurisés (app_worker)] [PostgreSQL 16+ + pgvector — 49 tables, 100 % FORCE RLS]
   ├── 2. Document Analyst (≤ 200 Mo / 1 000 p., anti-Zip-Bomb OOXML 30 MiB XML)
   ├── 3. Vision & OCR Engine (seuils calibrés ; Tesseract dans image Linux)
   ├── 4. Audio & Video Analyst (FFmpeg segmentation & keyframes, transcript_segments)
   └── workers/purge_gdpr.py (13 tables + S3, cron EventBridge quotidien)
          │
          ├──► [Stockage objet S3 privé (MinIO/local en dev) — streaming & RFC 5987]
          ├──► [Redis — rate limit, quotas, ws_ticket GETDEL, cooldown Live Voice]
          └──► [Observabilité — OpenTelemetry, Prometheus /metrics protégé, usage_ledger]
```

## 3. Composants intelligents socle & extensions (`backend/app/`)

| # | Module | Chemin | Nature | Statut v2.5.1 |
|---|---|---|---|---|
| 1 | AI Orchestrator | `backend/app/orchestrator/` | Déterministe + routeur + brief sanitisé + CAG CAS | Actif |
| 2 | Document Analyst | `backend/app/document_analyst/` | Déterministe (PDF, DOCX, PPTX, XLSX, TXT/MD/CSV, anti-Zip-Bomb) | Actif (≤ 200 Mo / 1 000 p.) |
| 3 | Vision & OCR Engine | `backend/app/vision_ocr/` | OCR imprimé + seuils `0.85`/`0.70` (`tesseract` en conteneur Linux) | Actif (`tesseract` `NV` local) |
| 4 | Audio & Video Analyst | `backend/app/audio_video/` | FFmpeg audio/vidéo + `transcript_segments` | Actif (`NV` ASR live local) |
| 5 | Evidence Retriever | `backend/app/retrieval/` | SQL/RLS + FTS `french` + pgvector 1536 + RRF + rerank | Actif |
| 6 | Pedagogy Tutor | `backend/app/tutor/` | LLM sous contrainte (`gemini-4-hydrogen` / `gpt-4o-mini` / `mock`) | Actif |
| 7 | Assessment Engine | `backend/app/assessment/` | Génération sourcée + notation déterministe/grille | Actif |
| 8 | Verifier & Safety Critic | `backend/app/verifier/` | Citations `SourceBlock`, seuils `0.80`/`0.60`, `MinorStreamSafetyBuffer` | Actif |
| 9 | Memory & Mastery Engine | `backend/app/mastery/` | Moteur déterministe pur (`mastery-v2.0`) | Actif |
| B–D | Extensions `extensions.py` | `brain/`, `cas/`, `compositions/`, `study_sheets/`, `exam_bank/`, `media_search/` | Lots B/C/D sous `core/ai_guards.py` & RLS | Actif |

## 4. Pipeline documentaire et traçabilité (200 Mo / 1 000 p.)

1. **Upload sécurisé en streaming** : validation d'autorisation **avant** écriture stockage, lecture streamée via `SpooledTemporaryFile` et `asyncio.to_thread` (plafonds : **200 Mo** PDF/Office/Audio/Vidéo, **1 000 pages** PDF, **50 Mo** images), vérification extension + magic bytes, calcul **SHA-256**. Bascule asynchrone automatique avec suivi `/jobs/{id}` au-dessus de **15 Mo**.
2. **Quarantaine, anti-Zip-Bomb & antivirus** : parsing XML via `defusedxml`, contrôle anti-Zip-Bomb OOXML en streaming par entrée borné à **30 MiB max XML cumulés** (vérification des octets réellement décompressés contre `info.file_size` falsifié), scan ClamAV `INSTREAM` fail-closed en production.
3. **Versionnement immuable & téléchargement** : triggers SQL `BEFORE UPDATE/DELETE` sur `resource_versions` publiées ; téléchargement streamé (`StreamingResponse`) avec en-tête `Content-Disposition` encodé **RFC 5987**.
4. **Extraction, Chunking & Embeddings hors TX** : découpage `source_blocks` + `resource_chunk_blocks` (`char_start`/`char_end`), seuils OCR (`>= 0.85` normal, `0.70–0.8499` avertissement, `< 0.70` / `NULL` exclu comme preuve certaine), puis calcul des embeddings **hors transaction DB** par lots de 100.

## 5. Adaptateurs d'environnement (Local vs AWS Paris `eu-west-3`)

- **Base de données** : PostgreSQL 16+ + `pgvector` + PgBouncer (RDS Multi-AZ AWS). Localement, PGlite WASM permet l'exécution réelle de PostgreSQL 16 et des 49 tables RLS via `scripts/migrate_python.py`.
- **Stockage objet** : AWS S3 privé chiffré KMS (`IfNoneMatch="*"`) en prod ; MinIO ou stockage local isolé (`is_relative_to`) hors prod.
- **File & Cache** : SQS Standard + DLQ / worker PostgreSQL `SKIP LOCKED` ; Redis pour rate limit, quotas UTC, `ws_ticket` (`GETDEL`) et cooldown Live Voice.
- **LLM & Live Voice** : `LLMGateway` (Gemini / OpenAI / `mock-pedagogical-v2` bloqué en production) et failover Live Voice (`gemini-3.8-live` → `gemini-3.1-flash-live-preview` → `gemini-2.5-flash-native-audio-latest`).
