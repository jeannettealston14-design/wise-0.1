# État d'Avancement du Projet — Agent Pédagogique Multimodal v2.5.1

Date de mise à jour : **03 décembre 2026**  
Branche : `feat/wise-design-v3`

> Règle stricte d'audit :
> - **PASS** : vérifié par exécution réelle et reproductible sur ce poste le 03/12/2026 (Phase 5).
> - **PARTIAL** : implémenté et testé côté code/contrat, validation complémentaire dépendante d'un outil ou environnement externe absent localement.
> - **NV (Non Vérifiable localement)** : non exécutable sans infrastructure staging, LLM externe live ou protocole humain terrain.

## 1. Architecture unifiée

- **Produit officiel unique** : `apps/web/app/page.tsx` sert l'interface unifiée **v2.5.1** (Design System WISE v3 OKLCH `--wise-*`, thème `#081028`, espaces modulaires Dashboard, Study/Brain/CAS, Tutorat/Whiteboard/Labos, Évaluations/Concours APC, Bibliothèque 200 Mo, Enseignant, Parent, Admin) raccordée directement à l'API FastAPI (`/api/v1/*`) + PostgreSQL 16 RLS (`backend/app/main.py` et `backend/app/extensions.py`).
- **Suppression du prototype `/wise`** : le prototype antérieur (`apps/web/app/wise/page.tsx`, `backend/app/local_dev_server.py`, `backend/app/wise_*.py`) n'existe plus ; toute l'application repose sur un unique socle unifié.

## 2. Synthèse des exécutions réelles vérifiées (Phase 5 — 03/12/2026)

| Contrôle exécuté | Commande / Périmètre | Résultat observé |
|---|---|---|
| Migrations PostgreSQL 16 (PGlite) | `scripts/migrate_python.py` (`000` → `008_v2_5_1_iso_hardening.sql`) | **PASS** — **49 tables `public`**, **100 % `ENABLE + FORCE ROW LEVEL SECURITY`** |
| Vérificateur statique SQL/RLS | `scripts/verify_sql_migrations.py` | **PASS** (**40/40 contrôles PASS**) |
| Suite complète backend `pytest` | `RUN_POSTGRES_TESTS=1 DB_USE_SET_LOCAL_ROLE=true LLM_PROVIDER=mock pytest -v backend/tests` | **PASS** (**102 passed, 0 failed, 0 skipped**) — couvre socle v1–v2.2, Lots B/C/D, upload 200 Mo, `test_iso_v2_5_hardening.py` et `test_iso_ai_cas_hardening.py` (revalidé **11 passed** après retrait d'un import inutilisé) |
| Script de vérification système | `scripts/verify_system.py` | **PASS** (`exit 0` : SQL/RLS + 17 tests core + 6 tests multimodaux) |
| Lint backend | `ruff check --config backend/pyproject.toml backend/app backend/workers backend/tests scripts` | **PASS** (`All checks passed!`, **0 erreur**) |
| SAST sécurité Python | `bandit -r backend/app backend/workers -ll -q` *(zéro exclusion)* | **PASS** (**0 High, 0 Medium**) |
| Typage TypeScript frontend | `tsc --noEmit` (`apps/web`) | **PASS** (**0 erreur**) |
| Lint & accessibilité ESLint | `eslint . --max-warnings=0` (`apps/web`) | **PASS** (**0 erreur, 0 warning**) |
| Tests unitaires UI & A11y Vitest | `vitest run` (`apps/web`) | **PASS** (**13/13 fichiers, 62/62 tests PASS**) |
| Build production Next.js | `next build` (`apps/web`) | **PASS** (`Compiled successfully`, `proxyTimeout: 600000`, `middlewareClientMaxBodySize: "210mb"`) |
| Contrôle statique frontend | `scripts/verify_frontend_static.mjs` | **PASS** (**27/27 `[PASS]`**) |
| Audit couleurs hex brutes UI | Scan `apps/web/components` et `apps/web/features` | **PASS** (`HEX_COUNT=0`, **0 `<div onClick>`**, Design System v3 OKLCH `--wise-*`, thème `#081028`, contraste `LiveVoiceCallModal` corrigé) |

## 3. Contrôles honnêtement Non Vérifiables localement (`NV`)

Les éléments suivants n'ont **pas** pu être exécutés localement sur ce poste et restent **obligatoires en CI / staging** avant toute ouverture en production :
1. **Conteneurs & scans d'images (`docker` / `trivy`)** : binaire `docker` absent localement ; build réel (`Dockerfile.backend`, `Dockerfile.web`) et scan Trivy/Gitleaks à exécuter en CI Linux.
2. **Infrastructure as Code (`terraform validate/plan`)** : binaire `terraform` absent localement ; validation et plan AWS `eu-west-3` requis en CI.
3. **Audit de dépendances (`pip-audit` & `npm audit`)** : bloqués localement par la vérification du certificat TLS racine sur ce poste Windows ; exécutés dans le pipeline CI GitHub Actions.
4. **Charge & PRA (`k6` & restore shell réel)** : binaire `k6` absent ; campagne 5 000 sessions / 4 h (`tests/load/`) et test réel de restauration PostgreSQL RDS PITR (`scripts/verify_restore_pg.sh`) à lancer sur staging multi-comptes.
5. **IA live, OCR natif & validation terrain** : validation corpus quantitatif sur LLM réel live (sans clé externe live sur ce poste), `tesseract` absent localement (`F-006`), revue d'ergonomie humaine (`ISO 9241-210`) et pilote pédagogique J+7 (`>= 30` apprenants, `ΔScore >= +12 pts`).
