# Rapport d'Audit Strict Avant / Après (Normes ISO, Fonctionnalités & Design)

Date d'audit : **02 décembre 2026**  
Cible : `C:\Users\USER\Downloads\agent-pedagogique`  
Méthode : **notation binaire stricte par preuves directes vérifiables uniquement** (zéro heuristique, zéro point sur intention ou code non exécuté ; tout élément non vérifiable localement reste à `0`).

---

## 1. Synthèse comparative Avant → Après

| Axe d'évaluation | Barème strict | Score initial (audit du 02/12) | Score final (après travaux du 02/12) | Verdict honnête |
|---|---|---:|---:|---|
| **1. Maturité de production ISO** | 25 contrôles binaires × 4 pts (`0` si NC ou NV) | **0 / 100** *(rejet audit)* / **20 / 100** *(ratio brut 5/25)* | **80 / 100** *(20 C / 0 NC bloquante / 5 NV)* | **>= 70/100 atteint** — Pré-staging validé localement ; 5 contrôles externes non vérifiables localement (`docker`, `terraform`, `k6`/PRA, LLM réel, pilote J+7). |
| **2. Design / UI / UX (`ISO 9241 / WCAG 2.1 AA`)** | 10 critères binaires × 10 pts | **0 / 100** | **90 / 100** *(9/10 vérifiés, 1/10 NV)* | **>= 70/100 atteint** — UI officielle unifiée, build/lint a11y/Vitest verts, 0 défaut bloquant ; reste validation UX humaine terrain (ISO 9241-210). |
| **3. Fonctionnalités (`F-001` à `F-025`)** | 5 jalons × 20 pts (`P5=0` partout sans `k6`/PRA) | **2,4 / 100** *(global 25)* | **69,6 / 100** *(global 25)* — **76,0 / 100** *(MVP P0 `F-001`..`F-020`)* | **MVP P0 >= 70/100 (76,0)** ; moyenne globale 25 fonctions à **69,6/100** sous le barème le plus strict (`P5=0` partout, `D-06` reporté sur `F-023`, absence locale `tesseract`/ASR réel/`gemini-3.8-live`). |

---

## 2. Preuves d'exécution réelles observées (02/12/2026)

| Outil / Vérification | Commande exécutée | Résultat réel exact |
|---|---|---|
| Migrations PostgreSQL 16 (PGlite 5439) | `scripts/migrate_python.py` (`000` → `004`) | `MIGRATE_EXIT: 0` — 39 tables créées, 100 % `ENABLE + FORCE ROW LEVEL SECURITY` |
| Vérificateur statique SQL/RLS | `scripts/verify_sql_migrations.py` | `18/18 PASS` |
| Suite tests backend complète | `RUN_POSTGRES_TESTS=1 DB_USE_SET_LOCAL_ROLE=true REDIS_URL="" LLM_PROVIDER=mock pytest -v backend/tests` | **`42 passed in 24.13s`** (`PYTEST_EXIT: 0`) |
| Lint backend | `ruff check --config backend/pyproject.toml backend/app backend/workers backend/tests` | `All checks passed!` (`RUFF_EXIT: 0`) |
| SAST sécurité Python | `bandit -r backend/app backend/workers -x "backend/app/local_dev_server.py,backend/app/wise_*.py" -ll -q` | `0` High, `0` Medium (`BANDIT_EXIT: 0`) |
| Audit paquets Python `.venv` | `pip-audit --local` | `0` vulnérabilité runtime applicative ; `pip 26.1.2` (`PYSEC-2026-3721`, fix `26.2.0`, `PIP_AUDIT_EXIT: 1`) |
| Typage TypeScript frontend | `tsc --noEmit` (`apps/web`) | `TSC_EXIT=0` (`0` erreur vs `13` initialement) |
| Lint & A11y ESLint | `eslint . --max-warnings=0` (`apps/web`) | `ESLINT_EXIT=0` (`0` erreur, `0` warning) |
| Tests UI & A11y Vitest | `vitest run` (`apps/web`) | `VITEST_EXIT=0` (**2/2 fichiers, 9/9 tests**) |
| Build production Next.js | `next build` (`apps/web`) | `BUILD_EXIT=0` ; CSS compilé avec `28` règles `emerald-` |
| Métriques statiques UI officielle | Scan 18 fichiers (`page.tsx`, `layout.tsx`, `globals.css`, `components/`, `features/`) | `0` `<div onClick>`, `0` `alert()`/`confirm()`, `0` hex en dur dans composants/features, `7` `htmlFor`, `97` `aria-*`, `20` `role=`, `123` `dark:`, `3` `#main-content`, PWA `icon-192.svg`/`icon-512.svg`/`sw.js` présents, `pgbouncer/userlist.txt` supprimé |

