# Guide de Déploiement — Local & AWS Paris (`eu-west-3`) — v2.5.1

Date de mise à jour : **03 décembre 2026**

## 1. Démarrage local (Docker Compose ou natif)

Prérequis : Docker Desktop + Docker Compose v2 (ou Python 3.12+ & Node 20+ pour exécution locale directe via `scripts/start_local.ps1` et PGlite).

1. Copier `.env.example` vers `.env` et renseigner les secrets locaux (sans clé `GEMINI_API_KEY` / `OPENAI_API_KEY`, l'application démarre en mode fournisseur IA simulé explicitement identifié `mock-pedagogical-v2`, strictement bloqué dès que `APP_ENV=production`).
2. Lancer la stack complète en environnement Docker Linux :
   ```bash
   docker compose up -d --build
   ```
3. Appliquer les migrations SQL `000` → `008` dans l'ordre strict et vérifier les 49 tables RLS :
   ```bash
   ./scripts/migrate.sh   # ou python scripts/migrate_python.py & python scripts/verify_sql_migrations.py
   ```
4. Vérifier la santé des services :
   - API FastAPI : `http://localhost:8000/api/v1/health` (OpenAPI `/docs` actif uniquement hors production)
   - Frontend Next.js (`apps/web`, `proxyTimeout: 600000`, `middlewareClientMaxBodySize: "210mb"`) : `http://localhost:3000`
   - MinIO (S3 local) : `http://localhost:9001`

## 2. Garde-fous de configuration production (`validate_production_security`)

Lorsque `APP_ENV=production`, le démarrage FastAPI échoue immédiatement (`fail-fast`) si l'une des conditions suivantes n'est pas respectée :
- `JWT_SECRET_KEY` fort (`>= 32` caractères, sans préfixe `dev-only`) et DSN PostgreSQL (`DATABASE_URL`, `DATABASE_WORKER_URL`, `DATABASE_ADMIN_URL`) sans identifiants par défaut (`change_me_*`, `postgres:postgres`).
- `METRICS_AUTH_TOKEN` non vide ; `ANTIVIRUS_MODE=clamav` ; `STORAGE_BACKEND=s3` (jamais `local`, ni `S3_ACCESS_KEY_ID=minioadmin`).
- `LLM_PROVIDER` différent de `mock` (et clé IA valide configurée pour éviter `mock-pedagogical-v2`).
- `DB_USE_SET_LOCAL_ROLE=false` ; `SMTP_HOST` défini ; `CORS_ORIGINS` et `TRUSTED_PROXIES` sans wildcard `*`.
- Gouvernance PhET `CC BY-NC 4.0` : `COMMERCIAL_MODE=true` si exploitation commerciale, et `NEXT_PUBLIC_ENABLE_PHET_EMBED=false` par défaut.

## 3. Architecture cible AWS (`eu-west-3`, Paris)

L'infrastructure as code est fournie dans `infrastructure/terraform/main.tf` (aucune ressource cloud payante n'est provisionnée automatiquement ; `terraform validate/plan` doit être exécuté en CI/environnement Terraform) :

- **Réseau** : VPC Multi-AZ (2 sous-réseaux publics ALB/NAT, 2 sous-réseaux privés ECS/Workers, 2 sous-réseaux isolés RDS/Redis).
- **Edge** : CloudFront + AWS WAFv2 OWASP + ALB HTTPS TLS 1.3.
- **Compute** : AWS ECS Fargate Multi-AZ non-root (`UID 10001` sur `Dockerfile.backend` et `Dockerfile.web`), service `api` + service `worker` autoscalable sur SQS, et tâche planifiée quotidienne **EventBridge** `gdpr-purge` (`cron(0 2 * * ? *)`, `python -m workers.purge_gdpr` sur 13 tables + S3).
- **Données** : RDS PostgreSQL 16+ Multi-AZ (`pgvector`, 49 tables `public`, 100 % `ENABLE + FORCE RLS`) derrière PgBouncer ; Redis ElastiCache (rate limiting, quotas UTC, tickets WS atomiques `GETDEL`, cooldown Live Voice) ; Amazon S3 privé avec versioning et chiffrement KMS ; Amazon SQS Standard + DLQ.
- **Secrets & Observabilité** : AWS Secrets Manager, KMS, CloudWatch Logs, Prometheus `/api/v1/metrics` authentifié + OpenTelemetry OTLP.
- **Reprise (cible MVP)** : RPO ≤ 15 min (snapshots/PITR RDS), RTO ≤ 4 h (runbook dédié dans `infrastructure/aws/RUNBOOK_INCIDENT.md`).

> **Note CI (`NV` local)** : les builds/scans `docker` + `trivy`, `terraform validate/plan`, `pip-audit`, `npm audit`, `k6` et la restauration RDS PITR doivent être exécutés dans le pipeline CI Linux et l'environnement staging AWS.
