# WISE — Design Engineering v3.4 (Design System & Motion Contract)

> **Règle cardinale :** L'attention de l'étudiant et sa clarté cognitive priment sur l'application. Une interface épurée, apaisante, sans bruit visuel (« zero AI-slop »), combinant **Glassmorphism 2.0**, **Dark Mode Elevation** avec **Hub Bento 8 tons** appliqué aux deux thèmes (clair et sombre), textures satinées **Veluno**, **palette chromatique élevée à 8 tons doux et homogènes** sans dégradé violet, typographie éditoriale colorée, **Chouette 3D volumétrique Cobalt & Ambre**, animation d'accueil **ChainX + Sparkly** de 4 secondes, effets de scroll/profondeur 3D/spotlight et fonds animés sans dépendance externe (inspirés **React Bits**, **Skiper UI** et **Vengeance UI**), lois ergonomiques (**Hick**, **Fitts**, **Point Focal Unique**) et physique d'animation GPU 60 fps.

---

## 1. Anti-Slop & Règles Architecturales (Invariants QA)

1. **Zéro couleur hexadécimale brute (`#[0-9a-fA-F]{3,8}`)** dans `apps/web/components/` et `apps/web/features/` : toutes les couleurs proviennent des variables CSS sémantiques `--wise-*` définies en OKLCH dans [globals.css](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/app/globals.css).
2. **Zéro `<feGaussianBlur>`** dans [WiseOwlMascot.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/components/wise/WiseOwlMascot.tsx) : le volume 3D de la mascotte repose exclusivement sur des dégradés vectoriels multi-stops (`radialGradient` / `linearGradient`) et des reflets spéculaires propres.
3. **Maximalement 1 surface `.wise-liquid-glass` floutée (`backdrop-filter: blur(14px)`) par viewport** : l'imbrication `.wise-liquid-glass .wise-liquid-glass` et le mode `:root[data-gpu-tier="low"]` basculent automatiquement sur `--wise-glass-bg-strong` sans flou coûteux.
4. **Animations 100 % GPU** (`transform`, `opacity`, `clip-path`) : aucune animation sur `width`, `height`, `top`, `left` ou `margin`.
5. **Respect strict de `prefers-reduced-motion: reduce`** : désactivation immédiate des transitions, du splash d'accueil (`.wise-splash-veil`), du décalage hover d'élévation et révélation instantanée des masques (`.wise-mask-reveal`).
6. **Typographie & Lisibilité** : `Plus Jakarta Sans` + `Inter`, échelle fluide `--wise-scale`, chiffres tabulaires (`.tabular-nums`) sur tous les compteurs/scores/minuteurs, largeur de lecture bornée (`max-w-[65ch]`).
7. **Géométrie cohérente** : rayons harmonisés par `--wise-ui-style` (`crisp`, `soft`, `rounded`), `.wise-squircle` avec support progressif `corner-shape: squircle`.

---

## 2. Surfaces, Élevation & Palette OKLCH (Thèmes Clair & Sombre)

| Surface / Principe | Classe / Tokens | Rôle Pédagogique |
| :--- | :--- | :--- |
| **Glassmorphism 2.0** | `.wise-liquid-glass`, `--wise-glass-bg`, `--wise-glass-specular`, `--wise-glass-tint`, `--wise-glass-bg-strong` | En-tête mobile flottant, carte centrale du splash intro et panneaux contextuels translucides à réfraction douce. |
| **Veluno Satin** | `.wise-veluno-surface`, `--wise-veluno-sheen`, `--wise-veluno-specular` | Surfaces tactiles satinées d'accueil et d'onboarding (`AuthView`), lisible sans reflet agressif. |
| **Dark Mode Elevation (Clair & Sombre)** | `--wise-s0`, `--wise-s1`, `--wise-s2`, `--wise-b1..b3`, `.wise-elevation-card`, `--wise-elev-hover-shadow` | Séparation par strate d'élévation et bordure lumineuse fine dans les deux thèmes (pas d'ombres boueuses). |
| **Hub Bento Dark Mode Elevation (8 tons)** | `--wise-bento-{lime,cream,yellow,orange,sky,rose,violet,mono}-{bg,ink,border,glow}`, `.wise-bento-card`, `.wise-bento-action` | Tuiles d'accueil asymétriques contrastées à lueur ambiante ciblée et flèche circulaire `↗` ([BentoTile.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/components/ui/BentoTile.tsx)), sans aucun dégradé violet. |
| **Palette sémantique 8 tons (Clair & Sombre)** | `--wise-tile-{sky,lime,yellow,orange,rose,violet,cream,mono}-{bg,ink,border,dot}` & `[data-wise-tone]` | Distinction chromatique calme et homogène (bleu, vert, jaune, orange, rose, violet mat sans dégradé, blanc cassé, noir doux) des onglets, dossiers et studios dans les deux thèmes. |
| **Typographie éditoriale colorée** | `--wise-font-display`, `--wise-font-sans`, `--wise-font-mono`, `.wise-display-title`, `.wise-eyebrow` | Titres structurés hors ligne à fort contraste, sur-titres colorés accessibles et chiffres tabulaires alignés. |
| **Accents accessibles WCAG** | `ocean`, `violet`, `mint`, `coral`, `amber` (`--wise-accent`, `--wise-accent-hover`, `--wise-accent-text`, `--wise-accent-subtle`, `--wise-on-accent`) | Contraste validé >= 4.5:1 en mode clair et sombre. |

