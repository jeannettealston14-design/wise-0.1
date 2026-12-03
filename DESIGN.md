# WISE — Contrat Maître Design Engineering v3 (`DESIGN.md`)

> Référentiel unique de direction artistique, géométrie optique, motion 60 fps iGPU, accessibilité WCAG AAA et qualité QA pour les interfaces **WISE** (Desktop PowerWeb `1366×768` & Mobile Android `360–480px`).

## 1. Direction Artistique & Protocole Anti-Slop
- **Style** : Minimalisme académique futuriste, sobre et calme, centré sur la concentration et l'apprentissage.
- **Règle d'or** : Tout effet visuel (opacité, bordure, ombre, translation) sert la hiérarchie, le retour d'état ou le guidage. Aucun ornement gratuit.
- **12 Interdits absolus** :
  1. Zéro dégradé violet/magenta néon IA.
  2. Zéro halo permanent (`glow`) autour des cartes au repos.
  3. Maximum **1 surface** `backdrop-filter` par viewport (`wise-liquid-glass` désactivé si imbriqué ou `data-gpu-tier="low"`).
  4. Zéro WebGL / particules décoratives en arrière-plan.
  5. Zéro grille uniforme 3×3 sans hiérarchie d'étude.
  6. Zéro « card soup » (utiliser des espacements et filets `1px` plutôt que tout enfermer dans des cartes).
  7. Zéro confetti bruyant ou gamification infantilisante.
  8. Zéro toast intrusif pendant une session d'étude active.
  9. Zéro skeleton clignotant `> 2s`.
  10. Animations strictement limitées à `transform`, `opacity` et `clip-path` (GPU composite).
  11. Zéro texte marketing creux ; micro-copie factuelle et courte en français avec orthotypographie fine (`\u202F`).
  12. **Zéro couleur hexadécimale brute** dans les composants UI : 100 % tokens `--wise-*`.

## 2. Matrice Colorimétrique OKLCH (Contraste WCAG AAA ≥ 7:1)
- **Surfaces Sombre (`data-theme="dark"` / `.dark`, Dark-First)** :
  - `s0.canvas` : `#081028` (`oklch(0.1814 0.0506 267.18)`) — jamais `#000000` pur
  - `s1.base` : `#0F1A38` (`oklch(0.2266 0.0602 266.50)`)
  - `s2.subtle` : `#152348` (`oklch(0.2663 0.0715 266.10)`)
  - `s3.raised` : `#1C2E5C` (`oklch(0.3132 0.0855 265.64)`)
  - `s4.overlay` : `#23386E` (`oklch(0.3545 0.0972 265.69)`)
- **Surfaces Clair** : `s0 #F7F8FA` | `s1 #FFFFFF` | `s2 #EFF2F7` | `s3 #E4E9F2` | `s4 #FFFFFF`.
- **Textes (AAA ≥ 7:1)** :
  - Clair : `t1 #0B1324` (`17.44:1` / `18.54:1`), `t2 #263449` (`11.83:1`), `t3 #43536B` (`7.35:1`), `t4 #667790` (inactif uniquement)
  - Sombre : `t1 #F4F7FC` (`17.54:1`), `t2 #D0DCF0` (`13.61:1`), `t3 #9EB3D6` (`8.85:1`), `t4 #6B82AC` (inactif uniquement)
- **Identité Hibou WISE** : Bleu Cobalt `#1E7CF2` (`oklch(0.6005 0.1962 257.10)`), Bleu Profond `#0E5CD6` (`oklch(0.5104 0.2005 260.32)`), Or Ambré `#F5A623` (`oklch(0.7837 0.1587 72.99)`), Cyan `#38BDF8` (`oklch(0.7535 0.1390 232.66)`).
- **Accents configurables en direct (`data-accent`)** : `ocean` (défaut), `violet`, `mint`, `coral`, `amber`.

## 3. Géométrie Concentrique & Typographie
- **Polices** : `Inter` (`--font-sans`), `Plus Jakarta Sans` (`--font-display`, graisse `600–700`, `-0.02em`), `JetBrains Mono` (`--font-mono`, `tabular-nums` sur compteurs/horodatages).
- **Échelles texte (`data-text-scale`)** : `sm (0.9375)`, `md (1.0)`, `lg (1.125)`, `xl (1.25)`. Mesure de lecture `max-inline-size: 65ch`.
- **Rayons (`data-ui-style`)** : `crisp (8px/6px)`, `soft (16px/10px)`, `rounded (24px/14px)`. Squircles CSS `@supports (corner-shape: squircle)`.
- **Loi concentrique 3 niveaux** : `R_interne = max(4px, R_externe - padding - border)` (ex. `24px -> 15px -> 8px`).
- **Z-Index strict** : `--z-base: 0`, `--z-sticky: 10`, `--z-chrome: 20`, `--z-drawer: 30`, `--z-popover: 40`, `--z-modal: 50`, `--z-toast: 60`, `--z-skip: 70`.

