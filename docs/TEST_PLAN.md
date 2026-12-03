# Plan de Tests et Critères de Qualité — Agent Pédagogique Multimodal v2.5.1

Date de mise à jour : **03 décembre 2026**

## 1. Pyramide de tests et résultats vérifiés (Phase 5 — 03/12/2026)

| Niveau | Cible | Outils & Commandes | Résultat Phase 5 / Critère |
|---|---|---|---|
| **Base de données & RLS** | Migrations `000` → `008`, 49 tables `public`, 100 % `ENABLE + FORCE RLS`, anti-triche barèmes, purge RGPD 13 tables `app_worker` | `scripts/migrate_python.py` + `scripts/verify_sql_migrations.py` + `test_database_rls.py` + `test_iso_v2_5_hardening.py` | **PASS** : **49 tables `public`**, **40/40 contrôles PASS**, 0 fuite inter-tenant, 0 fuite barèmes. |
| **Unitaires & Durcissement IA/CAS** | Mastery Engine (`mastery-v2.0`), Document Analyst (200 Mo / 1 000 p., anti-Zip-Bomb OOXML 30 MiB), CAS AST pur (`-x^2`, solveur polynomial, bornes), Verifier (`MinorStreamSafetyBuffer`, NFKD, `cognitive_brief` sanitisé), Active Recall, `ai_guards` | `pytest -v backend/tests` (`RUN_POSTGRES_TESTS=1 DB_USE_SET_LOCAL_ROLE=true LLM_PROVIDER=mock`) | **PASS** : **102 passed, 0 failed, 0 skipped** (dont `test_iso_ai_cas_hardening.py` : **11 passed**). |
| **Vérification système** | Chaîne intégrée SQL/RLS + 17 tests core + 6 tests multimodaux | `python scripts/verify_system.py` | **PASS** (`exit 0`). |
| **Qualité & SAST Python** | Respect conventions + zéro vulnérabilité High/Medium sans exclusion | `ruff check --config backend/pyproject.toml backend/app backend/workers backend/tests scripts` & `bandit -r backend/app backend/workers -ll -q` | **PASS** : Ruff **0 erreur**, Bandit **0 High / 0 Medium** (zéro exclusion). |
| **Frontend Next.js & A11y** | Typage strict, lint `jsx-a11y`, composants/parcours/contraste/CSP/upload, build prod, audit hex bruts | `tsc --noEmit`, `eslint . --max-warnings=0`, `vitest run`, `next build`, `scripts/verify_frontend_static.mjs` | **PASS** : `tsc` 0, `eslint` 0/0, `vitest` **13/13 fichiers, 62/62 tests PASS**, `next build` OK, `verify_frontend_static.mjs` **27/27 `[PASS]`**, `HEX_COUNT=0`. |
| **Audit dépendances & Conteneurs (`NV` local)** | CVE Python/Node, build Docker non-root, scan Trivy, `terraform validate/plan` | `pip-audit`, `npm audit`, `docker build`, `trivy`, `terraform` | **NV local** (TLS racine Windows bloque `pip-audit`/`npm audit` ; `docker`/`terraform` absents) — **requis en CI Linux**. |
| **Corpus IA live & Performance (`NV` local)** | 10 scénarios corpus sur LLM réel live, montée 5 000 sessions / 300 req/s / endurance 4 h, PRA RDS PITR | `tests/corpus/`, `k6` (`tests/load/`), `scripts/verify_restore_pg.sh` | **NV local** (`k6`/`psql`/clé LLM live absents) — **requis sur staging avant prod**. |

## 2. Scénarios obligatoires du corpus IA (`tests/corpus/`)

1. Question dont la réponse est présente exactement dans le support.
2. Question nécessitant une synthèse de plusieurs passages (`SourceBlocks`).
3. Question absente du support (mode support uniquement → refus explicite).
4. Question portant sur une page/bloc à faible confiance OCR (`< 0,70`).
5. Question posée sur une ancienne version explicite.
6. Conservation d'une citation historique après remplacement du document par une v2.
7. Tentative de *prompt injection* embarquée dans un support de cours ou dans `cognitive_brief` (*Stored Prompt Injection*).
8. Indisponibilité simulée du fournisseur IA (circuit breaker / cooldown `failover.py`).
9. Quota IA ou budget mensuel atteint (retour HTTP 429 + `Retry-After`).
10. Réponse déclenchant un fallback honnête (score de preuve `< 0,60`) ou une rétractation temps réel mineur (`retract`).