---

## 3. Mascotte 3D Volumétrique (`WiseOwlMascot`) & Accueil 4 s (`WiseSplashIntro`)

- **Chouette 3D Cobalt & Or** ([WiseOwlMascot.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/components/wise/WiseOwlMascot.tsx)) :
  - `#layer-body` volumétrique, plumage ventral à chevrons, serres dorées à 3 doigts posées sur une ombre au sol, yeux expressifs à double éclat spéculaire.
  - **8 états sémantiques** (`idle`, `listening`, `thinking`, `speaking`, `explaining`, `celebrating`, `concerned`, `sleeping`) exposés via `data-owl-state` et `OWL_STATE_LABELS`.
- **Introduction cinématique 4 secondes** ([WiseSplashIntro.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/components/wise/WiseSplashIntro.tsx)) :
  - **Style ChainX** : progression chaînée GPU (`scaleX`) sur 4 nœuds — `Initialisation` → `Supports` → `Maîtrise` → `Prêt` — sur carte `.wise-liquid-glass`.
  - **Sparkly minimaliste** : 4 étoiles CSS à 4 pointes sobres activées par paliers sans surcharge visuelle, suivi d'un voile atmosphérique en fondu avant l'entrée dans l'espace.
  - Accessibilité : `role="dialog"`, bouton `Passer l'intro` (`min-h-[44px]`), fermeture par touche `Escape`, auto-skip sous `prefers-reduced-motion: reduce`, tests Vitest et navigateurs déjà visités (`sessionStorage`).

---

## 4. Primitives de Mouvement & Loi de Fréquence

### Loi de Fréquence d'Animation (`globals.css`)
- **Haute fréquence (`[data-motion-freq="high"]` → `--wise-dur-high`)** : actions répétitives (navigation sidebar, barre mobile, toggles, puces de prompt, retour audio) — réponse ultra-vive et contenue (`95ms`).
- **Fréquence moyenne (`[data-motion-freq="medium"]` → `--wise-dur-medium`)** : actions ponctuelles (conversion en flashcards FSRS, génération de rétro-planning, révélations de cartes) (`200ms`).
- **Basse fréquence (`[data-motion-freq="low"]` → `--wise-dur-low` / `.wise-success-pulse`)** : célébrations rares de réussite, ouverture modale ou fin de séquence (`420ms`).

