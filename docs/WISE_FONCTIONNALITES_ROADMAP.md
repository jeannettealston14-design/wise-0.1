# WISE — Liste des Fonctionnalités Réelles et Feuille de Route de Mise en Place (v2.5.1)

Date : **03 décembre 2026**  
Dépôt : `C:\Users\USER\Downloads\agent-pedagogique` (branche `feat/wise-design-v3`)  
Périmètre : application unifiée **FastAPI + PostgreSQL 16 (RLS, 49 tables) + Next.js 15** (le prototype initial `/wise` / `local_dev_server.py` a été retiré).

---

## 1. Fonctionnalités implémentées et vérifiées en local (Phase 5 — 03/12/2026)

Ces briques constituent le cœur applicatif unifié sur [main.py](file:///C:/Users/USER/Downloads/agent-pedagogique/backend/app/main.py), [extensions.py](file:///C:/Users/USER/Downloads/agent-pedagogique/backend/app/extensions.py) et [page.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/app/page.tsx).

### 1.1 Comptes, rôles et protection des mineurs (`F-001`, `F-002`, `F-017`)
- Inscription, vérification d'adresse e-mail et réinitialisation de mot de passe (`scrypt`).
- Connexion sécurisée par JWT + cookies `HttpOnly; SameSite=Lax`, retrait complet de `refresh_token` de `sessionStorage`, verrouillage après échecs répétés (`HTTP 429`), rotation et détection de réutilisation des *refresh tokens* avec révocation de la famille de sessions.
- Contrôle d'accès par rôles (**apprenant**, **enseignant**, **parent/tuteur légal**, **administrateur**) et validation stricte de `X-Org-Id` (`HTTP 400` / `403`) propagée sur REST, SSE et WebSocket.
- Protection des mineurs différenciée par pays (`age_band` + `country_code`) avec lien parent-élève créé à l'état `pending` exigeant confirmation par l'apprenant avant tout consentement `granted`.

### 1.2 Cours, bibliothèque et supports versionnés immuables (`F-003`..`F-007`, `F-021`)
- Création de cours, objectifs pédagogiques, graphe de prérequis (DAG) et codes d'invitation expirants.
- Stockage privé versionné et immuable (protections SQL `BEFORE UPDATE`/`DELETE`, blocage de traversée de chemin `is_relative_to`, vérification authz avant écriture stockage, upload/download streamés jusqu'à **200 Mo / 1 000 pages** via `SpooledTemporaryFile` + `asyncio.to_thread` + `StreamingResponse` RFC 5987, bascule asynchrone > 15 Mo, en-tête `IfNoneMatch` côté S3).
- Import et analyse de documents **PDF, DOCX, PPTX, XLSX (sans macros), TXT/MD/CSV, images (≤ 50 Mo), audio et vidéo (≤ 200 Mo)** avec parsing XML `defusedxml`, garde anti-Zip-Bomb OOXML par entrée en streaming (**30 MiB XML cumulés max**, vérification contre `info.file_size` falsifié) et client antivirus TCP ClamAV `INSTREAM` fail-closed en production.
- Découpage déterministe en unités citables (`SourceBlock` avec page/diapo/position et scores de confiance).

### 1.3 Tuteur IA sourcé, dialogue socratique et protection mineurs temps réel (`F-008`..`F-012`)
- Recherche hybride combinant PostgreSQL FTS (`french` avec repli insensible aux accents) + embeddings `pgvector` 1536 dimensions (calculés hors transaction DB par lots de 100) + fusion **RRF** et reranking.
- Ancrage factuel strict : citations rattachées à de vrais `SourceBlock` (`citations[].id`), bouton de signalement d'erreur et refus honnête hors corpus.
- Modes pédagogiques **Explique-moi**, **Guide-moi** (dialogue socratique) et **Interroge-moi**, avec neutralisation des injections de prompt (incluant sanitisation du `cognitive_brief` contre les *Stored System-Prompt Injections*) et tamponnage temps réel mineurs `MinorStreamSafetyBuffer` (normalisation NFKD/CF, `onRetract`/`onError`, court-circuit `verify_and_ground_response`).
- Complément web optionnel via `google_search` Gemini séparé dans `web_sources`, bloqué en mode `support_only` et filtré HTTPS.

### 1.4 Cerveau cognitif, répétition espacée FSRS-6, carnet d'erreurs et Active Recall (`F-015`, `F-016`, Lots B/D)
- Brief cognitif quotidien cloisonné par RLS (`GET /api/v1/brain/brief` dans [brain/routes.py](file:///C:/Users/USER/Downloads/agent-pedagogique/backend/app/brain/routes.py)).
- Carnet d'erreurs persistantes de l'apprenant (`/errors`, états `open` / `resolved`, liaison directe `SourceBlock`/FSRS).
- Planification de révision par répétition espacée **FSRS-6**, filtre *Distillation Goldlist*, minuteur Pomodoro 4 cycles (`StudyTimerChip.tsx`), rétro-planning d'examen (`POST /schedule/exam-plan`).
- Atelier Feynman / *Active Recall* sous RLS (`active_recall_sessions`, `POST /active-recall/evaluate`) avec évaluation lexicale indicative face aux `SourceBlocks`, sigles STEM, score de clarté Feynman et création automatique de cartes FSRS-6 / entrées d'erreurs.
- Calcul déterministe de maîtrise (`mastery-v2.0` sur 5 états) et remédiation en 3 étapes + rappels J+1 / J+3 / J+7.

### 1.5 Vérificateur & Solveur mathématique/scientifique CAS / CAG (Lots B/D)
- Endpoints dédiés `POST /api/v1/cas/verify` et `POST /api/v1/cas/solve` ([cas/routes.py](file:///C:/Users/USER/Downloads/agent-pedagogique/backend/app/cas/routes.py), [engine.py](file:///C:/Users/USER/Downloads/agent-pedagogique/backend/app/cas/engine.py)) par analyse AST en Python pur sans `eval()` ni SymPy (gestion `-x^2`, solveur polynomial symbolique 1er/2nd degré, dérivées, unités SI, bornes de nœuds AST) et intégration CAG locale dans l'orchestrateur.

### 1.6 Quiz, Banque d'épreuves officielles et Mode Composition APC (`F-013`, `F-014`, Lots B/C)
- Génération de diagnostics et quiz 100 % sourcés avec masquage anti-triche des corrigés côté PostgreSQL (`app_runtime` privé des réponses).
- Banque d'épreuves (`exam_bank_papers`, `exam_bank_questions`) et Mode Composition (`exam_compositions`, `composition_submission_pages`) avec `paper_id` autoritaire côté serveur sur durée/mode/barème, `UPDATE` restreint par colonnes (`008`), statut APC apprenant borné à `'submitted'`, dépôt de copies jusqu'à 8 pages et évaluation par critères **APC**.

### 1.7 Fiches de révision, Schémas, Mini-labos STEM & Live Voice (`study_sheets`, `media_search`, `F-022`..`F-025`)
- Fiches de révision sourcées (`study_sheets/routes.py`) avec conversion FSRS-6 et lecture audio Podcast ; schémas structurés multi-couches + *Image Occlusion* + recherche Wikimedia Commons (`safesearch`, HTTPS) protégés par `core/ai_guards.py` et fail-closed en production.
- **4 mini-labos HTML5/SVG natifs** avec défi *Prédire* (titrage pH, Loi d'Ohm, Balistique, Parabole & dérivée) exploitables commercialement, et catalogue **PhET (FR)** sous licence **`CC BY-NC 4.0`** filtré par `COMMERCIAL_MODE` et désactivé en iframe par défaut (`NEXT_PUBLIC_ENABLE_PHET_EMBED=false`).
- Traitement média par **FFmpeg** (audio/vidéo) et appel vocal bidirectionnel WebSocket (`LiveVoiceCallModal.tsx`, contraste corrigé) avec ticket atomique `ws_ticket` (`GETDEL`), rejet JWT URL (`4401`), timeout (`4408`) et chaîne failover multi-modèles (`live_voice/failover.py`).

### 1.8 Design System WISE v3, Sécurité & Gouvernance (`F-018`..`F-020`)
- Design System v3 OKLCH (`--wise-*`), thème `#081028`, `HEX_COUNT=0` dans `components` et `features`, `0 <div onClick>`, CSP durcie sans wildcards `https: wss:`, `vitest` **13/13 fichiers, 62/62 tests PASS**, `verify_frontend_static.mjs` **27/27 `[PASS]`**, `next build` OK.
- Isolation multi-tenant sur PostgreSQL 16 : **49 tables `public` protégées à 100 % par `ENABLE + FORCE ROW LEVEL SECURITY`** (`000` → `008`, `verify_sql_migrations.py` **40/40 PASS**, `pytest` **102/102 PASS**, `ruff` 0, `bandit -ll` 0 High/Medium sans exclusion).
- Plafond budgétaire IA mensuel bloquant (`HTTP 429`), métriques Prometheus authentifiées (`/api/v1/metrics`), tracing OpenTelemetry, purge RGPD 90 j étendue aux **13 tables** sous `app_worker` + S3 + cron EventBridge Terraform, et fiche d'impact IA ISO/IEC 42001 ([AI_IMPACT_ASSESSMENT.md](file:///C:/Users/USER/Downloads/agent-pedagogique/docs/AI_IMPACT_ASSESSMENT.md)).

---

## 2. Travaux restants pour l'ouverture en staging / production (`NV` local)

1. **Chaîne CI & Conteneurs (`docker` / `trivy` / `pip-audit` / `npm audit` / `terraform`)** : exécuter le build des images non-root, les scans CVE (bloqués localement par vérification TLS racine Windows pour `pip-audit`/`npm audit`) et `terraform validate/plan/apply` sur runner CI Linux / AWS.
2. **IA live, OCR natif & ASR** : configurer une clé `GEMINI_API_KEY` / `OPENAI_API_KEY` de staging/production pour le benchmark corpus sur LLM réel live, valider `tesseract` (`F-006`) dans l'image Docker Linux, activer l'ASR réel (`F-022`/`F-024`) et tester le flux audio bidirectionnel `gemini-3.8-live` (`F-025`).
3. **Charge, PRA & Validation terrain** : exécuter la campagne `k6` (5 000 sessions, 300 req/s, 4 h), la restauration RDS PITR (`scripts/verify_restore_pg.sh`), un test d'intrusion externe, la revue juridique locale de la majorité numérique, l'évaluation d'ergonomie `ISO 9241-210` et le pilote pédagogique J+7 (`≥ 30` apprenants, `ΔScore ≥ +12 pts`).
4. **Extension Mobile hybride (phase ultérieure)** : empaquetage Capacitor (Android/iOS) et synchronisation hors-ligne différée.
