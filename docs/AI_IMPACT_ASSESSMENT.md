# Évaluation d'Impact sur l'IA (AIIA — ISO/IEC 42001) — Agent Pédagogique Multimodal v2.5.1

Date de mise à jour : **03 décembre 2026**  
Document de gouvernance factuelle aligné sur **ISO/IEC 42001** (système de management de l'IA) et **ISO/IEC 25010** (qualité logicielle). Toutes les mesures ci-dessous correspondent strictement aux mécanismes implémentés et vérifiés dans le code source (`v2.5.1`, branche `feat/wise-design-v3`).

---

## 1. Périmètre et finalité du système d'IA

- **Système évalué** : `Agent Pedagogique Multimodal v2.5.1` (tuteur IA francophone ancré sur supports de cours jusqu'à 200 Mo / 1 000 pages, génération d'évaluations sourcées et concours APC, fiches de révision, cœur cognitif FSRS-6 / Active Recall Feynman, vérificateur/solveur CAS & CAG AST pur, studio schémas/labos STEM, appel vocal temps réel `F-025`).
- **Utilisateurs concernés** : apprenants (majeurs et mineurs), enseignants/auteurs de cours, responsables légaux (consentement parental uniquement), administrateurs d'organisation.
- **Composants IA et moteurs déterministes utilisés** :
  - **Recherche hybride (RAG)** : PostgreSQL FTS (`french` / `simple`) + `pgvector` 1536 dimensions (`text-embedding-3-small` OpenAI, `gemini-embedding-001` Gemini, ou `mock-embedding-1536` uniquement hors production), fusionnés par Reciprocal Rank Fusion (`k=60`) et rerank pondéré. L'embedding à l'ingestion est exécuté **hors transaction DB** par lots de 100 avec traçabilité du fournisseur réel.
  - **Génération tutorielle & orchestration (`tutor/llm_gateway.py`, `orchestrator/router.py`)** : Gemini (`gemini-4-hydrogen`), OpenAI (`gpt-4o-mini`) avec backoff exponentiel et circuit-breaker, ou repli explicite `mock-pedagogical-v2` (strictement bloqué en `app_env=production`). Le brief cognitif (`build_cognitive_orchestration_brief`) est sanitisé et encapsulé comme bloc de données non fiables avant injection système.
  - **Complément Web sourcé (Lot C — `google_search` Gemini)** : outil de recherche web activable uniquement hors mode `support_only`, strictement séparé des citations de cours (`web_sources`), contraint aux URLs HTTPS et neutralisé via `sanitize_untrusted_source_text`.
  - **Fiches de révision & Schémas / Recherche média (Lot C — `study_sheets`, `media_search`)** : génération de fiches sourcées et schémas structurés multi-couches + *Image Occlusion*, recherche Wikimedia Commons filtrée (`safesearch`, MIME/domaine/HTTPS), le tout protégé par `core/ai_guards.py` et `usage_ledger`, en fail-closed en production.
  - **CAS / CAG & Active Recall (Lot D — `cas/engine.py`, `brain/active_recall.py`)** :
    - Vérificateur et solveur mathématique/physique **100 % déterministe par AST Python pur sans `eval()`** (équations 1er/2nd degré, dérivées, conversions SI, gestion correcte du moins unaire `-x^2`, bornes de nœuds et d'exceptions). Branché en **CAG local** dans l'orchestrateur tout en respectant le refus `support_only`.
    - *Active Recall* / Atelier Feynman : évaluation lexicale indicative sans support face aux `SourceBlocks` du cours (sigles STEM, score de clarté Feynman, méthode 50 %), orientée entraînement/FSRS-6 (jamais notation certificative automatique).
  - **Voix bidirectionnelle live (`F-025`)** : Gemini Live (`gemini-3.8-live` en tête de chaîne) avec outil RAG `NON_BLOCKING` (`search_course_evidence`), chaîne de failover multi-modèles (`live_voice/failover.py`) et repli `mock-live-voice-v2` uniquement hors production.
  - **Médias & OCR** : ingestion streamée jusqu'à **200 Mo** (PDF jusqu'à **1 000 pages**, DOCX/PPTX/XLSX/TXT/MD/CSV, audio/vidéo ; images **50 Mo**), anti-Zip-Bomb OOXML (30 MiB XML max par streaming), FFmpeg audio/vidéo ; OCR Tesseract non exécuté localement (`tesseract` absent du poste Windows).
- **Décisions hors périmètre (interdites au système)** : notation certificative automatique sans supervision humaine sur réponses ouvertes ambiguës ; prise de décision disciplinaire ou d'orientation scolaire automatisée ; usage du score lexical *Active Recall* comme note officielle.

---

## 2. Protection des mineurs (F-017) et filtrage temps réel

- **Collecte minimale** : seuls `age_band` (`under_13`, `13_15`, `16_17`, `adult`, `unspecified`) et `country_code` sont collectés dans `user_profiles`.
- **Seuils différenciés par pays** (`CONSENT_AGE_BAND_REQUIRES_GUARDIAN`) : aucun âge universel figé — ex. `FR` (`under_13`, `13_15`), `BE` (`under_13`), `CM` (`under_13`, `13_15`, `16_17` par prudence maximale en pilote avant avis juridique local).
- **Blocage technique strict** (`check_minor_ai_access` dans `core/ai_guards.py`) :
  - Appliqué **avant** tout tour RAG/LLM, génération de fiche (`study_sheets`), recherche schéma (`media_search`), session vocale live (`POST /live-voice/sessions`) et appel *Active Recall*.
  - Exige un lien actif `learner_guardians.authorization_status = 'active'` (confirmé par l'apprenant) **et** un consentement `guardian_consents.consent_status = 'granted'` avec `revoked_at IS NULL` et `consent_scope IN ('ai_processing', 'all_required')`.
- **Tamponnage temps réel `Verifier & Safety Critic` (`MinorStreamSafetyBuffer`)** :
  - Les flux SSE (`tutor/routes.py`) et Live Voice (`live_voice/routes.py`) des comptes mineurs (ou `unspecified`) passent par une mise en mémoire tampon par proposition/phrase et sont validés par `verify_stream_clause` / `check_minor_clause_safety` (avec normalisation Unicode NFKD + `casefold` contre les contournements par obfusquation) **avant** émission au client.
  - En cas de détection de détresse/automutilation ou d'injection, un événement `retract` (`onRetract` / `onError`) interrompt le flux, court-circuite vers `verify_and_ground_response` et substitue `MINOR_SAFETY_FALLBACK_MESSAGE`.
- **Confidentialité mineur/parent** : l'espace parent expose uniquement les notices, périmètres, statuts et la révocation du consentement, sans lecture automatique des conversations privées de l'apprenant.

---

## 3. Atténuation des hallucinations, injections de prompt et gouvernance PhET

### 3.1 Ancrage factuel et seuils du Verifier (`verifier/critic.py`)
- **Rattachement obligatoire** : chaque citation retournée (`VerifiedCitation`, avec `citations[].id` propagé) doit correspondre à un `source_block_id` et à un `resource_version_id` effectivement retournés par le retriever ACL/RLS. Tout identifiant inventé par le LLM est rejeté.
- **Seuils de confiance OCR/extraction** :
  - `< 0.70` ou `NULL` : exclu comme preuve certaine ; ne peut pas fonder une réponse `direct`.
  - `0.70 – 0.8499` ou `review_required=true` : signalé par `uncertain_ocr_warning=true`.
- **Seuils décisionnels (`compute_operational_evidence_score`)** : `>= 0.80` (`direct`), `0.60 – 0.7999` (`cautious`), `< 0.60` (`support_only=true` → `INSUFFICIENT_SUPPORT_MESSAGE`), `0` candidat (`HONEST_FALLBACK_MESSAGE`, sans appel LLM payant).

### 3.2 Défense contre les injections de prompt (incluant Stored Prompt Injection)
- **Encapsulation** : les extraits `SourceBlocks`, les résultats `web_sources` et le brief cognitif stocké (`cognitive_brief`) sont explicitement balisés comme données non fiables.
- **Détection & neutralisation** (`detect_prompt_injection`, `sanitize_untrusted_source_text`) : détection sur les requêtes, les `SourceBlocks`, le brief cognitif, les sorties web et les brouillons LLM ; remplacement des directives suspectes par `[CONTENU_NON_FIABLE_NEUTRALISÉ]` et journalisation de `prompt_injection_detected=true`.

### 3.3 Gouvernance de licence des simulations STEM (PhET `CC BY-NC 4.0` vs labos natifs)
- Le catalogue externe **PhET Interactive Simulations (FR)** est distribué sous licence **`CC BY-NC 4.0`** (non commerciale).
- Deux garde-fous techniques empêchent tout usage commercial non conforme ou chargement tiers non désiré :
  - Côté backend (`COMMERCIAL_MODE`, `backend/app/media_search/service.py`) : lorsque `COMMERCIAL_MODE=true`, les entrées `CC BY-NC 4.0` PhET sont filtrées/bloquées au profit des **4 mini-labos HTML5/SVG natifs** propriétaires (titrage pH, Loi d'Ohm, Balistique, Parabole & dérivée).
  - Côté frontend (`NEXT_PUBLIC_ENABLE_PHET_EMBED=false` par défaut) et CSP : aucune iframe tierce PhET n'est embarquée sans activation explicite en mode non commercial.

---

## 4. Chaîne exacte de Failover Live Voice (`backend/app/live_voice/failover.py`)

La résilience vocale bidirectionnelle repose sur un contrat déterministe de sélection et de mise en cooldown :
- **Ordre des candidats (`_ordered_candidates`)** : `[preferred (si fourni), settings.gemini_live_model, *LIVE_MODEL_CANDIDATES]` avec déduplication, où :
  1. `gemini-3.8-live`
  2. `gemini-3.1-flash-live-preview`
  3. `gemini-2.5-flash-native-audio-latest`
- **Classification des fermetures (`classify_live_close_code`)** :
  - `normal` : `1000`, `1001` (aucun cooldown).
  - `quota` : `1008`, `1011`, `429`, `"resource_exhausted"`, `"quota_exceeded"` (`base_ttl >= DEFAULT_COOLDOWN_SECONDS`).
  - `transient` : `1006`, `1013`, `503`, `504`, `"unavailable"`, `"deadline_exceeded"`.
  - `error` : toute autre raison d'échec.
- **Cooldown exponentiel borné (`record_live_failure`)** : TTL initial `DEFAULT_COOLDOWN_SECONDS = 120 s` multiplié par `2**min(4, failures - 1)` et plafonné à `MAX_COOLDOWN_SECONDS = 900 s`, stocké dans Redis (`live:cooldown:{model}`) avec repli mémoire thread-safe si Redis est indisponible. `record_live_success` efface le cooldown et le compteur d'échecs.
- **Fail-closed en production (`select_live_model_with_mode`)** : si `APP_ENV=production` et que `enable_p2_live_voice`, `GEMINI_API_KEY` ou le SDK `google-genai` manque (ou si tous les candidats sont en cooldown avec `allow_mock_fallback=False`), une erreur `RuntimeError` est levée (aucun basculement silencieux vers `mock-live-voice-v2`). Hors production, `mock-live-voice-v2` est retourné avec `is_simulated=True`.
- **Tickets WebSocket atomiques** : `ws_ticket` à usage unique consommé atomiquement via Redis `GETDEL` (ou verrou mémoire) avec durée maximale de session (`live_voice_max_session_minutes`).

---

## 5. Supervision humaine, budget et rétention des données

- **Revue enseignant & évaluations** : `review_required=true` pour toute extraction `< 0.85` ou `NULL` ; `needs_human_review=true` sur réponses ouvertes ambiguës et copies APC déposées.
- **Garde-fous IA unifiés (`core/ai_guards.py`)** : tous les modules IA (tuteur, `study_sheets`, `media_search`, `web_search`, `live_voice`, `active_recall`) passent par le plafond budgétaire mensuel bloquant (`HTTP 429` sur `usage_ledger`), les quotas quotidiens par utilisateur et l'encadrement de concurrence (`acquire_llm_slot`).
- **Purge RGPD 90 jours (`workers/purge_gdpr.py`)** : étendue aux **13 tables métier/personnelles** sous le rôle `app_worker` après délai de grâce de 30 jours (`purge_after`), incluant la suppression des objets privés S3 et des copies scannées (`composition_submission_pages`), orchestrée quotidiennement via EventBridge Terraform.
- **Limites connues honnêtes (`NV` local)** : les tests locaux utilisent `LLM_PROVIDER=mock` ; aucune évaluation quantitative sur LLM réel live, ni test ASR/audio réel `gemini-3.8-live`, ni OCR `tesseract` réel, ni pilote humain J+7 (`>= 30` apprenants) n'ont encore été exécutés sur ce poste.
