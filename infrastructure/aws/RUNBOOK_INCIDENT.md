# Runbook d'Exploitation et Reprise après Incident — v2.5.1

Date de mise à jour : **03 décembre 2026**  
Cibles MVP (CDC §13.1) : **SLO API 99,5 %**, **RPO ≤ 15 minutes**, **RTO ≤ 4 heures**.

## 1. Perte d'une zone de disponibilité (eu-west-3a / eu-west-3b)
1. Vérifier le basculement automatique RDS Multi-AZ et ElastiCache Multi-AZ.
2. Vérifier que les tâches ECS Fargate API et Workers redémarrent dans la zone saine.
3. Confirmer `/api/v1/ready` et le pool PgBouncer (connexions actives < plafond).

## 2. Saturation ou indisponibilité du fournisseur IA / Live Voice
1. Le circuit breaker (`backend/app/tutor/llm_gateway.py`) s'ouvre après échecs consécutifs (retour HTTP 503 + `Retry-After`).
2. Sur Live Voice (`backend/app/live_voice/failover.py`), la chaîne bascule automatiquement sur `gemini-3.8-live` → `gemini-3.1-flash-live-preview` → `gemini-2.5-flash-native-audio-latest` avec cooldown exponentiel Redis (`live:cooldown:{model}`, `120 s` à `900 s`). En `APP_ENV=production`, aucun basculement silencieux vers `mock-live-voice-v2` n'est autorisé.
3. Les cours, supports versionnés, lecteurs de preuves, CAS déterministe et historiques de maîtrise restent disponibles (mode dégradé non-IA).
4. Vérifier l'alerte budget (70 % / 90 % / 100 %) dans `/api/v1/admin/overview`.

## 3. Accumulation de la file d'ingestion / Messages en DLQ / Purge RGPD
1. Consulter `/api/v1/admin/dlq` (rôle `app_admin`, opération journalisée dans `audit_events`).
2. Identifier la cause (`error_message`, `correlation_id`) : fichier corrompu, limite 200 Mo / 1 000 pages dépassée, archive OOXML dépassant le plafond 30 MiB XML, panne ClamAV/OCR temporaire.
3. Augmenter la capacité workers si backlog sain, ou rejouer les jobs éligibles via `POST /api/v1/admin/dlq/{job_id}/retry`.
4. Vérifier l'exécution quotidienne de la tâche EventBridge `gdpr-purge` (`python -m workers.purge_gdpr`, `cron(0 2 * * ? *)`) couvrant les 13 tables métier/personnelles sous `app_worker` et les objets S3 privés/copies.

## 4. Incident de sécurité ou suspicion de fuite RLS
1. Activer immédiatement le mode maintenance ou révoquer les refresh tokens compromis dans `user_refresh_tokens`.
2. Exécuter la suite de tests RLS (`pytest backend/tests/test_database_rls.py backend/tests/test_iso_v2_5_hardening.py`) et `python scripts/verify_sql_migrations.py` sur la réplique de diagnostic.
3. Toute intervention support « break-glass » exige MFA, durée limitée et entrée obligatoire dans `audit_events`.

## 5. Restauration PostgreSQL (RPO ≤ 15 min)
1. Lancer une restauration Point-In-Time (PITR) RDS vers une nouvelle instance privée.
2. Vérifier l'intégrité des **49 tables `public`** (migrations `000` → `008`), des triggers d'immuabilité et de **100 % `ENABLE + FORCE ROW LEVEL SECURITY`** via `python scripts/verify_sql_migrations.py` (`40/40 PASS`).
3. Basculer PgBouncer vers l'instance restaurée et revalider `/api/v1/ready`.
