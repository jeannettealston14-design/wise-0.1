# Problèmes Connus, Corrections Apportées et Limites Actuelles — v2.5.1

Date de mise à jour : **03 décembre 2026**  
Branche : `feat/wise-design-v3`

## 1. Éléments résolus et vérifiés en v2.5.1 (03/12/2026)

- **Unification complète UI / Backend** : suppression définitive du prototype `/wise` (`apps/web/app/wise/page.tsx`, `backend/app/local_dev_server.py`, `backend/app/wise_*.py`). L'application est entièrement unifiée sur FastAPI (`backend/app/main.py` + `backend/app/extensions.py`) et Next.js 15 (`apps/web/app/page.tsx`).
- **Design System WISE v3 OKLCH & A11y** : tokens `--wise-*`, thème `#081028`, contraste `LiveVoiceCallModal` corrigé, `0` couleur hexadécimale brute dans `apps/web/components` et `apps/web/features` (`HEX_COUNT=0`), `0` `<div onClick>`, `eslint . --max-warnings=0` (0 erreur/warning), `tsc --noEmit` (0 erreur), `vitest run` (**13/13 fichiers, 62/62 tests PASS**), `verify_frontend_static.mjs` (**27/27 `[PASS]`**), `next build` (`Compiled successfully`, `proxyTimeout: 600000`, `middlewareClientMaxBodySize: "210mb"`).
- **Sécurité & Conformité ISO (SEC-01 à SEC-17)** :
  - Migration `008_v2_5_1_iso_hardening.sql` : **49 tables `public`**, **100 % `ENABLE + FORCE ROW LEVEL SECURITY`**, cloisonnement `COALESCE(app.current_org_id(), app.current_user_id())` sur 6 tables, `UPDATE` `app_runtime` restreint par colonnes sur `exam_compositions`, `exam_bank_papers_write` scopé org.
  - Anti-triche épreuves officielles (`paper_id` autoritaire, statut APC `'submitted'`).
  - Upload/download 200 Mo en streaming (`SpooledTemporaryFile`, `asyncio.to_thread`, `StreamingResponse`, RFC 5987, authz avant écriture stockage) + anti-Zip-Bomb OOXML par entrée (**30 MiB max XML cumulés**, contrôle contre `info.file_size` falsifié).
  - Chaîne temps réel mineurs `retract` (`onRetract`/`onError`, court-circuit `verify_and_ground_response`, `citations[].id`, `ws_ticket` atomique `GETDEL`), neutralisation `cognitive_brief` contre *Stored System-Prompt Injection*, CAS AST sans `eval()` durci (`-x^2`, solveur polynomial symbolique, bornes nœuds).
  - Garde-fous IA unifiés `core/ai_guards.py` sur `study_sheets`, `media_search`, `web_search`, `validate_production_security()` renforcé, purge RGPD 90 j étendue à **13 tables** sous `app_worker` + S3 + cron EventBridge Terraform, retrait `refresh_token` de `sessionStorage`, `X-Org-Id` strict `400/403`, CSP sans wildcards `https: wss:` + PhET `CC BY-NC 4.0` opt-in.
- **Vérification locale Phase 5** : **102/102 `pytest`** (`0 failed`, `0 skipped`), `verify_system.py` exit 0, `40/40` `verify_sql_migrations.py`, `ruff` 0 erreur, `bandit -ll` **0 High / 0 Medium** (zéro exclusion).

## 2. Limites techniques et fonctionnalités partielles restantes

| ID / Composant | Constat honnête actuel | Impact / Condition de levée |
|---|---|---|
| **F-006 (OCR imprimé)** | Le binaire `tesseract` est absent sur ce poste Windows ; la politique de confiance `< 0.70` est testée, mais aucun document scanné réel n'a passé l'OCR ici (`NV`). | Valider dans l'image Docker backend équipée de `tesseract-ocr-fra` / `eng`. |
| **F-022 / F-024 (ASR Audio & Vidéo)** | FFmpeg segmente réellement audio et images-clés vidéo ; sans clé ASR externe exécutée en test, la confiance de transcription reste `None` (`NULL`) et la diarisation avancée n'est pas exécutée (`NV`). | Exécuter avec clé OpenAI Whisper ou Gemini en staging sur corpus audio réel. |
| **F-023 (Import URL HTTPS)** | Validateur anti-SSRF vérifié en test unitaire (`validate_safe_https_url`), fonctionnalité volontairement reportée (`D-06`). | Hors périmètre actuel. |
| **F-025 (Live Voice temps réel)** | Session, `ws_ticket` atomique `GETDEL`, rejet `?token=` (`4401`), timeout (`4408`), chaîne failover (`failover.py`), `usage_ledger` et `LiveVoiceCallModal` vérifiés ; le flux audio bidirectionnel réel `gemini-3.8-live` n'a pas été joué en direct (`NV`). | Valider en staging avec clé `GEMINI_API_KEY` valide et audio bidirectionnel réel. |
| **OIDC fédéré (F-001)** | L'authentification e-mail/mot de passe, vérif SMTP TLS, lockout, rotation refresh tokens et cookies `HttpOnly` sont complets et testés ; aucun fournisseur OIDC/SAML externe n'est câblé. | Intégrer selon le fournisseur d'identité établissement cible si requis. |

## 3. Contrôles honnêtement Non Vérifiables localement (`NV`)

- **Outils & binaires absents localement** : `docker` / `trivy` (build d'images et scan CVE conteneurs à jouer en CI Linux), `terraform` (`terraform validate/plan` à jouer en CI), `k6` & `psql` (campagne 5 000 sessions / 4 h et restauration RDS PITR `scripts/verify_restore_pg.sh` sur staging multi-comptes), `tesseract` (`F-006`).
- **Audits de dépendances bloqués localement par TLS** : `pip-audit` et `npm audit` ont été bloqués par la vérification du certificat TLS racine sur ce poste Windows ; ils doivent être validés verts dans le pipeline CI GitHub Actions.
- **Validations externes & humaines non démarrées** : benchmark quantitatif sur LLM réel live (sans clé API externe live), test d'intrusion externe (OWASP Top 10 / IAM AWS), avis juridique local sur la majorité numérique, revue d'ergonomie humaine (`ISO 9241-210`) et pilote pédagogique J+7 (`>= 30` apprenants).
