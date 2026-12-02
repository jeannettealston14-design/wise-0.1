# État d'Avancement du Projet — Agent Pédagogique Multimodal v2.1

Date de mise à jour : 02 décembre 2026

> Règle stricte d'audit :
> - **PASS** : vérifié par exécution réelle et reproductible sur ce poste le 02/12/2026.
> - **PARTIAL** : implémenté et testé côté code/contrat, validation complémentaire dépendante d'un outil ou environnement externe absent localement.
> - **NON VÉRIFIABLE LOCALEMENT** : non exécutable sans infrastructure staging, LLM externe en production ou protocole humain terrain.

## 1. Architecture unifiée (Décision utilisateur confirmée)

- **Produit officiel unifié** : `apps/web/app/page.tsx` sert de nouveau l'interface officielle v2.0/v2.1 raccordée à l'API FastAPI (`/api/v1/*`) + PostgreSQL 16 RLS (`backend/app/main.py`).
- **Prototype local WISE isolé** : conservé intact sans suppression à des fins de référence/local dev sur la route dédiée `/wise` (`apps/web/app/wise/page.tsx`) et les modules `apps/web/wise/*`, `backend/app/wise_*.py`, `backend/app/local_dev_server.py`.

## 2. Synthèse des exécutions réelles vérifiées (02/12/2026)

| Contrôle exécuté | Commande / Périmètre | Résultat observé |
|---|---|---|
| Migrations PostgreSQL 16 (PGlite WASM) | `scripts/migrate_python.py` (`000` → `004`) | **PASS** (`MIGRATE_EXIT: 0`) — 39 tables, 100 % `ENABLE + FORCE ROW LEVEL SECURITY` |
| Vérificateur statique SQL/RLS | `scripts/verify_sql_migrations.py` | **PASS** (`18/18 PASS`) |
| Suite complète backend `pytest` | `RUN_POSTGRES_TESTS=1 DB_USE_SET_LOCAL_ROLE=true REDIS_URL="" LLM_PROVIDER=mock pytest -v backend/tests` | **PASS** (**42/42 tests réussis** en 24,13 s, `PYTEST_EXIT: 0`) |
| Dont isolation RLS & anti-triche PG16 | `backend/tests/test_database_rls.py` | **PASS** (3/3 : cloisonnement multi-tenant + `InsufficientPrivilege` sur corrigés) |
| Dont durcissement ISO v2.1 intégré | `backend/tests/test_iso_hardening_v2_1.py` | **PASS** (6/6 : fail-fast prod, lockout 429, refresh reuse, F-017 confirmation mineur, `ws_ticket`, budget 429, upload 413, purge RGPD 90j) |
| Dont E2E pédagogique API + PG16 | `backend/tests/test_api_e2e.py` | **PASS** (1/1 : boucle F-001..F-020 avec citations `SourceBlock` vérifiées) |
| Dont moteurs & multimodal stdlib/FFmpeg | `test_core_engines_stdlib.py` (17), `test_multimodal_extensions.py` (6), `test_wise_v1_specs.py` (9) | **PASS** (32/32) |
| Lint backend | `ruff check --config backend/pyproject.toml backend/app backend/workers backend/tests` | **PASS** (`All checks passed!`, `RUFF_EXIT: 0`) |
| SAST sécurité Python | `bandit -r backend/app backend/workers -x "backend/app/local_dev_server.py,backend/app/wise_*.py" -ll -q` | **PASS** (**0 High, 0 Medium**, `BANDIT_EXIT: 0`) |
| Audit vulnérabilités Python `.venv` | `pip-audit --local` | **0 CVE dans les paquets applicatifs runtime** ; signale `pip 26.1.2` (`PYSEC-2026-3721`, fix `26.2.0` — outil installateur `.venv`, `PIP_AUDIT_EXIT: 1`) |
| Typage TypeScript frontend | `tsc --noEmit` (`apps/web`) | **PASS** (`TSC_EXIT=0`, 0 erreur) |
| Lint & accessibilité ESLint (`jsx-a11y`) | `eslint . --max-warnings=0` (`apps/web`) | **PASS** (`ESLINT_EXIT=0`, 0 erreur, 0 warning) |
| Tests unitaires UI & A11y Vitest | `vitest run` (`apps/web`) | **PASS** (**2/2 fichiers, 9/9 tests**, `VITEST_EXIT=0`) |
| Build production Next.js | `next build` (`apps/web`) | **PASS** (`BUILD_EXIT=0`, CSS compilé contenant `28` règles `emerald-`) |
| Contrôle statique UI officielle (`page.tsx`, `layout.tsx`, `globals.css`, `components/`, `features/`) | Script d'inspection Python (18 fichiers) | `0` `<div onClick>`, `0` `alert()`/`confirm()`, `0` hex en dur dans composants/features (`#3730a3` uniquement dans `viewport.themeColor`), `7` `htmlFor`, `97` `aria-*`, `20` `role=`, `123` `dark:`, PWA icons + `sw.js` présents |

## 3. Gates externes / staging restant non vérifiables localement

Les éléments suivants n'ont **pas** été exécutés sur ce poste et restent obligatoires avant toute ouverture en production :
1. **Conteneurs & IaC live** : `docker`, `psql` et `terraform` étant absents de ce poste Windows, le build réel des images Docker (`Dockerfile.backend`, `Dockerfile.web`), `terraform validate/plan/apply`, les scans image/Gitleaks CI et `scripts/verify_restore_pg.sh` doivent être joués en CI/staging AWS.
2. **Test de charge & PRA** : campagne `k6` (5 000 sessions / 300 req/s / endurance 4 h) et test réel de restauration PITR RDS (RPO/RTO).
3. **OCR Tesseract & ASR/Audio externes** : binaire `tesseract` absent localement (`F-006`) ; transcription ASR/diarisation externe (`F-022`, `F-024`) et session audio temps réel `gemini-3.8-live` (`F-025`) non testées contre les fournisseurs live.
4. **Validation scientifique, sécurité et UX terrain** : évaluation corpus sur LLM réel avec annotations d'enseignants, test d'intrusion externe (OWASP Top 10 / IAM), revue ergonomique utilisateurs réels (ISO 9241-210) et pilote pédagogique J+7 (`>= 30` apprenants, `ΔScore >= +12 pts`).
