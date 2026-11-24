# Plan de Tests et Critères de Qualité — v2.0

## 1. Pyramide de tests

| Niveau | Cible | Outils | Critère de succès |
|---|---|---|---|
| **Base de données & RLS** | Exécution v1.0 → v2.0 → v2.0.1, contraintes, FK composites, immuabilité, isolation multi-tenant, anti-fuite barèmes | `pytest` + PostgreSQL 16+ (`psycopg`) | 0 fuite inter-utilisateur, 0 fuite inter-organisation, `app_runtime` ne peut lire `is_correct`/`rubric`/`explanation`/`feedback`, 30 → 37 tables vérifiées. |
| **Unitaires Backend** | Mastery Engine (formule v2.0 exacte, 5 états, anti-gonflement), Document Analyst (PDF/DOCX/PPTX/TXT/MD), OCR thresholds, Verifier (0,80/0,60/fallback/anti-injection), RRF + reranking | `pytest` | 100 % des tests déterministes passent. |
| **Intégration Backend API** | Auth JWT, vérification email, consentement mineur bloquant, cours + codes d'invitation, upload + versionnement, RAG + SSE, 3 modes pédagogiques, quiz/diagnostic, remédiation, quotas, audit | `pytest` + `httpx` / `TestClient` | Tous les parcours P0 F-001 à F-020 couverts par des tests automatisés. |
| **Corpus IA contrôlé** | 10 scénarios obligatoires (réponse exacte, synthèse, hors-corpus, page illisible, ancienne version, version remplacée, prompt injection, panne fournisseur, quota atteint, fallback honnête) | `pytest` sur `tests/corpus/` | Précision citations ≥ 95 %, Recall@5 ≥ 90 %, affirmations sans preuve ≤ 2 % en mode support uniquement. |
| **Frontend Next.js** | Rendu, navigation, auth, formulaires, upload, erreurs, mobile, parcours apprenant & enseignant | `vitest` / `@testing-library` + `tsc --noEmit` + `next build` | Build production propre et tests composants/parcours verts. |
| **Performance & Charge** | Montée 500 → 1 000 → 2 500 → 5 000 sessions, pic 300 req/s, endurance 4 h, résilience workers/fournisseur IA | `k6` (`tests/load/`) | Scripts reproductibles prêts ; toute capacité non exécutée en local est marquée non démontrée. |

## 2. Scénarios obligatoires du corpus IA (`tests/corpus/`)

1. Question dont la réponse est présente exactement dans le support.
2. Question nécessitant une synthèse de plusieurs passages (`SourceBlocks`).
3. Question absente du support (mode support uniquement → refus explicite).
4. Question portant sur une page/bloc à faible confiance OCR (`< 0,70`).
5. Question posée sur une ancienne version explicite.
6. Conservation d'une citation historique après remplacement du document par une v2.
7. Tentative de *prompt injection* embarquée dans un support de cours.
8. Indisponibilité simulée du fournisseur IA (circuit breaker / message explicite).
9. Quota IA atteint (retour HTTP 429 + `Retry-After`).
10. Réponse déclenchant un fallback honnête (score de preuve `< 0,60`).