---

## 3. Détail Axe 1 — Maturité de Production ISO (`80 / 100`)

| Norme ISO | Score Avant *(brut)* | Score Après | Contrôles `C` (4 pts) vs `NV` (0 pt) |
|---|---:|---:|---|
| **ISO/IEC 12207** *(Cycle de vie, Build, CI)* | 4 / 20 | **16 / 20** | **C (4×4=16)** : unification front/back, `tsc`/`eslint`/`vitest`/`next build` verts, packaging `pyproject.toml`/`requirements*.txt` + CI SAST complets, 42/42 `pytest` E2E/PG16.<br>**NV (0)** : binaire `docker` absent localement (`docker build` non exécuté ici). |
| **ISO/IEC 25010** *(Qualité produit & Architecture)* | 4 / 20 | **20 / 20** | **C (5×4=20)** : migrations `000..004` exécutées sur PG16, `psycopg_pool` + découpage Tx1/LLM/Tx2, Redis UTC + SQS/`SKIP LOCKED`, SSE progressif + `defusedxml` + handler 500, Ruff/ESLint à 0 erreur. |
| **ISO/IEC 27001 / 27002** *(Sécurité)* | 4 / 20 | **20 / 20** | **C (5×4=20)** : `validate_production_security()` fail-fast + suppression `pgbouncer/userlist.txt` + non-root Docker ; lockout `429` + refresh reuse + cookies `HttpOnly` + `ws_ticket` + SMTP ; F-017 confirmation mineur + purge RGPD 90j ; ClamAV fail-closed + `is_relative_to` + `/metrics` protégé + Bandit 0 ; `test_database_rls.py` 3/3 PASS sur PG16. |
| **ISO/IEC 20000-1** *(SRE, IaC, PRA)* | 0 / 16 | **8 / 16** | **C (2×4=8)** : `/api/v1/metrics` Prometheus + OTel tracing ; plafond budget IA 100 % bloquant (`429`) + `usage_ledger` WS.<br>**NV (2×0)** : binaire `terraform` absent (`terraform validate/plan` non exécuté localement) ; charge `k6` 5 000 sessions/4 h et test restore DB non exécutés. |
| **ISO/IEC 42001** *(Gouvernance IA)* | 4 / 16 | **8 / 16** | **C (2×4=8)** : Verifier/Critic + provenance `SourceBlock` vérifiés E2E PG16 ; AIIA (`docs/AI_IMPACT_ASSESSMENT.md`) + embeddings fail-closed prod + retries LLM + `/health` Gemini `is_llm_simulated=False`.<br>**NV (2×0)** : évaluation corpus sur LLM réel non exécutée ; pilote humain J+7 non démarré. |
| **ISO 9001** *(Maîtrise documentaire)* | 4 / 8 | **8 / 8** | **C (2×4=8)** : ADR (`DECISIONS.md`) + runbook + rapports synchronisés exactement aux preuves du 02/12/2026 (`PROJECT_STATUS.md`, `ACCEPTANCE_REPORT.md`, `SECURITY_REPORT.md`, `KNOWN_ISSUES.md`, `ISO_AUDIT_REPORT.md`). |
| **TOTAL** | **20 / 100** *(strict : **0 / 100**)* | **80 / 100** | **20 Conformes / 0 Non conforme bloquante / 5 Non vérifiables localement** |

