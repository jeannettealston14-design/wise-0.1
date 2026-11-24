# Architecture Technique et Fonctionnelle — Agent Pédagogique Multimodal v2.0

## 1. Principes directeurs

- **Monolithe modulaire FastAPI + Workers asynchrones indépendants** : les neuf composants intelligents sont des modules métier strictement isolés dans `backend/app/`, sans éclatement prématuré en 9 microservices ni Kubernetes au MVP.
- **Boucle pédagogique vérifiable** : `Support versionné → SourceBlock localisable → Explication / Guidage / Socratique → Évaluation indépendante → Mastery Evidence → Calcul déterministe de maîtrise → Remédiation & Rappels (J+1 / J+3 / J+7)`.
- **Source prioritaire** : le support sélectionné par l'apprenant ou l'enseignant prime toujours. Le savoir général n'est jamais présenté comme issu du cours.
- **Déterminisme vs LLM** : ACL, quotas, versions actives, états de jobs, idempotence, notations objectives, calcul de maîtrise et résolution des identifiants de citations sont exécutés par code déterministe. Le LLM n'agit que sous contrainte (explication, reformulation, questionnement socratique, proposition d'items sourcés, feedback rédactionnel).

## 2. Topologie logique

```
[Clients Web Next.js / TypeScript / PWA mobile-first]
          │ HTTPS / SSE (streaming réponses IA)
          ▼
[Edge : CloudFront + AWS WAF + TLS]
          │
          ▼
[API Backend FastAPI (stateless, modulaire)]
   ├── Auth OIDC/OAuth2 + JWT + validation org_id
   ├── Middleware SET LOCAL (app.user_id, app.org_id)
   ├── 1. AI Orchestrator & Routeur (intentions, modes, quotas, fallback)
   ├── 5. Evidence Retriever (ACL + version active + FTS french + pgvector + RRF)
   ├── 6. Pedagogy Tutor (Explique-moi, Guide-moi, Interroge-moi socratique)
   ├── 7. Assessment Engine (génération sourcée, correction, anti-fuite barème)
   ├── 8. Verifier & Safety Critic (citations, seuils preuve, anti prompt-injection)
   └── 9. Memory & Mastery Engine (formule v2.0 déterministe, remédiation, J+1/J+3/J+7)
          │                                │
          │ Jobs asynchrones               │ Transactions RLS (app_runtime)
          ▼                                ▼
[Queue SQS Standard + DLQ]         [PgBouncer (transaction pooling)]
          │                                │
          ▼                                ▼
[Workers conteneurisés]            [PostgreSQL 16+ + pgvector + RLS/FORCE RLS]
   ├── 2. Document Analyst (PDF, DOCX, PPTX, TXT/MD ; hook P1 XLSX)
   ├── 3. Vision & OCR Engine (PNG/JPEG/WebP, PDF scanné, confiance/bloc)
   ├── 4. Audio & Video Analyst (contrats P1/P2, transcript_segments)
   └── Scoring / Indexation / Embeddings (rôle app_worker)
          │
          ├──► [Stockage objet S3 privé (MinIO en local) — versions immuables]
          ├──► [Redis — rate limit, quotas, états courts, verrous idempotents]
          └──► [Observabilité — OpenTelemetry, logs JSON, correlation_id, usage_ledger]
```

## 3. Les neuf composants intelligents (`backend/app/`)

