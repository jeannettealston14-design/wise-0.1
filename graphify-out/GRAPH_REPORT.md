# Rapport Architectural Graphify — Agent Pédagogue v3.0

## 1. Vue d'ensemble des communautés (Clusters)
- **`core-backend`** (`backend/server.mjs`, `backend/db.mjs`, `backend/ia.mjs`) : Stockage local persistant (`donnees.json` + `uploads/*.pdf`), streaming binaire `/api/cours/:id/original`, validation stricte des citations dans les pages du PDF, salle de composition 4h synchronisée sur l'horloge serveur.
- **`document-graph`** (`frontend/pdf-viewer.js`, `frontend/graphify-engine.js`) : Visionneuse PDF haute fidélité en défilement continu (`pdf.js` `<canvas>` + couche de texte sélectionnable + ciblage visuel `.pdf-focus-callout`) couplée au graphe de connaissances interactif Graphify par cours.
- **`cognitive-tutor`** (`frontend/gemini-client.js`, `frontend/voice-engine.js`) : Pont direct Gemini depuis le navigateur, prismes d'analogies LearnLM et boucle vocale bidirectionnelle continue à 60 images/s.
- **`apple-shadcn-ui`** (`frontend/index.html`, `frontend/styles.css`, `frontend/icons.js`, `frontend/app.js`) : Charte sobre inspirée d'Apple macOS / App Store, tokens structurels `shadcn/ui` et audit `heydamir/unslop` (zéro dégradé criard, zéro emoji de clavier, icônes vectorielles pures).

## 2. Nœuds pivots (« God Nodes »)
1. **`VisualDocumentViewer.focusAndFramePassage`** : Relie chaque réponse ou clic de notion à la zone géométrique exacte sur la page PDF rendue.
2. **`aller_a` + `drawAnimatedBezierArrow`** : Trace la flèche courbe depuis le message du tuteur jusqu'au cadre coloré sur le document PDF avant/pendant l'explication.
3. **`buildCourseKnowledgeGraph`** : Cartographie les chapitres, lois et ponts sémantiques inter-chapitres sans base vectorielle externe.
