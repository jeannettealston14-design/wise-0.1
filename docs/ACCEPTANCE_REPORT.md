# Rapport de Recette Strict — Agent Pédagogique Multimodal v2.5.1

Date : **03 décembre 2026**  
Branche : `feat/wise-design-v3`

> **Verdict global factuel (Phase 5)** : Sur le socle unifié **FastAPI + PostgreSQL 16 (PGlite) + Next.js 15** (prototype `/wise` et `local_dev_server.py` retirés), l'ensemble des vérifications locales passe sans aucune erreur : **49 tables `public` à 100 % `ENABLE + FORCE ROW LEVEL SECURITY`** (`000` → `008`), **40/40 `verify_sql_migrations.py`**, **102/102 tests `pytest`** (`0 failed`, `0 skipped`, dont `test_iso_v2_5_hardening.py` et `test_iso_ai_cas_hardening.py`), `verify_system.py` (`exit 0`), **Ruff (0 erreur)**, **Bandit `-ll` zéro exclusion (0 High/Medium)**, **`tsc --noEmit` (0 erreur)**, **`eslint --max-warnings=0` (0 erreur/warning)**, **`vitest` (13/13 fichiers, 62/62 PASS)**, **`next build` (`Compiled successfully`)**, **`verify_frontend_static.mjs` (27/27 `[PASS]`)** et **`HEX_COUNT=0`**.
> Toutefois, le dépôt reste au statut **PRÉ-STAGING LOCAL VALIDÉ / NON PRÊT POUR PRODUCTION** tant que les contrôles `NV` externes (CI `docker`/`trivy`/`pip-audit`/`npm audit`, `terraform validate/plan`, `k6` 5 000 sessions + endurance 4 h, restauration RDS PITR, LLM réel live, OCR `tesseract`, pentest externe et pilote J+7 ≥ 30 apprenants) n'ont pas été exécutés.

## 1. Barème strict des jalons (5 × 20 pts = 100 pts)

- **P1 (20)** : Logique métier complète et exécutée sans brique factice/morte bloquante.
- **P2 (20)** : Intégration FastAPI + PostgreSQL 16 + RLS réellement exécutée et verte.
- **P3 (20)** : Intégration frontend branchée dans `apps/web/app/page.tsx` avec `tsc`, `eslint`, `vitest` et `verify_frontend_static.mjs` verts.
- **P4 (20)** : Contrôles sécurité/gouvernance ISO 27001 / 42001 vérifiés sans faille critique/majeure.
- **P5 (20)** : Opérabilité production ISO 20000-1 (charge `k6`, endurance 4 h, PRA RDS prouvés) — **`0` sur toutes les fonctionnalités à ce stade (`NV` local)**.

## 2. Matrice de traçabilité socle (`F-001` à `F-025`)

