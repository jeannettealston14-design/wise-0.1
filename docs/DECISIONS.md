# Registre des Décisions d'Architecture et Corrections — v2.5.1

Date de mise à jour : **03 décembre 2026**  
Ce document regroupe les décisions d'origine du cahier des charges (D-01 à D-20), les décisions d'ingénierie Phase 0 (D-21 à D-29), l'arbitrage multimodal (D-30) et les décisions d'architecture, sécurité et conformité ISO v2.2–v2.5.1 (**D-31 à D-36**).

## 1. Décisions issues du Cahier des Charges v2.0 (D-01 à D-20)

| ID | Domaine | Décision actée | Justification synthétique |
|---|---|---|---|
| D-01 | Produit | Tuteur ancré dans le support et la progression mesurée | Évite le piège du chatbot généraliste sans continuité pédagogique. |
| D-02 | Concurrence | Moat = provenance versionnée + boucle de mastery | Aucune exclusivité artificielle face aux acteurs généralistes. |
| D-03 | XLSX | Hors P0 initial ; lecture structurée en P1 (activée via D-30) | Formules/graphiques complexes exposent à des erreurs silencieuses. |
| D-04 | Image/OCR | Imprimé et PDF scannés avec calibration par seuils | Manuscrit avancé trop variable sans validation dédiée. |
| D-05 | Audio/Vidéo | Audio & Vidéo horodatés via FFmpeg et `transcript_segments` | Coûts de calcul/stockage et tests de qualité distincts. |
| D-06 | URL | P0 exclu ; téléchargement HTTPS direct anti-SSRF reporté | Aucun scraping général ni iframe canonique. |
| D-07 | Voix temps réel | Appel vocal bidirectionnel `F-025` avec modération continue | Exige une boucle temps réel et une modération audio continue. |
| D-08 | Versionnement | Table `resource_versions` immuable + `current_version_id` | Préserve la validité historique des citations après mise à jour. |
| D-09 | Confiance | `source_blocks.extraction_confidence` + seuils 0,85 / 0,70 | Décision d'usage prise au niveau du bloc, pas de la moyenne globale. |
| D-10 | SourceBlock | `source_blocks` + `resource_chunk_blocks` (offsets exacts) | Relie chaque chunk de recherche à sa preuve localisable. |
| D-11 | Diarisation | `transcript_segments.speaker_label` non nominatif | Un segment audio temporel peut contenir plusieurs locuteurs. |
| D-12 | RLS | `SET LOCAL app.user_id` / `app.org_id` + `ENABLE` & `FORCE RLS` | Cloisonnement multi-tenant au niveau PostgreSQL, deny-by-default. |
| D-13 | Recherche FTS | `regconfig 'french'` pour `fr*`, fallback `'simple'` | Normalisation morphologique française pour le marché de lancement. |
| D-14 | Embedding | 1536 dims (`text-embedding-3-small`), espaces isolés | Dans la limite HNSW 2000 dims de pgvector ; pas de mélange d'espaces. |
| D-15 | Diagnostic | `assessment_kind = 'diagnostic'` conservé, poids 0,50 | Positionnement initial non certificatif pour le plan de révision. |
| D-16 | Mastery | Formule pondérée `mastery-v2.0` + 5 états + empreinte question | Évite le 100 % artificiel et le gonflement par répétition du même item. |
| D-17 | Architecture | Monolithe modulaire FastAPI + workers séparés | Réduit le coût d'exploitation (pas de microservices prématurés ni K8s). |
| D-18 | Capacité | 5 000 sessions connectées ; 100 générations IA nominales (200 burst) | Distingue sessions web actives et concurrence LLM réelle. |
| D-19 | Recette produit | Gain moyen ΔScore J+7 ≥ +12 pts sur ≥ 30 apprenants (pilote) | Mesure la rétention réelle plutôt que la simple satisfaction. |
| D-20 | Hébergement | AWS Paris (`eu-west-3`), multi-AZ, ECS Fargate, RDS, Redis, SQS, S3 | Base sécurisée et reproductible localement via Docker. |

## 2. Décisions d'ingénierie Phase 0 & Multimédia (D-21 à D-30)

| ID | Problème / Besoin | Décision technique retenue |
|---|---|---|
| D-21 | `courses_shared_read` excluait les apprenants inscrits sur un cours privé. | Fonction `SECURITY DEFINER` bornée `app.is_course_member(uuid)` dans `003_v2_0_1_p0_hardening.sql`. |
| D-22 | `REVOKE ALL` sur `assessments/items/choices` bloquait la création enseignant via `app_runtime`. | Conserver la privation de lecture des corrigés sur `app_runtime` et router création/publication/correction via `app_worker` après vérification RBAC. |
| D-23 | `app_admin` sans `SELECT` sur `courses` et transition `learner_guardians` `pending` → `active` bloquée. | Policies `app_admin` auditées + confirmation élève obligatoire avant activation (`003`/`004`). |
| D-24 | `assessment_items` sans rattachement source/objectif/empreinte. | Colonnes ajoutées dans `003_v2_0_1_p0_hardening.sql` avec contrainte de traçabilité. |
| D-25 | Colonnes P0 manquantes (invitations, signalement citation, `age_band`, rappels, `correlation_id`, `deleted_at`). | Ajout dans `003_v2_0_1_p0_hardening.sql` + tables `course_invitations` et `user_refresh_tokens`. |
| D-26 | Double FK contradictoire sur `source_blocks.parent_block_id` et coexistence index HNSW v1/v2. | Suppression de la FK redondante et de l'index HNSW v1.0 non filtré. |
| D-27 | Droits `usage_ledger` et `audit_events`. | `INSERT` `app_runtime` limité à ses propres lignes sur `usage_ledger` ; `SELECT` sur `audit_events` réservé à `app_admin`. |
| D-28 | Poids `tutor_guided` absent du barème initial. | Définition explicite `tutor_guided = 0.70` dans `mastery-v2.0`. |
| D-29 | `trg_resource_version_immutable` ne bloquait pas `DELETE`. | Trigger `BEFORE DELETE` bloquant la suppression d'une `resource_version` publiée. |
| D-30 | Activation immédiate XLSX, Audio, Vidéo et Live Voice (`F-021`, `F-022`, `F-024`, `F-025`). | Drapeaux configurables (`ENABLE_P1_XLSX`, `ENABLE_P1_AUDIO`, `ENABLE_P2_VIDEO`, `ENABLE_P2_LIVE_VOICE`), chaîne Live Voice multi-modèles (`live_voice/failover.py`) avec `gemini-3.8-live` en tête et repli `mock-live-voice-v2` uniquement hors production. |

