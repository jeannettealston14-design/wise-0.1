# Problèmes Connus, Corrections Apportées et Limites Actuelles

Date de mise à jour : 02 décembre 2026

## 1. Éléments résolus et vérifiés en v2.1 (02/12/2026)

- **Unification architecture UI / Backend** : `apps/web/app/page.tsx` reconnecté à l'API officielle FastAPI v2.0+/PostgreSQL ; prototype local WISE isolé sans perte sur `/wise` (`apps/web/app/wise/page.tsx`).
- **Build & Design System UI** : réinstallation propre de `@next/swc-win32-x64-msvc`, `lucide-react`, `@testing-library/dom`, ESLint 9 + `jsx-a11y` ; correction de `tailwind.config.ts` (suppression de la surcharge cassée `emerald: { 600 }`), primitives UI accessibles (`components/ui/*`), `Modal` clavier/`Escape`/focus-trap, thème clair/sombre (`123` classes `dark:`), chargement `Inter`, icônes PWA + `sw.js`.
- **Sécurité & Gouvernance** : `validate_production_security()` fail-fast, suppression de `pgbouncer/userlist.txt`, cookies `HttpOnly`, lockout `429`, détection réutilisation refresh token, confirmation élève F-017 obligatoire, `ws_ticket` Live Voice sans JWT URL, traversal `is_relative_to`, upload streamé 1 MiB (`413`), `defusedxml` (0 Bandit B314), ClamAV `INSTREAM` fail-closed en prod, suppression f-strings SQL (0 Bandit B608), purge RGPD 90 j (`workers/purge_gdpr.py`), AIIA ISO 42001 (`docs/AI_IMPACT_ASSESSMENT.md`).
- **Scalabilité & IA** : `psycopg_pool.ConnectionPool`, découpage 3 phases Tx1 / LLM / Tx2 sans verrou DB pendant l'inférence, plafond budgétaire IA 100 % bloquant (HTTP 429), streaming SSE incrémental, client Redis + quotas UTC, SQS + `FOR UPDATE SKIP LOCKED` dans `workers/runner.py`, métriques Prometheus authentifiées + OTel, embedder Gemini fail-closed en prod, normalisation accents + fallback `OR` FTS.
- **Base de données & Tests intégrés** : migrations `000` → `004` exécutées avec succès sur PostgreSQL 16 (PGlite WASM) via `scripts/migrate_python.py`, **42/42 tests `pytest` PASS** (incluant RLS, anti-triche et E2E).

## 2. Limites techniques et fonctionnalités partielles restantes

| ID / Composant | Constat honnête actuel | Impact / Condition de levée |
|---|---|---|
| **F-006 (OCR imprimé)** | Le binaire `tesseract` est absent sur ce poste Windows ; la politique de confiance `< 0.70` est testée, mais aucun document scanné réel n'a passé l'OCR ici. | Valider dans l'image Docker backend équipée de `tesseract-ocr-fra` / `eng`. |
| **F-022 / F-024 (ASR Audio & Vidéo)** | FFmpeg segmente réellement audio et images-clés vidéo ; en l'absence de clé ASR externe exécutée en test, la confiance de transcription reste `None` (`NULL`) et la diarisation inter-locuteurs avancée n'est pas exécutée. | Exécuter avec clé OpenAI Whisper ou Gemini en staging et corpus audio réel. |
| **F-023 (Import URL HTTPS)** | Validateur anti-SSRF vérifié en test unitaire (`validate_safe_https_url`), fonctionnalité volontairement reportée (`D-06`). | Hors périmètre P0 actuel. |
| **F-025 (Live Voice temps réel)** | Session, `ws_ticket`, rejet `?token=` (`4401`), timeout (`4408`), comptabilisation `usage_ledger` et UI `LiveVoiceCallModal` vérifiés ; l'audio bidirectionnel `gemini-3.8-live` lui-même n'a pas été joué en flux audio live réel. | Valider en pilote avec `GEMINI_API_KEY` et audio bidirectionnel réel. |
| **OIDC fédéré (F-001)** | L'authentification e-mail/mot de passe, vérif SMTP TLS, lockout, rotation refresh tokens et cookies `HttpOnly` sont complets et testés ; aucun fournisseur OIDC/SAML externe n'est câblé. | Intégrer selon le fournisseur d'identité établissement cible si requis. |
| **Outil `.venv` `pip 26.1.2`** | `pip-audit --local` détecte `PYSEC-2026-3721` sur `pip 26.1.2` (fix `26.2.0`), `0` vulnérabilité sur les paquets applicatifs runtime. | Mettre à jour `pip>=26.2.0` dans l'environnement Docker/CI (`pip install --upgrade pip`). |

## 3. Blocages d'environnement / Gates externes non exécutables localement

- **Binaires absents de ce poste Windows** : `docker`, `psql`, `terraform`, `k6`, `tesseract` (les scripts CI `.github/workflows/ci.yml`, `infrastructure/terraform/main.tf`, `tests/load/` et `scripts/verify_restore_pg.sh` sont prêts mais nécessitent un runner Linux/AWS).
- **Validations humaines & terrain non démarrées** : benchmark quantitatif sur LLM réel avec enseignants annotateurs, test d'intrusion externe, revue d'ergonomie humaine (ISO 9241-210) et pilote pédagogique J+7 (`>= 30` apprenants).