---

## 4. Détail Axe 2 — Design / UI / UX (`90 / 100`)

| # | Critère Design / Norme ISO | Avant | Après | Preuve mesurée |
|---|---|---:|---:|---|
| 1 | Build CSS & compilation UI | 0 | **10 / 10** | `tsc` = 0, `eslint` = 0, `next build` = 0, `28` règles `emerald-` dans le CSS compilé. |
| 2 | Design System & Tokens | 0 | **10 / 10** | `components/ui/*` (`Button`, `Input`, `Textarea`, `Select`, `Card`, `Badge`, `Alert`, `Modal`), `globals.css` variables sémantiques, `Inter` via `next/font/google`, `0` hex en dur dans composants/features. |
| 3 | Cohérence identitaire & unicité UI | 0 | **10 / 10** | `page.tsx` unifié sur FastAPI v2.0+ ; prototype local WISE isolé sur `/wise`. |
| 4 | Maintenabilité composants UI | 0 | **10 / 10** | UI découpée, `0` `<div onClick>`, `0` `alert()`/`confirm()`. |
| 5 | Accessibilité formulaires & sémantique | 0 | **10 / 10** | `7` `htmlFor`, `97` `aria-*`, `20` `role=`, skip link `#main-content`, `eslint-plugin-jsx-a11y` = 0 warning. |
| 6 | Accessibilité clavier & modales | 0 | **10 / 10** | `Modal` (`role="dialog"`, `aria-modal`, `Escape`, focus-trap, restauration focus) vérifié par Vitest (`LiveVoiceCallModal` inclus). |
| 7 | Contraste, thème & préférences OS | 0 | **10 / 10** | `123` classes `dark:`, bascule clair/sombre dans `AppShell`, `@media (prefers-reduced-motion: reduce)`. |
| 8 | PWA & Mobile-first | 0 | **10 / 10** | `manifest.json` + `icon-192.svg` + `icon-512.svg` + `sw.js` + `ServiceWorkerRegister.tsx`. |
| 9 | Tests automatisés UI / A11y | 0 | **10 / 10** | `vitest run` : **9/9 tests PASS** (`app.test.tsx`, `design-system-a11y.test.tsx`). |
| 10 | Validation UX centrée utilisateur (`ISO 9241-210`) | 0 | **0 / 10** | `NV` — aucun test d'ergonomie auprès d'utilisateurs réels réalisé localement. |
| | **TOTAL DESIGN** | **0 / 100** | **90 / 100** | **9 / 10 critères validés** |

*(Notes par écran UI officielle : Socle global `100/100`, Auth/Shell `80/100` (sans UX terrain `D5`), Bibliothèque `80/100`, Tuteur + LiveVoice `80/100`, Évaluations/Mastery + Enseignant/Parent/Admin `80/100` — moyenne écrans actifs `84 / 100`.)*

---

## 5. Détail Axe 3 — Fonctionnalités (`F-001` à `F-025`)

Voir matrice complète dans [ACCEPTANCE_REPORT.md](file:///C:/Users/USER/Downloads/agent-pedagogique/docs/ACCEPTANCE_REPORT.md) :
- **Moyenne MVP P0 (`F-001` à `F-020`)** : **`76,0 / 100`** (contre `2,0 / 100` initialement).
- **Moyenne globale (`F-001` à `F-025`)** : **`69,6 / 100`** (contre `2,4 / 100` initialement), freinée exclusivement par `P5 = 0` sur les 25 fonctions (`k6`/PRA non joués), le report explicite `D-06` de `F-023` (`20/100`), et l'absence locale des moteurs externes `tesseract` (`F-006` = `40/100`), ASR réel (`F-022`/`F-024` = `40/100`) et flux audio live Gemini 3.8 (`F-025` = `60/100`).
