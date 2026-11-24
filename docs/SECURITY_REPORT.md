# Rapport de Sécurité et Conformité — Agent Pédagogique Multimodal v2.0

Date : 24 novembre 2026

## 1. Vulnérabilités identifiées lors de l'audit et corrigées

| ID | Nature de la faille | Correction appliquée | Vérification |
|---|---|---|---|
| SEC-01 (ISS-001) | Cours privés inaccessibles aux membres invités (`course_memberships` absent de `courses_shared_read`). | Helper `SECURITY DEFINER` borné `app.is_course_member(uuid)` dans `003_v2_0_1_p0_hardening.sql` (évite toute récursion RLS et tout passage en `public`). | Statique **PASS** (`verify_sql_migrations.py`) ; exécution PG16 requise en CI/staging. |
| SEC-02 (ISS-003) | `app_runtime` pouvait insérer directement `guardian_consents.consent_status = 'granted'` sans vérification serveur. | Politiques `guardian_consents_guardian_insert` et `_revoke` durcies dans `003_v2_0_1_p0_hardening.sql` : seul `app_admin` peut écrire `granted`. | Statique **PASS**. |
| SEC-03 (ISS-007) | `audit_events_actor_read` exposait les journaux d'audit aux utilisateurs standards (contraire au CDC §12.2 p. 19). | Suppression d'`audit_events_actor_read` et remplacement par `audit_events_admin_read` réservée à `app_admin`. | Statique **PASS**. |
| SEC-04 (ISS-006) | Trigger d'immuabilité `resource_versions` bloquait `UPDATE` mais pas `DELETE` ; index HNSW v1.0 non filtré mélangeait les espaces d'embedding. | Ajout de `trg_resource_version_no_delete` (`BEFORE DELETE`) et suppression de `idx_chunks_embedding_hnsw`. | Statique **PASS**. |
| SEC-05 (Bug attrapé en test) | Dans `validate_safe_https_url` (`audio_video/contracts.py`), `SSRFBlockedError` héritant de `ValueError` était capturée par `except ValueError: pass`, laissant passer `https://127.0.0.1/secret` ! | Isolation du parsing IP avant la levée de `SSRFBlockedError` ; test unitaire de non-régression couvrant `http://`, `localhost`, `127.0.0.1`, `10.0.0.5`, `169.254.169.254`, `[::1]`, `.internal`. | Unitaire **PASS** (`test_ssrf_blocks_private_loopback_metadata_and_http`). |
| SEC-06 | Anti-triche évaluations (`is_correct`, `explanation`, `rubric`, `awarded_points`, `feedback`). | `REVOKE ALL` + `GRANT SELECT` strict par colonnes sur `app_runtime` vérifié statiquement ; création/notation exécutées par `app_worker`. | Statique **PASS** ; test réel `InsufficientPrivilege` prêt dans `test_database_rls.py`. |
| SEC-07 | Prompt injection embarquée dans un cours (`cours_injection.md`) et fichiers malveillants (EICAR, macros VBA OOXML). | Détection et neutralisation dans `Verifier & Safety Critic` (`verifier/critic.py`) + quarantaine magic-bytes/EICAR/VBA (`document_analyst/extractor.py`). | Unitaire **PASS** (`test_core_engines_stdlib.py`). |

## 2. Contrôles restant obligatoires avant mise en production (Go-Live Gates)

1. Exécuter `scripts/migrate.sh` et `pytest backend/tests/test_database_rls.py` sur un serveur PostgreSQL 16+ réel (service inclus dans `.github/workflows/ci.yml` et `docker-compose.yml`).
2. Réaliser un test d'intrusion externe (OWASP Top 10, IDOR, XSS extraits, liens signés expirés, revue IAM AWS).
3. Finaliser la revue juridique locale mineurs/consentement (Cameroun et pays cibles) avant toute ouverture publique (§12.3).
