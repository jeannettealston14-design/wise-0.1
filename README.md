# Agent Pédagogique Multimodal — Version 2.5.1

Plateforme d'apprentissage assistée par intelligence artificielle ancrée dans les supports de cours versionnés, avec traçabilité jusqu'au `SourceBlock`, citations vérifiables, dialogue socratique, évaluations protégées, calcul déterministe de maîtrise (*Mastery Engine*), cœur cognitif (FSRS-6, carnet d'erreurs, *Active Recall* / Feynman), studio STEM (CAS/CAG AST pur, schémas multi-couches, mini-labos interactifs), concours APC et sécurité PostgreSQL RLS (**49 tables**, 100 % `ENABLE + FORCE ROW LEVEL SECURITY`).

L'application est unifiée sur **FastAPI + PostgreSQL 16 + Next.js (`apps/web`)** sur la branche `feat/wise-design-v3` (le prototype initial `/wise` / `local_dev_server.py` a été retiré).

## Architecture du dépôt (Monorepo)

```text
agent-pedagogique/
├── apps/web/               # Frontend Next.js 15 + TypeScript (Design System WISE v3 OKLCH, PWA, SSE/WS)
├── backend/                # Monolithe modulaire FastAPI (9 composants socle + extensions Lots B/C/D) + Workers + Migrations SQL (000 → 008)
├── infrastructure/         # Dockerfiles non-root, Terraform AWS (eu-west-3), monitoring & runbooks
├── scripts/                # Migrations, sauvegardes, démarrage local et scripts de vérification statique/système
├── tests/                  # Corpus de vérité terrain IA non confidentiel & scripts de charge k6
└── docs/                   # Spécifications, ADR, base de données, sécurité, audit ISO, tests, recette & statut
```

## Démarrage rapide en local

### Option A — Docker Compose (recommandé avec PostgreSQL 16 + pgvector + PgBouncer + Redis + MinIO + SQS)
```bash
cp .env.example .env
docker compose up -d --build
./scripts/migrate.sh
```

### Option B — Développement local sans Docker (Python + Node.js)
Voir [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) et [scripts/start_local.ps1](scripts/start_local.ps1).
Sans clé API IA (`GEMINI_API_KEY` / `OPENAI_API_KEY`), le backend utilise un adaptateur IA simulé explicitement étiqueté `mock-pedagogical-v2` (strictement interdit en `APP_ENV=production`).

## Documentation de référence

- État d'avancement réel : [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md)
- Audit ISO 9001 / 25010 / 27001 / 42001 / 9241 : [docs/ISO_AUDIT_REPORT.md](docs/ISO_AUDIT_REPORT.md)
- Architecture technique & modules : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Décisions actées (D-01 à D-36) : [docs/DECISIONS.md](docs/DECISIONS.md)
- Base de données PostgreSQL & RLS (49 tables) : [docs/DATABASE.md](docs/DATABASE.md)
- Sécurité, durcissement SEC-01..SEC-17 & RGPD : [docs/SECURITY_REPORT.md](docs/SECURITY_REPORT.md)
- Évaluation d'impact IA (ISO/IEC 42001) : [docs/AI_IMPACT_ASSESSMENT.md](docs/AI_IMPACT_ASSESSMENT.md)
- API REST, SSE & WebSocket : [docs/API.md](docs/API.md)
- Plan de tests & validation : [docs/TEST_PLAN.md](docs/TEST_PLAN.md)
- Feuille de route fonctionnelle : [docs/WISE_FONCTIONNALITES_ROADMAP.md](docs/WISE_FONCTIONNALITES_ROADMAP.md)
- Problèmes connus & gates externes : [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md)
- Rapport de recette : [docs/ACCEPTANCE_REPORT.md](docs/ACCEPTANCE_REPORT.md)
- Déploiement & Runbook incident : [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) · [infrastructure/aws/RUNBOOK_INCIDENT.md](infrastructure/aws/RUNBOOK_INCIDENT.md)
