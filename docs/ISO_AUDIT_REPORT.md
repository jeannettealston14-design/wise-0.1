# Rapport d'Audit Strict Avant / Après (Normes ISO, Fonctionnalités & Design) — v2.5.1

Date d'audit : **03 décembre 2026** (Phase 5 / Phase 6)  
Cible : `C:\Users\USER\Downloads\agent-pedagogique` (branche `feat/wise-design-v3`)  
Méthode : **notation binaire stricte par preuves directes vérifiables uniquement** (zéro heuristique, zéro point sur intention ou code non exécuté ; tout contrôle dépendant d'un binaire, service ou protocole terrain absent localement reste classé **`NV` = `0`**).

---

## 1. Synthèse comparative Avant (v2.1 / initial) → Après (v2.5.1)

| Axe d'évaluation | Barème strict | Initial (audit 02/12) | v2.1 (02/12) | Après v2.5.1 (03/12) | Verdict honnête |
|---|---|---:|---:|---:|---|
| **1. Maturité de production ISO** | 25 contrôles binaires × 4 pts (`0` si NC ou NV) | **0 / 100** *(rejet)* / **20 / 100** *(brut 5/25)* | **80 / 100** *(39 tables, 42 `pytest`)* | **80 / 100** *(20 C / 0 NC bloquante / 5 NV — sur périmètre étendu 49 tables, 102 `pytest`, SEC-10..SEC-17)* | **>= 70/100 atteint** — Toutes les non-conformités applicatives et RLS/IA/RGPD v2.5.1 (SEC-10..17) sont fermées et prouvées ; les 5 contrôles externes non vérifiables localement (`docker`/`trivy`/`pip-audit`/`npm audit`, `terraform`, `k6`/PRA, LLM réel live, pilote J+7) restent strictement à `0` (`NV`). |
| **2. Design / UI / UX (`ISO 9241 / WCAG 2.1 AA`)** | 10 critères binaires × 10 pts | **0 / 100** | **90 / 100** *(9 `vitest`)* | **90 / 100** *(9/10 vérifiés, 1/10 NV — 62 `vitest`, 27/27 statique, `HEX_COUNT=0`)* | **>= 70/100 atteint** — UI officielle unifiée Design System WISE v3 OKLCH (`--wise-*`, `#081028`), contraste `LiveVoiceCallModal` corrigé, 0 hex brut, 0 erreur/warning ; reste la validation UX humaine terrain (`ISO 9241-210`). |
| **3. Fonctionnalités (`F-001` à `F-025` + Lots B/C/D)** | 5 jalons × 20 pts (`P5=0` partout sans `k6`/PRA) | **2,4 / 100** *(global 25)* | **69,6 / 100** *(global 25)* — **76,0 / 100** *(MVP P0)* | **69,6 / 100** *(socle F-001..F-025)* — **76,0 / 100** *(MVP P0)* + **Lots B/C/D validés P1–P4** | **MVP P0 >= 70/100 (76,0)** ; `P5 = 0` maintenu honnêtement partout faute de `k6`/PRA réel, et `NV` conservé pour `tesseract` (`F-006`), ASR réel (`F-022`/`F-024`), `D-06` (`F-023`) et audio live `gemini-3.8-live` (`F-025`). |

---

## 2. Preuves d'exécution réelles observées (Phase 5 — 03/12/2026)

| Outil / Vérification | Commande exécutée | Résultat réel exact |
|---|---|---|
| Migrations PostgreSQL 16 (PGlite) | `scripts/migrate_python.py` (`000` → `008_v2_5_1_iso_hardening.sql`) | **PASS** — **49 tables `public`** créées, **100 % `ENABLE + FORCE ROW LEVEL SECURITY`** |
| Vérificateur statique SQL/RLS | `scripts/verify_sql_migrations.py` | **PASS** (**40/40 contrôles PASS**) |
| Suite complète tests backend | `RUN_POSTGRES_TESTS=1 DB_USE_SET_LOCAL_ROLE=true LLM_PROVIDER=mock pytest -v backend/tests` | **PASS** — **102 passed, 0 failed, 0 skipped** (incluant `test_iso_v2_5_hardening.py` et `test_iso_ai_cas_hardening.py` revalidé `11 passed` après retrait d'un import inutilisé) |
| Vérification système intégrée | `scripts/verify_system.py` | **PASS** (`exit 0` : SQL/RLS + 17 tests core + 6 tests multimodaux) |
| Lint backend | `ruff check --config backend/pyproject.toml backend/app backend/workers backend/tests scripts` | **PASS** (`All checks passed!`, **0 erreur**) |
| SAST sécurité Python | `bandit -r backend/app backend/workers -ll -q` *(zéro exclusion)* | **PASS** (**0 High, 0 Medium**) |
| Typage TypeScript frontend | `tsc --noEmit` (`apps/web`) | **PASS** (**0 erreur**) |
| Lint & A11y ESLint | `eslint . --max-warnings=0` (`apps/web`) | **PASS** (**0 erreur, 0 warning**) |
| Tests UI & A11y Vitest | `vitest run` (`apps/web`) | **PASS** (**13/13 fichiers, 62/62 tests PASS**) |
| Build production Next.js | `next build` (`apps/web`) | **PASS** (`Compiled successfully`, `proxyTimeout: 600000`, `middlewareClientMaxBodySize: "210mb"`) |
| Contrôle statique frontend | `scripts/verify_frontend_static.mjs` | **PASS** (**27/27 `[PASS]`**) |
| Audit hex bruts & unification UI | Scan `apps/web/components` & `apps/web/features` | **PASS** (`HEX_COUNT=0`, **0 `<div onClick>`**, Design System v3 OKLCH `--wise-*`, thème `#081028`, contraste `LiveVoiceCallModal` corrigé, suppression `/wise` & `local_dev_server.py`) |

---

## 3. Détail Axe 1 — Maturité de Production ISO (`80 / 100`)

| Norme ISO | Score Avant *(brut)* | Score v2.1 | Score v2.5.1 | Contrôles `C` (4 pts) vs `NV` (0 pt) |
|---|---:|---:|---:|---|
| **ISO/IEC 12207** *(Cycle de vie, Build, CI)* | 4 / 20 | 16 / 20 | **16 / 20** | **C (4×4=16)** : unification complète (suppression `/wise`), `tsc`/`eslint`/`vitest` (62/62)/`next build`/`verify_frontend_static.mjs` (27/27) verts, 102/102 `pytest`, `verify_system.py` exit 0, `ruff` 0.<br>**NV (0)** : binaire `docker` absent localement (`docker build` + `trivy` non exécutés) ; `pip-audit` & `npm audit` bloqués par vérification certificat TLS racine sur ce poste Windows (à vérifier en CI GitHub Actions). |
| **ISO/IEC 25010** *(Qualité produit & Architecture)* | 4 / 20 | 20 / 20 | **20 / 20** | **C (5×4=20)** : migrations `000..008` (49 tables `public`, 100 % `ENABLE+FORCE RLS`, 40/40 `verify_sql_migrations.py`), streaming 200 Mo `SpooledTemporaryFile` + `asyncio.to_thread` + `StreamingResponse`, anti-Zip-Bomb OOXML 30 MiB XML, CAS AST Python pur sans `eval()`, embeddings hors TX par lots de 100. |
| **ISO/IEC 27001 / 27002** *(Sécurité)* | 4 / 20 | 20 / 20 | **20 / 20** | **C (5×4=20)** : `SEC-01` à `SEC-17` vérifiés (`008` RLS multi-tenant + `paper_id` autoritaire anti-triche, streaming/RFC 5987/authz avant écriture, `ws_ticket` `GETDEL`, sanitisation `cognitive_brief`, `ai_guards` Lot C, purge RGPD 13 tables `app_worker` + S3, retrait `refresh_token` de `sessionStorage`, `X-Org-Id` 400/403, CSP sans wildcard, `bandit -ll` 0 High/Medium sans exclusion). |
| **ISO/IEC 20000-1** *(SRE, IaC, PRA)* | 0 / 16 | 8 / 16 | **8 / 16** | **C (2×4=8)** : `/api/v1/metrics` protégé + OTel, budget IA bloquant `429`, tâche EventBridge quotidienne `gdpr-purge` définie en Terraform.<br>**NV (2×0)** : binaire `terraform` absent localement (`terraform validate/plan` non exécuté) ; campagne `k6` 5 000 sessions/4 h et test réel de restauration RDS PITR non exécutés. |
| **ISO/IEC 42001** *(Gouvernance IA)* | 4 / 16 | 8 / 16 | **8 / 16** | **C (2×4=8)** : AIIA v2.5.1 mise à jour (`docs/AI_IMPACT_ASSESSMENT.md`), `ai_guards` unifiés sur Lots B/C/D, chaîne mineurs `retract`/buffer NFKD, court-circuit `verify_and_ground_response`, failover Live Voice (`failover.py`), gouvernance PhET `CC BY-NC 4.0` (`COMMERCIAL_MODE`, embed off par défaut).<br>**NV (2×0)** : validation corpus sur LLM réel live (sans clé externe live) non exécutée ; pilote terrain J+7 non démarré. |
| **ISO 9001** *(Maîtrise documentaire)* | 4 / 8 | 8 / 8 | **8 / 8** | **C (2×4=8)** : resynchronisation intégrale Phase 6 des 15 documents de référence (`README.md`, `PROJECT_STATUS.md`, `ISO_AUDIT_REPORT.md`, `SECURITY_REPORT.md`, `AI_IMPACT_ASSESSMENT.md`, `DATABASE.md`, `API.md`, `ARCHITECTURE.md`, `DECISIONS.md`, `TEST_PLAN.md`, `DEPLOYMENT.md`, `ACCEPTANCE_REPORT.md`, `KNOWN_ISSUES.md`, `WISE_FONCTIONNALITES_ROADMAP.md`, `RUNBOOK_INCIDENT.md`) alignés exactement aux preuves Phase 5 du 03/12/2026. |
| **TOTAL** | **20 / 100** *(strict : **0 / 100**)* | **80 / 100** | **80 / 100** | **20 Conformes / 0 Non conforme bloquante / 5 Non vérifiables localement (`NV`)** |

---

## 4. Détail Axe 2 — Design / UI / UX (`90 / 100`)

| # | Critère Design / Norme ISO | Avant | Après v2.5.1 | Preuve mesurée (03/12/2026) |
|---|---|---:|---:|---|
| 1 | Build CSS & compilation UI | 0 | **10 / 10** | `tsc --noEmit` = 0, `eslint --max-warnings=0` = 0, `next build` = `Compiled successfully` (`proxyTimeout: 600000`, `middlewareClientMaxBodySize: "210mb"`). |
| 2 | Design System & Tokens | 0 | **10 / 10** | Design System WISE v3 OKLCH (`--wise-*`), thème `#081028`, primitives `components/ui/*`, `HEX_COUNT=0` dans `apps/web/components` et `apps/web/features`. |
| 3 | Cohérence identitaire & unicité UI | 0 | **10 / 10** | Application 100 % unifiée sous FastAPI + Next.js (`apps/web/app/page.tsx`) ; prototype `/wise` et `local_dev_server.py` supprimés. |
| 4 | Maintenabilité composants UI | 0 | **10 / 10** | UI découpée en espaces modulaires (`dashboard`, `study`, `tutor`, `assessments`, `concours`, `live-voice`), `0` `<div onClick>`, `verify_frontend_static.mjs` **27/27 `[PASS]`**. |
| 5 | Accessibilité formulaires & sémantique | 0 | **10 / 10** | `eslint-plugin-jsx-a11y` (`--max-warnings=0`) = 0 warning, `aria-*`, `role=`, labels et skip link vérifiés. |
| 6 | Accessibilité clavier & modales | 0 | **10 / 10** | `Modal` (`role="dialog"`, `aria-modal`, `Escape`, focus-trap) et contraste `LiveVoiceCallModal` corrigés et vérifiés par Vitest. |
| 7 | Contraste, thème & préférences OS | 0 | **10 / 10** | Tokens OKLCH haut contraste clair/sombre (`#081028`), bascule de thème dans `AppShell`, `@media (prefers-reduced-motion: reduce)`. |
| 8 | PWA & Mobile-first | 0 | **10 / 10** | `manifest.json` + icônes + `sw.js` + `ServiceWorkerRegister.tsx` vérifiés. |
| 9 | Tests automatisés UI / A11y | 0 | **10 / 10** | `vitest run` : **13/13 fichiers, 62/62 tests PASS**. |
| 10 | Validation UX centrée utilisateur (`ISO 9241-210`) | 0 | **0 / 10** | `NV` — aucun test d'ergonomie auprès d'utilisateurs réels réalisé localement. |
| | **TOTAL DESIGN** | **0 / 100** | **90 / 100** | **9 / 10 critères validés** |

---

## 5. Détail Axe 3 — Fonctionnalités (`F-001` à `F-025` & Lots B/C/D)

Voir matrice complète dans [ACCEPTANCE_REPORT.md](file:///C:/Users/USER/Downloads/agent-pedagogique/docs/ACCEPTANCE_REPORT.md) :
- **Moyenne MVP P0 (`F-001` à `F-020`)** : **`76,0 / 100`** (inchangée sous barème strict tant que `P5 = 0` faute de `k6`/PRA réel).
- **Moyenne globale (`F-001` à `F-025`)** : **`69,6 / 100`**, avec Lots B/C/D (`brain`/FSRS-6/`active_recall`, `cas`, `compositions`/`exam_bank`, `study_sheets`, `media_search` & 4 mini-labos natifs) validés sur les jalons P1–P4 (102/102 `pytest`, 62/62 `vitest`, 49 tables RLS).
