# Problèmes Connus, Corrections Apportées et Blocages d'Environnement

Date : 24 novembre 2026

## 1. Fichiers de référence manquants ou déplacés (Phase 0)

| Élément attendu (Mandat §2) | Constat | Action prise |
|---|---|---|
| `Pack_Agent_Pedagogique_v2.0.zip` | Archive `.zip` absente de `c:\Users\USER\Downloads` ; les 5 fichiers décompressés du pack sont présents directement dans `Downloads`. | Copiés intacts dans `docs/reference/` ; signalé explicitement sans rien inventer. |
| `architecture_v2.png`, `lineage_v2.png`, `mcd_v2.png` | Absents en tant que fichiers séparés dans `Downloads`, présents dans `Agent_Pedagogique_Cahier_des_charges_v2.0.docx` (`word/media/`). | Extraits dans `docs/reference/diagrams/` sous leurs noms canoniques. |

## 2. Anomalies SQL / RLS / Sécurité découvertes et corrigées

| ID | Gravité | Composant | Statut & Correction |
|---|---|---|---|
| ISS-001 | Critique | SQL / RLS `courses` | **CORRIGÉ** dans `003_v2_0_1_p0_hardening.sql` (`app.is_course_member` + D-21). |
| ISS-002 | Critique | SQL / Grants `assessments` | **CORRIGÉ** (création/publication/notation via `app_worker` ; `app_runtime` reste aveugle aux clés de correction, D-22). |
| ISS-003 | Critique | SQL / RLS `course_memberships`, `learner_guardians`, `guardian_consents` | **CORRIGÉ** dans `003_v2_0_1_p0_hardening.sql` (policies `app_admin` + blocage auto-octroi `granted`, D-23). |
| ISS-004 | Critique | SQL `assessment_items` provenance (F-013) | **CORRIGÉ** dans `003_v2_0_1_p0_hardening.sql` (`objective_id`, `source_block_id`, `resource_version_id`, `difficulty`, `question_fingerprint`, D-24). |
| ISS-005 | Élevée | Colonnes P0 manquantes (`course_invitations`, `correlation_id`, `age_band`, `next_review_at`, `flagged_incorrect`, `deleted_at`) | **CORRIGÉ** dans `003_v2_0_1_p0_hardening.sql` (D-25). |
| ISS-006 | Élevée | Double FK contradictoire `source_blocks.parent_block_id`, index HNSW v1.0 non filtré, trigger `DELETE` manquant | **CORRIGÉ** dans `003_v2_0_1_p0_hardening.sql` (D-26, D-29). |
| ISS-007 | Élevée | `usage_ledger` insert `app_runtime`, `audit_events` lisible par utilisateurs, grants schéma `app` manquants | **CORRIGÉ** dans `003_v2_0_1_p0_hardening.sql` (D-27). |
| ISS-008 | Moyenne | Incohérences CDC v2.0 (`F-036` vs `F-025`, Figures 1/4 identiques, Annexe A.6, poids `tutor_guided`) | **DOCUMENTÉ** dans `docs/DECISIONS.md` (D-28). |
| ISS-010 | Critique | Bug découvert par test unitaire : `SSRFBlockedError` héritait de `ValueError` et était avalée par `except ValueError` dans `validate_safe_https_url`. | **CORRIGÉ** dans `backend/app/audio_video/contracts.py` et verrouillé par test de non-régression **PASS**. |

## 3. Blocages d'environnement sur le poste de travail actuel (restants)

| ID | Blocage constaté | Impact | Résolution pour exécution complète |
|---|---|---|---|
| ENV-001 | `docker`, `psql`, `tesseract`, `k6`, `terraform` absents de ce poste Windows. | Impossible d'exécuter localement la migration réelle sur PostgreSQL 16+, l'OCR Tesseract ou la campagne k6 5 000 sessions. | Exécuter `docker compose up -d --build`, `scripts/migrate.sh`, `pytest -v backend/tests`, et la CI `.github/workflows/ci.yml` sur un poste/runner muni de Docker. |
| ENV-002 | Connexions HTTPS sortantes vers `pypi.org` (`ConnectionResetError 10054`) et `registry.npmjs.org` (`TLS handshake timeout`) interrompues depuis ce terminal. | `pip install` et `npm install` n'ont pas pu télécharger les paquets tiers (`fastapi`, `psycopg`, `next`, `vitest`) depuis cette session. | Relancer `pip install -r backend/requirements.txt` et `cd apps/web && npm install && npm test && npm run build` sur un réseau stable ou avec miroir/proxy configuré. |

## 4. Extensions multimodales activées (Décision D-30 — confirmée par l'utilisateur)

- **Excel (`.xlsx`, F-021)** : activé par défaut (`ENABLE_P1_XLSX=true`), lecteur structuré OOXML sans exécution de macros, avec références A1 et avertissements explicites sur formules non recalculées et cellules fusionnées.
- **Audio & Vidéo horodatés (F-022, F-024)** : activés (`ENABLE_P1_AUDIO=true`, `ENABLE_P2_VIDEO=true`) via FFmpeg/FFprobe (extraction réelle d'images-clés JPEG horodatées + segments `transcript_segments` avec `speaker_label` technique). Sans clé API ASR (`OPENAI_API_KEY`), la confiance de transcription est marquée `NULL` (non évaluée) et jamais inventée.
- **Appel vocal live temps réel (F-025)** : activé (`ENABLE_P2_LIVE_VOICE=true`) via WebSocket bidirectionnel `/api/v1/live-voice/ws/{session_id}` + `LiveVoiceCallModal.tsx`, prêt pour `gemini-3.8-live` (`GEMINI_API_KEY` + `google-genai >= 2.3.0`, outils RAG `NON_BLOCKING`), avec repli vocal navigateur (`SpeechRecognition`/`speechSynthesis` + RAG ancré) explicitement identifié `mock-live-voice-v2` lorsqu'aucune clé Gemini n'est configurée.
