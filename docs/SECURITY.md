# Architecture Sécurité, Confidentialité et Conformité — v2.0

## 1. Modèle d'identité et claims PostgreSQL

- **Authentification** : OIDC/OAuth2 + JWT access token court (15 min) + refresh token rotatif stocké haché (SHA-256) avec révocation. Mots de passe hachés avec Argon2id / scrypt + sel aléatoire.
- **Vérification stricte côté serveur** : le middleware API valide la signature JWT, le statut actif du compte, la vérification d'adresse email (`email_verified_at`), et l'appartenance active à l'organisation (`organization_memberships.membership_status = 'active'`) avant d'ouvrir la transaction DB.
- **Isolation par transaction (compatible PgBouncer transaction pooling)** :
  ```sql
  BEGIN;
  SELECT set_config('app.user_id', :verified_user_uuid, true);
  SELECT set_config('app.org_id',  :verified_org_uuid,  true);
  -- requêtes paramétrées de la transaction uniquement
  COMMIT;
  ```
- Le navigateur ne transmet jamais un `org_id` utilisé tel quel dans RLS : l'organisation active est vérifiée dans `organization_memberships` côté backend.

## 2. Séparation des rôles PostgreSQL (moindre privilège, `NOBYPASSRLS`)

| Rôle PostgreSQL | Usage | Exposition navigateur | `BYPASSRLS` | Propriétaire des tables |
|---|---|---|---|---|
| `app_migrator` (owner) | Migrations DDL uniquement | Jamais | Non (mais owner) | Oui |
| `app_runtime` | API utilisateur standard | Via API JWT uniquement | **Non** | **Non** |
| `app_worker` | Workers ingestion, OCR, scoring, création/notation évaluations | **Jamais** | **Non** | **Non** |
| `app_admin` | Gestion contrôlée des appartenances, consentements vérifiés, audit | **Jamais** (API admin MFA + RBAC) | **Non** | **Non** |

Toutes les tables applicatives ont `ENABLE ROW LEVEL SECURITY` et `FORCE ROW LEVEL SECURITY` (comportement *deny-by-default*).

## 3. Protection anti-triche des évaluations

- `app_runtime` ne dispose **d'aucun privilège `SELECT`** sur :
  - `assessment_choices.is_correct`
  - `assessment_items.explanation`, `assessment_items.rubric`
  - `assessment_answers.is_correct`, `assessment_answers.awarded_points`, `assessment_answers.feedback`
- Une tentative (`assessment_attempts`) n'est ouvrable que si `assessments.published_at IS NOT NULL`.
- Le feedback et la correction sont retournés uniquement après soumission (`status = 'graded'`) par le service de notation (`app_worker`), sans jamais divulguer la clé avant test.

## 4. Mineurs et consentement parental (F-017)

- Collecte minimale : `age_band` (tranche d'âge) et `country_code` uniquement (pas de date de naissance complète non nécessaire).
- Règle par pays configurable (`consent_policy_by_country`, sans âge universel figé — ex. 13–16 ans selon États membres UE / RGPD art. 8, et revue juridique locale obligatoire pour le Cameroun et chaque pays de déploiement).
- Blocage strict : tout compte marqué `requires_guardian_consent = true` est bloqué pour tout traitement IA/pédagogique tant qu'il n'existe pas un lien `learner_guardians` (`authorization_status = 'active'`) **et** un `guardian_consents` (`consent_status = 'granted'`, `revoked_at IS NULL`, `consent_scope IN ('ai_processing', 'all_required')`).
- La révocation immédiate par le responsable légal bloque instantanément les traitements IA ultérieurs.
- Au MVP, le parent accède uniquement aux notices, périmètres, statuts et révocation de consentement (jamais de lecture automatique des conversations privées de l'élève).

## 5. Sécurité des fichiers, SSRF et Prompt Injection

- **Validation fichiers** : détection du MIME réel via magic bytes (PDF `%PDF-`, PNG/JPEG/WebP, ZIP/OOXML structure vérifiée pour DOCX/PPTX), contrôle taille/pages, blocage macros (`.docm`, `.pptm`, `vbaProject.bin`), quarantaine avant scan anti-malware.
- **Stockage privé** : aucun binaire en base PostgreSQL ; URLs présignées courtes, buckets privés chiffrés (KMS en AWS).
- **Anti prompt-injection** : tout texte extrait d'un document est encapsulé comme donnée non fiable (`<source_excerpt ...>`), filtré par le module `Verifier & Safety Critic` qui détecte les motifs d'injection d'instructions système et empêche tout déclenchement d'outil ou contournement de citation/ACL.
- **Anti-SSRF (P1 URL fetcher préparé)** : validation stricte HTTPS, pas de redirection automatique, résolution DNS + blocage IP privées/loopback/link-local/métadonnées cloud (`169.254.169.254`, `10.0.0.0/8`, `127.0.0.0/8`, `::1`, etc.).

## 6. Conservation, suppression et audit

- Suppression de compte déclenchée par l'utilisateur : statut `deleted`, délai de grâce de 30 jours (`purge_after`), puis anonymisation/purge opérationnelle sous 90 jours.
- Journalisation immuable dans `audit_events` pour toutes les opérations sensibles (auth, consentement, publication, révocation, accès admin/support break-glass) ; lecture réservée à `app_admin`.
