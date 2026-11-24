# Guide de Déploiement — Local & AWS Paris (`eu-west-3`)

## 1. Démarrage local (Docker Compose)

Prérequis : Docker Desktop + Docker Compose v2 (ou Python 3.12+ & Node 20+ pour exécution locale directe).

1. Copier `.env.example` vers `.env` et renseigner les secrets locaux (sans clé `OPENAI_API_KEY`, l'application démarre en mode fournisseur IA simulé explicitement identifié `mock-pedagogical-v2`).
2. Lancer la stack complète :
   ```bash
   docker compose up -d --build
   ```
3. Appliquer les migrations SQL dans l'ordre strict :
   ```bash
   ./scripts/migrate.sh   # ou scripts/migrate.ps1 sous Windows
   ```
4. Vérifier la santé des services :
   - API FastAPI : `http://localhost:8000/api/v1/health` (OpenAPI : `http://localhost:8000/docs`)
   - Frontend Next.js : `http://localhost:3000`
   - MinIO (S3 local) : `http://localhost:9001`

## 2. Architecture cible AWS (`eu-west-3`, Paris)

L'infrastructure as code est fournie dans `infrastructure/terraform/` (aucune ressource cloud payante n'est provisionnée automatiquement) :

- **Réseau** : VPC Multi-AZ (2 sous-réseaux publics ALB/NAT, 2 sous-réseaux privés ECS/Workers, 2 sous-réseaux isolés RDS/Redis).
- **Edge** : CloudFront + AWS WAF + ACM TLS.
- **Compute** : AWS ECS Fargate Multi-AZ (service `api` stateless autoscalable + service `worker` autoscalable sur profondeur/âge SQS).
- **Données** : RDS PostgreSQL 16+ Multi-AZ (`pgvector`) derrière PgBouncer en transaction pooling ; Redis ElastiCache (rate limiting/quotas) ; Amazon S3 privé avec versioning et chiffrement KMS ; Amazon SQS Standard + DLQ.
- **Secrets & Observabilité** : AWS Secrets Manager, KMS, CloudWatch Logs + OpenTelemetry OTLP.
- **Reprise (cible MVP)** : RPO ≤ 15 min (snapshots/PITR RDS), RTO ≤ 4 h (runbook dédié dans `infrastructure/aws/RUNBOOK_INCIDENT.md`).
