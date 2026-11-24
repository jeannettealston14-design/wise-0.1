# Spécification API REST & SSE — Agent Pédagogique Multimodal v2.0

Base URL : `/api/v1` — Documentation OpenAPI interactive générée automatiquement par FastAPI sur `/docs` et `/openapi.json`.

## 1. Groupes d'endpoints (MVP P0)

| Domaine | Endpoints principaux | Rôles autorisés |
|---|---|---|
| **Santé & Obs.** | `GET /health`, `GET /ready`, `GET /metrics` | Public / Ops |
| **Identité & Auth** | `POST /auth/register`, `POST /auth/verify-email`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/password-reset/request`, `POST /auth/password-reset/confirm`, `GET /users/me`, `PATCH /users/me`, `DELETE /users/me` | Public / Authentifié |
| **Organisations** | `POST /organizations`, `GET /organizations`, `POST /organizations/{id}/members`, `GET /organizations/{id}/members` | Authentifié / Admin Org |
| **Consentement parent** | `POST /guardians/links`, `GET /guardians/links`, `POST /guardians/consents`, `POST /guardians/consents/{id}/revoke` | Parent / Apprenant / Admin |
| **Cours & Invitations** | `POST /courses`, `GET /courses`, `GET /courses/{id}`, `POST /courses/{id}/modules`, `POST /courses/{id}/objectives`, `POST /courses/{id}/invitations`, `POST /courses/join`, `GET /courses/{id}/roster`, `GET /courses/{id}/analytics` | Enseignant / Apprenant |
| **Ressources & Versions** | `POST /resources/upload`, `POST /resources/{id}/versions`, `GET /resources`, `GET /resources/{id}`, `GET /resources/{id}/versions`, `POST /resources/{id}/versions/{vid}/publish`, `GET /resources/{id}/versions/{vid}/blocks`, `GET /resources/{id}/versions/{vid}/report`, `GET /resources/{id}/versions/{vid}/transcript`, `GET /jobs/{job_id}` | Propriétaire / Membre cours |
| **Tutorat & RAG (SSE)** | `POST /conversations`, `GET /conversations`, `GET /conversations/{id}/messages`, `POST /conversations/{id}/messages` (JSON), `POST /conversations/{id}/messages/stream` (**SSE** avec `event_id` et heartbeat), `POST /citations/{id}/flag` | Apprenant / Enseignant |
| **Appel Vocal Live (WS)** | `GET /live-voice/capabilities`, `POST /live-voice/sessions`, `WS /live-voice/ws/{session_id}` (PCM 16 kHz / 24 kHz Gemini 3.8 Live + RAG `NON_BLOCKING` + repli vocal navigateur), `POST /live-voice/sessions/{id}/turn`, `POST /live-voice/sessions/{id}/end` | Apprenant / Enseignant (bloqué si mineur sans consentement F-017) |
| **Évaluations & Quiz** | `POST /assessments/generate`, `POST /assessments/{id}/publish`, `GET /assessments`, `GET /assessments/{id}`, `POST /assessments/{id}/attempts`, `PUT /attempts/{id}/answers`, `POST /attempts/{id}/submit`, `GET /attempts/{id}/results` | Enseignant (création) / Apprenant (passage) |
| **Mastery & Remédiation** | `GET /mastery`, `GET /mastery/reviews`, `POST /remediation/plan`, `GET /courses/{id}/class-mastery` | Apprenant / Enseignant / Parent autorisé |
| **Administration** | `GET /admin/overview`, `GET /admin/jobs`, `GET /admin/dlq`, `POST /admin/dlq/{job_id}/retry`, `GET /admin/usage`, `GET /admin/audit`, `GET /admin/users`, `PATCH /admin/users/{id}/status` | Administrateur (`app_admin`) |
