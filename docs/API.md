# Spécification API REST, SSE & WebSocket — Agent Pédagogique Multimodal v2.5.1

Date de mise à jour : **03 décembre 2026**  
Base URL : `/api/v1` — Documentation OpenAPI interactive générée par FastAPI sur `/docs` et `/api/v1/openapi.json` (automatiquement désactivée lorsque `APP_ENV=production`).  
Contrôle multi-tenant : en-tête optionnel `X-Org-Id` validé strictement côté serveur (`HTTP 400` si UUID malformé, `HTTP 403` si non-membre) et propagé sur REST, SSE et WebSocket.

## 1. Groupes d'endpoints socle (`backend/app/main.py`)

| Domaine | Endpoints principaux | Rôles / Protections |
|---|---|---|
| **Santé & Obs.** | `GET /health`, `GET /ready`, `GET /metrics` | Public (`/health`, `/ready`) ; `/metrics` protégé par `X-Metrics-Token` ou JWT `admin` |
| **Identité & Auth** | `POST /auth/register`, `POST /auth/verify-email`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/password-reset/request`, `POST /auth/password-reset/confirm`, `GET /users/me`, `PATCH /users/me`, `DELETE /users/me` | Public / Authentifié ; cookies `HttpOnly; SameSite=Lax`, lockout `429`, détection réutilisation refresh token |
| **Organisations** | `POST /organizations`, `GET /organizations`, `POST /organizations/{id}/members`, `GET /organizations/{id}/members` | Authentifié / Admin Org |
| **Consentement parent** | `POST /guardians/links`, `POST /guardians/links/{link_id}/confirm`, `GET /guardians/links`, `POST /guardians/consents`, `POST /guardians/consents/{id}/revoke` | Apprenant (confirmation obligatoire) / Parent / Admin |
| **Cours & Invitations** | `POST /courses`, `GET /courses`, `GET /courses/{id}`, `POST /courses/{id}/modules`, `POST /courses/{id}/objectives`, `POST /courses/{id}/objectives/{oid}/prerequisites`, `POST /courses/{id}/invitations`, `POST /courses/{id}/invitations/{iid}/revoke`, `POST /courses/join`, `GET /courses/{id}/roster`, `GET /courses/{id}/analytics` | Enseignant / Apprenant |
| **Ressources & Versions** | `POST /resources/upload` (≤ 200 Mo, streamé), `POST /resources/{id}/versions`, `GET /resources`, `GET /resources/{id}`, `GET /resources/download`, `GET /resources/{id}/download` (`StreamingResponse`, RFC 5987), `POST /resources/{id}/versions/{vid}/publish`, `GET /resources/{id}/versions/{vid}/blocks`, `GET /resources/{id}/versions/{vid}/report`, `GET /resources/{id}/versions/{vid}/transcript`, `GET /jobs/{job_id}` | Propriétaire / Membre cours (authz vérifiée avant écriture stockage ; bascule async > 15 Mo) |
| **Tutorat & RAG (SSE)** | `POST /conversations`, `GET /conversations`, `GET /conversations/{id}/messages`, `POST /conversations/{id}/messages` (JSON), `POST /conversations/{id}/messages/stream` (**SSE** avec `event_id`, `citations[].id`, heartbeat, événements `retract`/`error` sur mineurs), `POST /citations/{id}/flag` | Apprenant / Enseignant (`MinorStreamSafetyBuffer` + `ai_guards`) |
| **Appel Vocal Live (WS)** | `GET /live-voice/capabilities`, `POST /live-voice/sessions` (ticket atomique `ws_ticket` consommé via `GETDEL`), `POST /live-voice/sessions/{id}/turn`, `POST /live-voice/sessions/{id}/end`, `WS /live-voice/ws/{session_id}` (rejet `4401` de `?token=`, timeout `4408`, failover multi-modèles) | Apprenant / Enseignant (bloqué si mineur sans consentement F-017) |
| **Évaluations & Quiz** | `POST /assessments/generate`, `POST /assessments/{id}/publish`, `GET /assessments`, `GET /assessments/{id}`, `POST /assessments/{id}/attempts`, `PUT /attempts/{id}/answers`, `POST /attempts/{id}/submit`, `GET /attempts/{id}/results` | Enseignant (création) / Apprenant (passage, corrigés masqués à `app_runtime`) |
| **Mastery & Remédiation** | `GET /mastery`, `GET /mastery/reviews`, `POST /remediation/plan` | Apprenant / Enseignant / Parent autorisé |
| **Quotas & Notifications** | `GET /billing/quota`, `GET /notifications`, `POST /notifications/{id}/read` | Authentifié |
| **Administration** | `GET /admin/overview`, `GET /admin/dlq`, `POST /admin/dlq/{job_id}/retry`, `GET /admin/usage`, `GET /admin/audit`, `GET /admin/users`, `PATCH /admin/users/{id}/status` | Administrateur (`app_admin`) |

## 2. Routeurs d'extension Lots B/C/D (`backend/app/extensions.py`)

Montés automatiquement sous `/api/v1` via `register_lot_b_routers` (`LOT_B_ROUTER_MODULES`) :

| Module (`extensions.py`) | Endpoints exposés | Rôle / Protections |
|---|---|---|
| `app.brain.routes` | `GET /brain/brief`, `GET/POST /errors`, `PATCH /errors/{id}`, `GET/POST/DELETE /flashcards`, `POST /flashcards/{id}/review`, `GET/POST/DELETE /schedule/slots`, `POST /schedule/exam-plan`, `POST /active-recall/evaluate`, `GET /active-recall/sessions` | Apprenant (RLS `user_id` + `COALESCE(org_id, user_id)`, `ai_guards` sur Active Recall) |
| `app.cas.routes` | `POST /cas/verify`, `POST /cas/solve` | Authentifié (AST Python pur sans `eval()`, bornes de nœuds) |
| `app.compositions.routes` | `POST /assessments/concours`, `POST /compositions`, `GET /compositions`, `GET /compositions/{id}`, `PATCH /compositions/{id}/draft`, `POST /compositions/{id}/pages`, `POST /compositions/{id}/submit` | Enseignant / Apprenant (`paper_id` autoritaire, statut APC apprenant `'submitted'`, `UPDATE` restreint) |
| `app.study_sheets.routes` | `POST /study-sheets/generate`, `GET /study-sheets`, `PATCH /study-sheets/{id}`, `DELETE /study-sheets/{id}`, `POST /study-sheets/{id}/to-flashcards` | Apprenant (`ai_guards` unifiés, fail-closed prod, RLS org/user) |
| `app.exam_bank.routes` | `GET /exam-bank/papers`, `GET /exam-bank/papers/{id}`, `POST /exam-bank/papers` | Apprenant (lecture sans corrigés) / Enseignant (`exam_bank_papers_write` scopé org) |
| `app.media_search.routes` | `POST /diagrams/generate`, `GET /diagrams/search-online`, `GET /diagrams/phet-catalog` | Apprenant / Enseignant (`ai_guards`, Wikimedia `safesearch` HTTPS, PhET filtré si `COMMERCIAL_MODE=true`) |
