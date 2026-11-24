# Rapport de Performance et Capacité — Agent Pédagogique Multimodal v2.0

Date : 24 novembre 2026

> **Avertissement d'honnêteté d'ingénierie (CDC §13 & §18)** : La capacité de **5 000 sessions connectées simultanément** n'est **PAS encore démontrée** par une campagne de charge sur ce poste local, faute de Docker, PostgreSQL 16+ et `k6` disponibles localement. Les scripts de charge reproductibles sont livrés dans `tests/load/` et prêts à être exécutés en environnement de staging.

## 1. Mesures locales réellement exécutées (`scripts/benchmark_local_engines.py`, Python 3.14.6)

| Moteur / Pipeline testé | Itérations | p50 (ms) | p95 (ms) | p99 (ms) | Statut |
|---|---:|---:|---:|---:|---|
| Mastery Engine (`compute_mastery`, 10 évidences) | 500 | 0,038 | 0,065 | 0,079 | **PASS** (sub-milliseconde) |
| Chunker + Mapping `SourceBlock` (`cours_biologie_v1.md`) | 200 | 0,033 | 0,070 | 0,096 | **PASS** (sub-milliseconde) |
| Embeddings déterministes 1536d (lot documentaire complet) | 50 | 8,523 | 10,731 | 13,412 | **PASS** |
| Verifier & Safety Critic (contrôle preuves + anti-injection) | 300 | 0,116 | 0,194 | 0,275 | **PASS** (sub-milliseconde) |

## 2. Campagne k6 préparée et non encore exécutée (`tests/load/`)

| Scénario obligatoire (CDC §13.1 & §14.4) | Script livré | Cible | État d'exécution |
|---|---|---|---|
| Montée 500 → 1 000 → 2 500 → 5 000 sessions (60 min) | `tests/load/k6_5000_sessions.js` | API p95 ≤ 300 ms, 100 IA nominales / 200 burst | **PARTIAL** (script livré, exécution staging requise) |
| Pic 300 req/s pendant 5 minutes + backpressure 429 | `tests/load/k6_resilience_spike.js` | 0 crash, 429 avec `Retry-After` | **PARTIAL** (script livré, exécution staging requise) |
| Test d'endurance 4 heures | `tests/load/k6_endurance_4h.js` | Stabilité mémoire, PgBouncer, 0 dérive | **PARTIAL** (script livré, exécution staging requise) |
| Ingestion PDF 10 p. texte (≤ 30 s) & scanné (≤ 90 s) | `backend/workers/runner.py` | p95 ≤ 30 s / ≤ 90 s | **PARTIAL** (à mesurer avec worker + OCR en staging) |

## 3. Limites de capacité documentées

- **5 000 sessions connectées ≠ 5 000 générations LLM simultanées** : l'API applique un plafonnement strict (`MAX_CONCURRENT_LLM_GENERATIONS=100`, `BURST_MAX_LLM_GENERATIONS=200`) et renvoie HTTP `429`/`503` avec en-tête `Retry-After` lorsque la concurrence ou le quota quotidien de tokens est atteint.
- **PgBouncer** configuré en `transaction` pooling (`MAX_CLIENT_CONN=5000`, `DEFAULT_POOL_SIZE=40`) dans `docker-compose.yml`, compatible avec `SET LOCAL app.user_id` / `app.org_id`.
