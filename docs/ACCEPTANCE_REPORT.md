# Rapport de Recette Strict — Agent Pédagogique Multimodal v2.1

Date : 02 décembre 2026

> **Verdict global factuel** : Suite au durcissement v2.1 et à l'exécution intégrée sur PostgreSQL 16 (PGlite WASM), FastAPI et Next.js 15, le socle officiel unifié passe **42/42 tests `pytest` (dont RLS, anti-triche et E2E)**, **Ruff (0 erreur)**, **Bandit `-ll` (0 High/Medium)**, **`tsc --noEmit` (0 erreur)**, **`eslint --max-warnings=0` (0 erreur/warning)**, **`vitest` (9/9)** et **`next build` (CSS `emerald-` vérifié)**.
> Toutefois, le dépôt reste au statut **PRÉ-STAGING LOCAL VALIDÉ / NON PRÊT POUR PRODUCTION** tant que les gates externes obligatoires (Docker/Terraform live, `k6` 5 000 sessions + endurance 4 h, restauration RDS PITR, LLM réel, OCR `tesseract`, pentest et pilote J+7 ≥ 30 apprenants) n'ont pas été exécutés.

## 1. Barème strict des jalons (5 × 20 pts = 100 pts)

- **P1 (20)** : Logique métier complète et exécutée sans brique factice/morte bloquante.
- **P2 (20)** : Intégration FastAPI + PostgreSQL 16 + RLS réellement exécutée et verte.
- **P3 (20)** : Intégration frontend branchée dans `apps/web/app/page.tsx` avec `tsc`, `eslint` et `vitest` verts.
- **P4 (20)** : Contrôles sécurité/gouvernance ISO 27001 / 42001 vérifiés sans faille critique/majeure.
- **P5 (20)** : Opérabilité production ISO 20000-1 (charge `k6`, endurance 4 h, PRA RDS prouvés) — **`0` sur toutes les fonctionnalités à ce stade**.

## 2. Matrice de traçabilité (F-001 à F-025)