## 3. Décisions d'architecture, sécurité et gouvernance v2.2 – v2.5.1 (D-31 à D-36)

| ID | Périmètre | Décision actée (v2.2 → v2.5.1) | Justification synthétique |
|---|---|---|---|
| **D-31** | **Unification produit & suppression `/wise`** | Retrait complet du prototype antérieur `/wise` (`app/wise/page.tsx`, `local_dev_server.py`, `wise_*.py`) et unification exclusive sur **FastAPI + PostgreSQL 16 + Next.js (`apps/web`)** avec Design System WISE v3 OKLCH (`--wise-*`, thème `#081028`). | Élimine toute dette de maintenance, surface d'attaque non durcie et divergence fonctionnelle entre deux UI/serveurs. |
| **D-32** | **Ingestion 200 Mo / 1 000 p. & streaming async** | Plafonds portés à **200 Mo** (PDF jusqu'à **1 000 pages**, Office, Audio, Vidéo ; **50 Mo** images), bascule asynchrone automatique au-dessus de **15 Mo**, streaming par `SpooledTemporaryFile` + `asyncio.to_thread` + `StreamingResponse` (RFC 5987), et garde anti-Zip-Bomb OOXML par entrée à **30 MiB XML cumulés** vérifiant les octets réels contre `info.file_size`. | Permet les polycopiés volumineux sans saturation mémoire ni blocage de la boucle événementielle ASGI, tout en bloquant les archives ZIP piégées. |
| **D-33** | **Extensions modulaires Lots B/C/D & `ai_guards`** | Montage modulaire des lots B/C/D via `backend/app/extensions.py` (`brain`, `cas`, `compositions`, `study_sheets`, `exam_bank`, `media_search`) sous façade unique `core/ai_guards.py` (mineurs, budget `usage_ledger`, quotas, fail-closed prod) et `next.config.ts` (`proxyTimeout: 600000`, `middlewareClientMaxBodySize: "210mb"`). | Évite la duplication des contrôles critiques de conformité IA/mineurs/budget et garantit l'atomicité des évolutions. |
| **D-34** | **CAS/CAG AST Python pur sans SymPy** | Implémentation déterministe dans `backend/app/cas/engine.py` par analyseur AST Python pur sans `eval()` ni dépendance SymPy : gestion du moins unaire (`-x^2`), solveur polynomial symbolique 1er/2nd degré, dérivées, conversions SI, bornes strictes de nœuds AST, branché en CAG local respectant `support_only`. | Zéro risque d'exécution de code arbitraire (`eval`/`exec`) et zéro surface CVE tierce lourde tout en offrant une exactitude mathématique déterministe. |
| **D-35** | **Gouvernance PhET `CC BY-NC 4.0` & Labos natifs** | Séparation stricte entre les **4 mini-labos HTML5/SVG natifs** exploitables commercialement (titrage pH, Loi d'Ohm, Balistique, Parabole & dérivée) et le catalogue externe **PhET (FR)** sous licence **`CC BY-NC 4.0`**, bloqué lorsque `COMMERCIAL_MODE=true` et désactivé par défaut en iframe (`NEXT_PUBLIC_ENABLE_PHET_EMBED=false`). | Assure la conformité juridique de licence en exploitation commerciale et maintient une CSP sans wildcards ni chargement tiers non désiré. |
| **D-36** | **Durcissement ISO v2.5.1 (migration `008`)** | Migration `008_v2_5_1_iso_hardening.sql` (49 tables `public` 100 % `ENABLE + FORCE RLS`, `COALESCE(app.current_org_id(), app.current_user_id())` sur 6 tables, `UPDATE` `app_runtime` restreint sur `exam_compositions`, `exam_bank_papers_write` scopé org), `paper_id` autoritaire anti-triche, sanitisation `cognitive_brief`, chaîne mineurs `retract`/atomic `ws_ticket` (`GETDEL`), purge RGPD 90 j sur **13 tables** sous `app_worker` + cron EventBridge, `X-Org-Id` strict (`400`/`403`) et retrait de `refresh_token` de `sessionStorage`. | Ferme les écarts de sécurité, confidentialité mineurs, multi-tenancy et conformité RGPD identifiés avant le passage en staging. |
