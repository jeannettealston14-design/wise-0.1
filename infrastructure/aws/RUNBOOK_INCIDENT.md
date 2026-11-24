# Runbook d'Exploitation et Reprise après Incident — v2.0

Cibles MVP (CDC §13.1) : **SLO API 99,5 %**, **RPO ≤ 15 minutes**, **RTO ≤ 4 heures**.

## 1. Perte d'une zone de disponibilité (eu-west-3a / eu-west-3b)
1. Vérifier le basculement automatique RDS Multi-AZ et ElastiCache Multi-AZ.
2. Vérifier que les tâches ECS Fargate API et Workers redémarrent dans la zone saine.
3. Confirmer `/api/v1/ready` et le pool PgBouncer (connexions actives < plafond).

## 2. Saturation ou indisponibilité du fournisseur IA
1. Le circuit breaker (`backend/app/tutor/llm_gateway.py`) s'ouvre après 3 échecs consécutifs (retour HTTP 503 + `Retry-After`).
2. Les cours, supports versionnés, lecteurs de preuves et historiques de maîtrise restent 100 % disponibles (mode dégradé non-IA).
3. Vérifier l'alerte budget (70 % / 90 % / 100 %) dans `/api/v1/admin/overview`.

## 3. Accumulation de la file d'ingestion / Messages en DLQ
1. Consulter `/api/v1/admin/dlq` (rôle `app_admin`, opération journalisée dans `audit_events`).
2. Identifier la cause (`error_message`, `correlation_id`) : fichier corrompu, limite de pages dépassée, panne OCR temporaire.
3. Augmenter la capacité workers jusqu'à 50 unités si backlog sain, ou rejouer les jobs éligibles via `POST /api/v1/admin/dlq/{job_id}/retry`.

## 4. Incident de sécurité ou suspicion de fuite RLS
1. Activer immédiatement le mode maintenance ou révoquer les refresh tokens compromis dans `user_refresh_tokens`.
2. Exécuter la suite de tests RLS (`pytest backend/tests/test_database_rls.py`) sur la réplique de diagnostic.
3. Toute intervention support « break-glass » exige MFA, durée limitée et entrée obligatoire dans `audit_events`.

## 5. Restauration PostgreSQL (RPO ≤ 15 min)
1. Lancer une restauration Point-In-Time (PITR) RDS vers une nouvelle instance privée.
2. Vérifier l'intégrité des tables (37 socle v2.0 + 2 hardening), des triggers d'immuabilité et de `FORCE ROW LEVEL SECURITY`.
3. Basculer PgBouncer vers l'instance restaurée et revalider `/api/v1/ready`.