| # | Module | Chemin | Nature | Statut MVP (P0) |
|---|---|---|---|---|
| 1 | AI Orchestrator | `backend/app/orchestrator/` | Déterministe + routeur | Actif P0 |
| 2 | Document Analyst | `backend/app/document_analyst/` | Déterministe (PyPDF, python-docx, python-pptx, MD) | Actif P0 (XLSX P1 préparé) |
| 3 | Vision & OCR Engine | `backend/app/vision_ocr/` | OCR imprimé + score calibré + détection diagrammes | Actif P0 (manuscrit P1 préparé) |
| 4 | Audio & Video Analyst | `backend/app/audio_video/` | Interfaces + contrats `transcript_segments` | Préparé P1/P2 (non activé en P0 sauf demande explicite) |
| 5 | Evidence Retriever | `backend/app/retrieval/` | SQL/RLS + FTS `french` + pgvector 1536 + RRF + rerank | Actif P0 |
| 6 | Pedagogy Tutor | `backend/app/tutor/` | LLM sous contrainte (ou adaptateur simulé explicite) | Actif P0 |
| 7 | Assessment Engine | `backend/app/assessment/` | Génération sourcée + notation déterministe/grille | Actif P0 |
| 8 | Verifier & Safety Critic | `backend/app/verifier/` | Règles citations + seuils 0.80/0.60 + anti-injection | Actif P0 |
| 9 | Memory & Mastery Engine | `backend/app/mastery/` | Moteur déterministe pur (`mastery-v2.0`) | Actif P0 |

## 4. Pipeline documentaire et traçabilité

1. **Upload sécurisé** : validation taille (PDF ≤ 25 Mo / 100 p., DOCX/PPTX ≤ 30 Mo, image ≤ 10 Mo), extension et **type MIME réel** (magic bytes), calcul **SHA-256**.
2. **Quarantaine & antivirus** : stockage dans un espace privé (S3/MinIO ou stockage local isolé), scan anti-malware (ClamAV ou scanner heuristique EICAR/macros en dev local), blocage de toute exécution de macro/script.
3. **Versionnement immuable** : création d'une ligne `resource_versions` (`version_no` incrémenté, `storage_key` unique, `sha256`). Après publication (`published_at IS NOT NULL`), toute modification ou suppression est bloquée par trigger.
4. **Extraction structurée** : création de `resource_pages` et de `source_blocks` (type, ordinal, `locator` JSON, texte, `extraction_confidence`, `confidence_method`, `review_required`).
5. **Contrôle qualité OCR** :
   - `≥ 0,85` : indexable, citation normale.
   - `0,70–0,8499` : indexable avec avertissement (`review_required = true`), confirmation demandée sur chiffres/formules/unités.
   - `< 0,70` : exclu comme preuve unique, marqué incertain.
   - `NULL` : non évalué, interdit en citation certaine.
6. **Chunking & Mapping** : découpage avec chevauchement maîtrisé (`resource_chunks`), matérialisation systématique dans `resource_chunk_blocks` avec offsets `char_start`/`char_end`, puis passage de `source_mapping_status = 'mapped'`.
7. **Indexation hybride** : `tsvector` stocké (`french` pour `fr*`, `simple` sinon) + embeddings 1536d dans l'espace dédié `openai:text-embedding-3-small:1536:v1` (jamais mélangé avec un espace legacy).
8. **Publication** : mise à jour de `learning_resources.current_version_id` ; les anciennes citations restent attachées à leur ancienne `resource_version_id` et à leur `source_block_id`.

## 5. Adaptateurs d'environnement (Local vs AWS Paris `eu-west-3`)

- **Base de données** : PostgreSQL 16+ + `pgvector` + PgBouncer (Docker local / RDS Multi-AZ AWS). Si Docker/PostgreSQL n'est pas installé localement, des adaptateurs de tests locaux sont documentés, mais la validation RLS réelle exige PostgreSQL 16+.
- **Stockage objet** : adaptateur S3 compatible AWS S3 privé (KMS) et MinIO / stockage objet local chiffré en dev.
- **File de jobs** : adaptateur SQS Standard + DLQ (ElasticMQ/LocalStack ou Redis/DB-backed local worker queue idempotente en dev).
- **LLM & Embeddings** : `LLMGateway` abstraite supportant OpenAI (`OPENAI_API_KEY`) et un fournisseur **simulé déterministe explicitement identifié (`mock-pedagogical-v2`)** lorsque aucune clé API n'est configurée — jamais présenté comme un vrai modèle externe.
