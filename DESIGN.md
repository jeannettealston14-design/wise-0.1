# WISE Design System (2026 Standards)

Architecture visuelle inspirée des standards `pbakaus/impeccable`, `ui-ux-pro-max`, `anthropics/frontend-design`, `shadcn/ui`, `Linear / Vercel Geist` et `Perplexity`.

## Principes non négociables
- **Zéro aspect formulaire d'époque** : un espace de travail à la fois par onglet (Composition séparée en *Mes épreuves & Chrono* / *Épreuves officielles* / *Générateur de secours*), une barre unifiée façon Perplexity pour cibler une leçon dans Exercices & Quiz, et un bandeau Bento chiffré en Accueil.
- **Zéro dégradé violet et zéro `backdrop-filter`** : profondeur obtenue par une échelle de surfaces nette (papier chaud `#f6f4ef` -> panneau `#fbfaf7` -> carte `#ffffff` / sombre `#090a0f` -> `#101218` -> `#161b26`), bordures hairline `1px`, et ombres douces calibrées.
- **Zéro tout-majuscules agressif sur les titres de cartes** : titres en casse phrase, tracking négatif sur les grands titres (`-0.03em`), métriques alignées (`tabular-nums`).

## Surface Ladder & Tokens
- **Light (*Editorial Ink*)** : `--bg-app: #f6f4ef`, `--sidebar-bg: #efede7`, `--bg-card: #ffffff`, `--primary: #111318`, `--accent: #0284c7`, `--green: #059669`.
- **Dark (*Obsidian Studio*)** : `--bg-app: #090a0f`, `--sidebar-bg: #11141c`, `--bg-card: #161b26`, `--primary: #f8fafc`, `--accent: #38bdf8`, `--green: #10b981`.

## Élément signature
- **Palette de commandes globale `Ctrl + K`** (`command-palette.js`) pour sauter instantanément vers n'importe quel module, chapitre du PDF, import de cours, ou recherche d'épreuve officielle.
