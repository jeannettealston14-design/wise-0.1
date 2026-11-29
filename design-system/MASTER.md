# Design System Master — Agent Pédagogue v3.0
*(Synthèse `ui-ux-pro-max` × `heydamir/unslop` × `PLR Studio fluid` × `shadcn/ui` × Apple macOS HIG)*

## 1. Règles strictes Anti-Slop (`heydamir/unslop`)
- **Zéro dégradé violet / indigo** : interdiction totale de `#6366f1`, `#4f46e5`, `#818cf8`, `#a855f7` et de tout `linear-gradient` décoratif.
- **Zéro bouton pilule (`border-radius: 999px` interdit)** : géométrie architecturale nette de type macOS / `shadcn/ui` (`6px` pour boutons, onglets segmentés et étiquettes ; `8px` pour champs et barres flottantes ; `10px` pour panneaux).
- **Zéro emoji de clavier** : suppression intégrale des caractères Unicode illustrés dans le HTML, le JS et l'affichage de l'historique ; utilisation sobre d'icônes vectorielles `1.75px` (`frontend/icons.js`).
- **Zéro titre marketing ou héro bavard** : suppression des bannières `<h1 class="page-title">` et sous-titres promotionnels ; barre d'outils unifiée fine (`42px`) façon Apple Books / Aperçu macOS.
- **Zéro faux avis ou badge artificiel** : aucune mention marketing inventée (« Populaire », faux témoignages, promesses commerciales).

## 2. Palette & Matériaux (Apple Daylight & macOS Sequoia Dark)
- **Fond système (`--bg-app`)** : `#f5f5f7` (clair) / `#0c0c0e` (sombre).
- **Panneaux & Cartes (`--bg-panel`, `--bg-card`)** : `#ffffff` (clair) / `#161618` (sombre).
- **Barre latérale translucide (`--sidebar-bg`)** : `rgba(244, 244, 246, 0.86)` + `backdrop-filter: blur(24px) saturate(180%)` (clair) / `rgba(20, 20, 22, 0.88)` (sombre).
- **Bordure capillaire (`--border`)** : `1px solid #e4e4e7` (clair) / `1px solid #27272a` (sombre).
- **Action primaire (`--primary`)** : `#18181b` texte `#ffffff` (clair) / `#f4f4f5` texte `#09090b` (sombre).
- **Accent fonctionnel unique (`--accent`)** : Bleu système Apple `#0071e3` (clair) / `#0a84ff` (sombre) réservé au ciblage du passage PDF, à la flèche de précision et aux états actifs.

## 3. Typographie & Mouvement (`PLR fluid` & Apple SF)
- **Police** : `-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", Inter, system-ui, sans-serif`.
- **Chiffres tabulaires** : `font-variant-numeric: tabular-nums` sur tous les compteurs, pages et chronomètres.
- **Courbe fluide** : `cubic-bezier(0.16, 1, 0.3, 1)` sur `180ms` (aucun rebond artificiel des cartes au survol).