## 4. Mascotte : Le Petit Hibou Bleu (`WiseOwlMascot`)
- **Budget** : SVG multicouche ≤ 8 ko (`#layer-aura`, `#layer-wing-l/r`, `#layer-body`, `#layer-eye-rings`, `#layer-pupils` bornées à `±3px`, `#layer-beak`, `#layer-fx`), zéro `<feGaussianBlur>` animé, zéro WebGL.
- **8 états fonctionnels** : `idle` (Repos), `reading_pdf` (Lecture PDF), `thinking` (Réflexion), `explaining` (Explication `--voice-amp`), `guiding` (Guidage), `listening` (Écoute), `celebrating` (Bravo, rebond sobre sans confetti), `hint` (Indice).

## 5. Physique Motion & Accessibilité
- **Architecture 90/10** : View Transitions (Circular Reveal Clair/Sombre `240ms`), CSS GPU-only (`transform`, `opacity`, `clip-path`), `@media (prefers-reduced-motion: reduce)` total.
- **Cibles tactiles** : `≥ 44×44px` sur actions et en-têtes ; `CLS < 0.05` ; `0` overflow horizontal à `375×812` et `1366×768`.

## 6. Porte QA Bloquante (`/100`, Seuil ≥ 90 & 0 échec `[P0]`)
1. Anti-Slop & Identité (`/20`)
2. Géométrie & Tokens (`/20`, dont `[P0]` zéro hex brut hors tokens)
3. Motion & Hibou (`/15`, dont `[P0]` `prefers-reduced-motion`)
4. Multi-Stack & Responsive (`/20`, dont `[P0]` zéro overflow `375×812` / `1366×768`)
5. Performance iGPU & Streaming (`/15`, dont `[P0]` GPU-only transforms)
6. Accessibilité & Sécurité R-025 (`/10`, dont `[P0]` `axe-core` WCAG + `aria-live` + lockfile R-025)

---

## 7. Pépites Open-Source Sous-Cotées & Alternatives Gratuites Ultra-Puissantes (2024–2026)

| Catégorie | Projet GitHub (Licence) | Remplace | Pourquoi c'est optimal pour WISE |
|---|---|---|---|
| **Hibou 8 états (Runtime)** | `LottieFiles/dotlottie-web` (`MIT`) | Rive Pro / WebGL lourd | Cœur Rust + WASM (`ThorVG`) Canvas2D + `DotLottieWorker` (`OffscreenCanvas`) → 60 fps sur Intel UHD & Android modeste. |
| **Éditeur vectoriel Hibou** | `Glaxnimate` (KDE, `GPL-3.0-or-later` outil auteur) | Rive Editor / After Effects | Éditeur vectoriel gratuit exportant directement en `.lottie` / SVG animé propre, sans runtime propriétaire embarqué. |
| **Design & Maquettes MCP** | `penpot/penpot` (`MPL-2.0`) | Figma payant | Plateforme open-source auto-hébergeable, Design Tokens W3C natifs et serveur MCP. |
| **Théming `shadcn/ui`** | `jnsahaj/tweakcn` (`Apache-2.0`) | Thèmes shadcn génériques | Calibration visuelle OKLCH/Tailwind sans le look générique par défaut. |
| **Mobile Tailwind iOS/MD** | `konstaui/konsta` (`MIT`) | Habillage Ionic lourd | Composants iOS/Material en Tailwind pur compatibles Capacitor/React. |
| **Écosystème Angular** | `taiga-family/taiga-ui` (`Apache-2.0`) & `SparkNG` (`MIT`) | PrimeNG commercial | Composants `OnPush` pilotés par variables CSS / fork 100 % MIT Angular. |
| **Ancrage Hibou / Popovers** | `floating-ui/floating-ui` (`MIT`) | Calculs manuels fragiles | Positionnement dynamique exact du Hibou près des citations Docling sans déborder. |
| **Swipe & Flashcards** | `davidjerleke/embla-carousel` (`MIT`) | Swiper lourd | Zéro dépendance, swipe fluide sur tactile pour piles FSRS et carrousels d'exercices. |
| **Primitives CSS & Shadow DOM** | `argyleink/open-props` (`MIT`) | Frameworks CSS lourds | Variables CSS pures + générateur `:host` natif pour Shadow DOM Ionic. |
| **Alertes critiques sobres** | `emilkowalski/sonner` (`MIT`) | Toasts génériques | Réservé strictement aux alertes critiques (passage hors-ligne / sync réussie), jamais en spam d'étude. |

### Règles d'intégration R-025
1. Stack Hibou avancée : Modéliser dans **Glaxnimate** → empaqueter `.lottie` → exécuter via `dotlottie-web` (`DotLottieWorker` Canvas2D) → ancrer via `Floating UI`.
2. Stack Mobile hybride : **Capacitor** + **Angular Zoneless / Signals** + **Spartan UI** (`Taiga UI` / `SparkNG` / `Konsta`) + **Open Props** (`:host`) + **Embla Carousel**.
3. Tout paquet intégré en runtime doit être épinglé dans `.agents/skills-lock.json` et stylé exclusivement via `--wise-*`.