| ID | Prio | Fonctionnalité | P1 | P2 | P3 | P4 | P5 | Note / 100 | Preuves exécutées & Limites honnêtes |
|---|---|---|---|---:|---:|---:|---:|---:|---|
| F-001 | P0 | Compte, JWT, vérif e-mail, lockout, refresh reuse, cookies `HttpOnly` | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_api_e2e.py`, `test_iso_hardening_v2_1.py`, retrait `refresh_token` de `sessionStorage` (`SEC-17`). OIDC fédéré non câblé ; `k6`/PRA absents. |
| F-002 | P0 | Rôles & Organisations (RBAC + `X-Org-Id` strict `400/403`) | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_database_rls.py`, `test_iso_v2_5_hardening.py` (`X-Org-Id` 400/403, SSE/WS), `AppShell.tsx`. |
| F-003 | P0 | Cours, objectifs, DAG, invitations, analytics | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_api_e2e.py`, `test_core_engines_stdlib.py`, `003` (`app.is_course_member`), `TeacherParentAdmin.tsx`. |
| F-004 | P0 | Import documents 200 Mo / 1 000 p., streaming, `defusedxml`, anti-Zip-Bomb OOXML, ClamAV | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_iso_v2_5_hardening.py` (streaming, `asyncio.to_thread`, authz avant stockage, OOXML 30 MiB XML & `file_size` falsifié, RFC 5987), `LibraryAndViewer.tsx`. ClamAV live absent localement. |
| F-005 | P0 | Versionnement immuable & stockage privé | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `is_relative_to`, triggers PG16 `002`/`003`, S3 `IfNoneMatch="*"`, `StreamingResponse`. |
| F-006 | P0 | OCR imprimé & calibration seuils | 0 | 0 | 20 | 20 | 0 | **40 / 100** | Politique `<0.70` testée (`test_core_engines_stdlib.py`), UI branchée, **mais binaire `tesseract` absent localement** (`NV`). |
| F-007 | P0 | Matérialisation `SourceBlock` & offsets | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_core_engines_stdlib.py`, persistance PG16 vérifiée dans `test_api_e2e.py`, `LibraryAndViewer.tsx`. |
| F-008 | P0 | RAG hybride FTS `french` + `pgvector` + RRF (embeddings hors TX par lots de 100) | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_api_e2e.py`, `test_iso_ai_cas_hardening.py` (lots de 100 hors TX), embeddings fail-closed prod. Eval LLM réel non exécutée (`NV`). |
| F-009 | P0 | Citations vérifiées (`citations[].id`) & signalement | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_api_e2e.py`, `test_iso_ai_cas_hardening.py` (`citations[].id`), `TutorWorkspace.tsx`. |
| F-010 | P0 | Refus / nuance hors corpus & anti-injection (incluant `cognitive_brief` sanitisé) | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_core_engines_stdlib.py`, `test_iso_ai_cas_hardening.py` (sanitisation `cognitive_brief` & `web_sources`). |
| F-011 | P0 | Tuteur IA (`Explique-moi` / `Guide-moi`) & SSE progressif (`retract` mineurs) | 20 | 20 | 20 | 20 | 0 | **80 / 100** | Architecture 3 phases Tx1/LLM/Tx2 + SSE `onRetract`/`onError` + `test_iso_ai_cas_hardening.py`, `TutorWorkspace.tsx`. Qualité LLM réel à évaluer en pilote (`NV`). |
| F-012 | P0 | Dialogue socratique | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_socratic_dialogue_rules_and_direct_switch`, `TutorWorkspace.tsx`. |
| F-013 | P0 | Génération quiz/diagnostics sourcés | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_iso_hardening_v2_1.py`, `test_api_e2e.py`, `AssessmentsAndMastery.tsx`. |
| F-014 | P0 | Correction formative (déterministe + ouverte) | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_iso_hardening_v2_1.py` + `test_core_engines_stdlib.py` + anti-triche `test_database_rls.py`. |
| F-015 | P0 | Mastery Engine déterministe (`mastery-v2.0`) | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `TestMasteryEngineV2`, RLS/DB PG16, `AssessmentsAndMastery.tsx`. |
| F-016 | P0 | Remédiation ciblée 3 étapes + J+1/J+3/J+7 | 20 | 0 | 20 | 20 | 0 | **60 / 100** | Logique 3 étapes (`mastery/routes.py`) et UI branchée, endpoint `/remediation/plan` non appelé directement en E2E PG16. |
| F-017 | P0 | Protection mineurs, confirmation lien parent & buffer temps réel `retract` | 20 | 20 | 20 | 20 | 0 | **80 / 100** | Confirmation élève E2E PG16 + `MinorStreamSafetyBuffer` NFKD/CF + `onRetract` + court-circuit `verify_and_ground_response` (`test_iso_ai_cas_hardening.py`). |
| F-018 | P0 | Cloisonnement multi-tenant RLS PostgreSQL 16 | 20 | 20 | 20 | 20 | 0 | **80 / 100** | **49 tables `public` à 100 % `ENABLE + FORCE ROW LEVEL SECURITY`** (`000`..`008`), `verify_sql_migrations.py` (**40/40 PASS**), `test_database_rls.py` + `test_pg16_iso_v2_5_1_rls_privileges_and_gdpr`. |
| F-019 | P0 | File asynchrone (`SKIP LOCKED` / SQS) & DLQ | 20 | 0 | 20 | 20 | 0 | **60 / 100** | `workers/runner.py` + UI DLQ (`TeacherParentAdmin.tsx`) implémentés ; E2E utilise `process_sync=true`. |
| F-020 | P0 | Observabilité Prometheus/OTel, quotas UTC Redis, budget IA 100 %, purge RGPD 13 tables | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `/api/v1/metrics` protégé, blocage budget 429, purge RGPD 90 j étendue à **13 tables** sous `app_worker` + S3 (`test_iso_v2_5_hardening.py`). Charge `k6` `NV`. |
| F-021 | P1 | Import Excel `.xlsx` sans macros (streamé, anti-Zip-Bomb) | 20 | 0 | 20 | 20 | 0 | **60 / 100** | `test_multimodal_extensions.py` + `test_iso_v2_5_hardening.py` PASS + UI `.xlsx` branchée ; upload `.xlsx` non rejoué via endpoint PG16. |
| F-022 | P1 | Audio horodaté & diarisation | 0 | 0 | 20 | 20 | 0 | **40 / 100** | Segmentation WAV FFmpeg testée ; aucun moteur ASR/diarisation réel exécuté localement (`confidence=None`). |
| F-023 | P1 | Import par URL HTTPS anti-SSRF | 0 | 0 | 0 | 20 | 0 | **20 / 100** | Validateur SSRF testé (`test_core_engines_stdlib.py`), fonctionnalité reportée (`D-06`). |
| F-024 | P2 | Vidéo horodatée & images-clés | 0 | 0 | 20 | 20 | 0 | **40 / 100** | Extraction images-clés MP4 FFmpeg testée en unitaire + UI prête, sans ASR vidéo externe (`NV`). |
| F-025 | P2 | Appel vocal live bidirectionnel & failover multi-modèles | 0 | 20 | 20 | 20 | 0 | **60 / 100** | Session, `ws_ticket` atomique `GETDEL`, rejet `?token=` (4401), timeout (4408), `usage_ledger`, `failover.py` & `LiveVoiceCallModal.tsx` (contraste corrigé, `vitest`) ; flux audio réel `gemini-3.8-live` non joué en live (`NV`). |

- **Moyenne stricte globale (25 fonctionnalités F-001 à F-025)** : **`69,6 / 100`** (`1 740 / 2 500`, `P5=0` partout).
- **Moyenne stricte sur le cœur MVP P0 (20 fonctionnalités F-001 à F-020)** : **`76,0 / 100`** (`1 520 / 2 000`).

## 3. Extensions Lots B / C / D unifiées (v2.2 – v2.5.1)

Les modules montés via `backend/app/extensions.py` et intégrés dans `apps/web/app/page.tsx` sont validés sur les jalons P1–P4 (P5 = 0 tant que `k6`/PRA reste `NV`) :
- **Brain, FSRS-6, Carnet d'erreurs, Rétro-planning & Active Recall / Feynman (`app.brain.routes`)** : **80 / 100** (`test_iso_v2_5_hardening.py` RLS `008`, `test_active_recall_stem_acronyms_strict_50pct_method_and_distress_route`, `vitest` PASS).
- **Vérificateur & Solveur CAS/CAG AST pur (`app.cas.routes`)** : **80 / 100** (sans `eval()`, `-x^2`, polynomial 1er/2nd degré, dérivées, unités SI, bornes de nœuds AST, CAG local).
- **Banque d'épreuves & Compositions APC (`app.exam_bank.routes`, `app.compositions.routes`)** : **80 / 100** (`paper_id` autoritaire, statut apprenant `'submitted'`, `UPDATE` restreint en base, RLS `008`, copies jusqu'à 8 pages + purge RGPD).
- **Fiches de révision (`app.study_sheets.routes`) & Schémas / Wikimedia / Mini-labos STEM (`app.media_search.routes`)** : **80 / 100** (`ai_guards` unifiés, fail-closed prod, Wikimedia `safesearch` HTTPS, 4 mini-labos HTML5/SVG natifs et gouvernance PhET `CC BY-NC 4.0` avec `COMMERCIAL_MODE` et `NEXT_PUBLIC_ENABLE_PHET_EMBED=false`).

## 4. État des 4 Gates de mise en production (CDC §15.4)

1. **Qualité citations / Recall@5 / fallback** : **PARTIAL** — vérifié localement avec `LLM_PROVIDER=mock` (`102/102 pytest`) ; reste à mesurer avec LLM réel live + annotateurs humains (`NV` local).
2. **Séparation RLS PostgreSQL 16+** : **PASS** — **49 tables `public`** `ENABLE + FORCE ROW LEVEL SECURITY` (`000` → `008`), **40/40 `verify_sql_migrations.py`**, `test_database_rls.py` + `test_pg16_iso_v2_5_1_rls_privileges_and_gdpr` PASS sur PostgreSQL 16 (PGlite).
3. **Test de charge `k6` (5 000 sessions / 4 h) & PRA** : **NV (Non Vérifiable localement)** — scripts prêts (`tests/load/`, `scripts/verify_restore_pg.sh`), binaires `k6`/`psql` absents localement.
4. **Pilote pédagogique `ΔScore J+7 >= +12 pts` (`>= 30` apprenants)** : **NON DÉMARRÉ**.