### Primitives UI GPU ([components/ui](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/components/ui/index.ts))
- **`BlurIconSwap`** : permutation d'icônes en fondu/flou croisé (`grid-area: 1/1`, attribut `data-active="true"|"false"`) sans démontage brutal du DOM.
- **`MorphExpand`** : déploiement en place par grille CSS (`grid-rows-[0fr]` ↔ `grid-rows-[1fr]`, `data-expanded`, variantes `elevated` | `glass`) plutôt que de remplacer brutalement la carte.
- **`MaskReveal`** : apparition directionnelle par `clip-path` + translation GPU échelonnée (`data-mask-reveal="true"`, `.wise-mask-reveal`, `delayMs`).
- **`ElasticScrollArea`** : défilement élastique aux bornes haut/bas combiné à la barre translucide fine inspirée de **Windows 11** (`.wise-win11-scroll`, `data-elastic-scroll="true"`) et rail de progression de scroll (`showScrollProgress`, `[data-scroll-progress="true"]`).
- **`AmbientBackdrop`** ([AmbientBackdrop.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/components/ui/AmbientBackdrop.tsx)) : fonds animés GPU (`aurora`, `dot-grid`, `combined`) utilisant `--wise-grid-dot` et `--wise-aurora-{a,b,c}` sans surcharge visuelle.
- **`SpotlightCard`** ([SpotlightCard.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/components/ui/SpotlightCard.tsx)) & **`TiltCard3D`** ([TiltCard3D.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/components/ui/TiltCard3D.tsx)) : halo lumineux et inclinaison 3D CSS (`perspective(900px)`) suivis au pointeur via variables CSS (`--spot-x/y`, `--tilt-rx/ry`) sans re-rendu React.
- **`ScrollReveal`** ([ScrollReveal.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/components/ui/ScrollReveal.tsx)), **`BlurText`** ([BlurText.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/components/ui/BlurText.tsx)) & **`AnimatedCounter`** ([AnimatedCounter.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/components/ui/AnimatedCounter.tsx)) : révélation progressive au défilement (`IntersectionObserver`), entrée typographique mot-à-mot floutée avec option `.wise-shiny-text` et compteurs tabulaires animés.
- **`ToneTab`** ([ToneTab.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/components/ui/ToneTab.tsx)) : composant unifié multi-variantes (`sidebar`, `dock`, `pill`, `card`) animant en GPU tous les onglets intérieurs, filtres et dossiers (`LibraryAndViewer`, `StudyWorkspace`, `ActiveRecallStudio`, `StudySheetsView`, `CasVerifierPanel`, `FlashcardsFsrsView`, `TutorWorkspace`, `LiveWhiteboardPanel`, `InteractiveStemLab`) avec la palette 8 tons homogène (zéro dégradé violet).
- **`BentoTile`** ([BentoTile.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/components/ui/BentoTile.tsx)) : bloc chromatique élevé **Dark Mode Elevation** (`data-bento-tone`, inclinaison 3D `tilt3d`, reflet spéculaire `.wise-3d-glare`, étoile Sparkly optionnelle, flèche d'action circulaire `.wise-bento-action`) pilotant le Hub du tableau de bord ([DashboardWorkspace.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/features/dashboard/DashboardWorkspace.tsx)).
- **`Button` tactile** : props `motionFreq` et `confirmed` déclenchant `.wise-click-confirm` (`scale3d(0.97, 0.97, 1)`) et `.wise-success-pulse` avec anneau lumineux `--wise-success`.

---

## 5. Ergonomie Cognitive (Hick, Fitts & Point Focal Unique)

- **Loi de Hick (réduction de charge décisionnelle)** :
  - Sidebar regroupée en deux pôles clairs (`Étude`, `Profil & Pilotage`).
  - Barre mobile inférieure limitée à 5 accès directs (`mobile-bottom-nav`, indicateur actif supérieur 4 px).
  - Espace d'étude ([StudyWorkspace.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/features/study/StudyWorkspace.tsx)) filtrable en 4 pôles (`Vue complète`, `Réviser`, `Structurer`, `Analyser`).
- **Loi de Fitts (cibles larges et proches de l'action)** :
  - Toutes les actions primaires et tactiles respectent `min-h-[44px]` à `min-h-[48px]` et sont ancrées immédiatement à côté des champs ou cartes concernés (`AuthView`, `TutorWorkspace`, `StudySheetsView`, `WeeklyScheduleView`).
- **Point Focal Unique** :
  - Un seul CTA principal (`variant="focal"` / `primary`) mis en avant par vue, les actions secondaires restant hiérarchiquement discrètes (`outline` / `ghost`).

---

## 6. Critères de Validation QA (`apps/web`)

1. TypeScript strict (`npx tsc --noEmit`) : 0 erreur.
2. ESLint (`npx eslint . --max-warnings=0`) : 0 avertissement, 0 erreur.
3. Suite Vitest (`npx vitest run`) : 100 % verte, dont [wise-design-v3.test.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/tests/wise-design-v3.test.tsx) et [design-v3-1-glass-motion.test.tsx](file:///C:/Users/USER/Downloads/agent-pedagogique/apps/web/tests/design-v3-1-glass-motion.test.tsx).
4. Audit statique ([verify_frontend_static.mjs](file:///C:/Users/USER/Downloads/agent-pedagogique/scripts/verify_frontend_static.mjs)) + audit zéro hex dans `components/` et `features/`.
5. Build Next.js de production (`npm run build`) : exit `0`.
