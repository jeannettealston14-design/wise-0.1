# Agent Pédagogique Multimodal — Version 2.0

Plateforme d'apprentissage assistée par intelligence artificielle ancrée dans les supports de cours versionnés, avec traçabilité jusqu'au `SourceBlock`, citations vérifiables, dialogue socratique, évaluations protégées, calcul déterministe de maîtrise (*Mastery Engine*) et sécurité PostgreSQL RLS.

## Architecture du dépôt (Monorepo)

```text
agent-pedagogique/
├── apps/web/               # Frontend Next.js + TypeScript (mobile-first, PWA légère, SSE)
├── backend/                # Monolithe modulaire FastAPI (9 composants intelligents) + Workers + Migrations SQL
├── infrastructure/         # Dockerfiles, Terraform AWS (eu-west-3), monitoring & runbooks
├── scripts/                # Migrations, sauvegardes, démarrage local et scripts de vérification
├── tests/                  # Corpus de vérité terrain IA non confidentiel & tests de charge k6
└── docs/                   # Spécifications, ADR, base de données, sécurité, tests, recette & statut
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
Sans variable `OPENAI_API_KEY`, le backend utilise un adaptateur IA simulé explicitement étiqueté `mock-pedagogical-v2` (jamais présenté comme un modèle de production externe).

## Documentation de référence

- État d'avancement réel : [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md)
- Architecture technique & 9 composants : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Décisions actées (D-01 à D-29) : [docs/DECISIONS.md](docs/DECISIONS.md)
- Base de données PostgreSQL & RLS : [docs/DATABASE.md](docs/DATABASE.md)
- Sécurité & conformité mineurs : [docs/SECURITY.md](docs/SECURITY.md)
- API REST & SSE : [docs/API.md](docs/API.md)
- Plan de tests : [docs/TEST_PLAN.md](docs/TEST_PLAN.md)
- Problèmes connus : [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md)
- Rapport de recette : [docs/ACCEPTANCE_REPORT.md](docs/ACCEPTANCE_REPORT.md)