| ID | Prio | Fonctionnalité | P1 | P2 | P3 | P4 | P5 | Note / 100 | Preuves exécutées & Limites honnêtes |
|---|---|---|---:|---:|---:|---:|---:|---:|---|
| F-001 | P0 | Compte, JWT, vérif e-mail, lockout, refresh reuse, cookies `HttpOnly` | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_api_e2e.py`, `test_iso_hardening_v2_1.py` (429 lockout, 401 family revoke, `apm_access_token`), `AuthView.tsx`, `core/email.py`. OIDC fédéré non câblé ; `k6`/PRA absents. |
| F-002 | P0 | Rôles & Organisations (RBAC) | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_database_rls.py`, `test_iso_hardening_v2_1.py`, `AppShell.tsx` (`design-system-a11y.test.tsx`). |
| F-003 | P0 | Cours, objectifs, DAG, invitations, analytics | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_api_e2e.py`, `test_core_engines_stdlib.py` (DAG), `003` (`app.is_course_member`), `page.tsx` + `TeacherParentAdmin.tsx`. |
| F-004 | P0 | Import documents & quarantaine (chunked 1 MiB, `defusedxml`, ClamAV) | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_iso_hardening_v2_1.py` (HTTP 413, ClamAV fail-closed prod), `test_api_e2e.py`, `LibraryAndViewer.tsx`. Démon ClamAV live absent localement. |
| F-005 | P0 | Versionnement immuable & stockage privé | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_iso_hardening_v2_1.py` (`is_relative_to` traversal block), triggers PG16 `002`/`003` migrés, S3 `IfNoneMatch="*"`. |
| F-006 | P0 | OCR imprimé & calibration seuils | 0 | 0 | 20 | 20 | 0 | **40 / 100** | Politique `<0.70` testée (`test_core_engines_stdlib.py`), UI branchée, **mais binaire `tesseract` absent localement** (OCR image réel non exécuté). |
| F-007 | P0 | Matérialisation `SourceBlock` & offsets | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_core_engines_stdlib.py`, persistance PG16 vérifiée dans `test_api_e2e.py`, `LibraryAndViewer.tsx`. |
| F-008 | P0 | RAG hybride FTS `french` + `pgvector` + RRF | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_api_e2e.py` (PG16 + `vector`), embeddings fail-closed prod (`test_iso_hardening_v2_1.py`), `TutorWorkspace.tsx`. Eval LLM réel non exécutée. |
| F-009 | P0 | Citations vérifiées & signalement | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_api_e2e.py` (`citations >= 1`), `critic.py`, `TutorWorkspace.tsx` (`/citations/{id}/flag`). |
| F-010 | P0 | Refus / nuance hors corpus & anti-injection | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_core_engines_stdlib.py` (0 % non sourcé local + neutralisation injection), `TutorWorkspace.tsx`. |
| F-011 | P0 | Tuteur IA (`Explique-moi` / `Guide-moi`) & SSE progressif | 20 | 20 | 20 | 20 | 0 | **80 / 100** | Architecture 3 phases Tx1/LLM/Tx2 + SSE incrémental + `test_api_e2e.py` (`LLM_PROVIDER=mock`), `TutorWorkspace.tsx`. Qualité pédagogique LLM réel à évaluer en pilote. |
| F-012 | P0 | Dialogue socratique | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_socratic_dialogue_rules_and_direct_switch`, `TutorWorkspace.tsx` (`vitest` PASS). |
| F-013 | P0 | Génération quiz/diagnostics sourcés | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_iso_hardening_v2_1.py` (V/F équilibrés + distracteurs multi-blocs), `test_api_e2e.py`, `AssessmentsAndMastery.tsx`. |
| F-014 | P0 | Correction formative (déterministe + ouverte insensible aux accents) | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `test_iso_hardening_v2_1.py` + `test_core_engines_stdlib.py` + anti-triche `test_database_rls.py`, `AssessmentsAndMastery.tsx`. |
| F-015 | P0 | Mastery Engine déterministe (`mastery-v2.0`) | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `TestMasteryEngineV2`, RLS/DB PG16, `page.tsx` + `AssessmentsAndMastery.tsx` (`vitest`). |
| F-016 | P0 | Remédiation ciblée 3 étapes + J+1/J+3/J+7 | 20 | 0 | 20 | 20 | 0 | **60 / 100** | Logique 3 étapes complétée (`mastery/routes.py`) et UI branchée, mais endpoint `/remediation/plan` non appelé directement en E2E PG16. |
| F-017 | P0 | Protection mineurs & confirmation lien parent | 20 | 20 | 20 | 20 | 0 | **80 / 100** | Faille corrigée et prouvée en E2E PG16 (`pending` -> confirmation élève -> `active` -> consentement `granted`), `ParentConsentSpace`. |
| F-018 | P0 | Cloisonnement multi-tenant RLS PostgreSQL 16 | 20 | 20 | 20 | 20 | 0 | **80 / 100** | 39 tables `FORCE ROW LEVEL SECURITY` migrées (`000`..`004`), `test_database_rls.py` **3/3 PASS**. |
| F-019 | P0 | File asynchrone (`SKIP LOCKED` / SQS) & DLQ | 20 | 0 | 20 | 20 | 0 | **60 / 100** | `workers/runner.py` + UI DLQ (`TeacherParentAdmin.tsx`) implémentés/lintés ; E2E a utilisé `process_sync=true` (boucle worker asynchrone non jouée en test PG16). |
| F-020 | P0 | Observabilité Prometheus/OTel, quotas UTC Redis, budget IA 100 %, purge RGPD | 20 | 20 | 20 | 20 | 0 | **80 / 100** | `/api/v1/metrics` protégé, blocage budget 429, purge RGPD 90j exécutés en E2E (`test_iso_hardening_v2_1.py`). Charge `k6` non exécutée. |
| F-021 | P1 | Import Excel `.xlsx` sans macros | 20 | 0 | 20 | 20 | 0 | **60 / 100** | `test_multimodal_extensions.py` PASS + UI `.xlsx` branchée ; upload `.xlsx` non rejoué via endpoint PG16. |
| F-022 | P1 | Audio horodaté & diarisation | 0 | 0 | 20 | 20 | 0 | **40 / 100** | Segmentation WAV FFmpeg testée et repli Gemini ASR ajouté, mais sans ASR/diarisation réel exécuté (`confidence=None` honnête) ni E2E audio PG16. |
| F-023 | P1 | Import par URL HTTPS anti-SSRF | 0 | 0 | 0 | 20 | 0 | **20 / 100** | Validateur SSRF testé (`test_core_engines_stdlib.py`), fonctionnalité reportée par décision `D-06`. |
| F-024 | P2 | Vidéo horodatée & images-clés | 0 | 0 | 20 | 20 | 0 | **40 / 100** | Extraction images-clés MP4 FFmpeg testée en unitaire + UI prête, mais sans ASR vidéo externe ni E2E PG16. |
| F-025 | P2 | Appel vocal live bidirectionnel | 0 | 20 | 20 | 20 | 0 | **60 / 100** | Session, `ws_ticket`, rejet `?token=` (4401) et timeout exécutés en E2E PG16 + `LiveVoiceCallModal.tsx` (`vitest`), mais flux audio réel `gemini-3.8-live` non testé en live. |

- **Moyenne stricte globale (25 fonctionnalités F-001 à F-025)** : **`69,6 / 100`** (`1 740 / 2 500`, contre `2,4 / 100` initialement).
- **Moyenne stricte sur le cœur MVP P0 (20 fonctionnalités F-001 à F-020)** : **`76,0 / 100`** (`1 520 / 2 000`, contre `2,0 / 100` initialement).

## 3. Prototype local WISE (isolé sur `/wise`)

Conservé sur `apps/web/app/wise/page.tsx` pour usage local dev ; hors périmètre production (`test_wise_v1_specs.py` : **9/9 PASS**, paiements Mobile Money simulés).

## 4. État des 4 Gates de mise en production (CDC §15.4)

1. **Qualité citations / Recall@5 / fallback** : **PARTIAL** — vérifié localement avec `LLM_PROVIDER=mock` (`test_core_engines_stdlib.py` + `test_api_e2e.py`) ; reste à mesurer avec LLM réel + annotateurs humains.
2. **Séparation RLS PostgreSQL 16+** : **PASS** — `39` tables `ENABLE + FORCE ROW LEVEL SECURITY`, `test_database_rls.py` **3/3 PASS** sur PostgreSQL 16 (PGlite).
3. **Test de charge `k6` (5 000 sessions / 4 h) & PRA** : **NON VÉRIFIABLE LOCALEMENT** — scripts prêts (`tests/load/`, `scripts/verify_restore_pg.sh`), binaires `k6`/`psql` absents localement.
4. **Pilote pédagogique `ΔScore J+7 >= +12 pts` (`>= 30` apprenants)** : **NON DÉMARRÉ**.
