# WISE — Design System & UI/UX Guidelines (`DESIGN.md`, Édition 2026–2028)

## 1. Direction artistique
- **Style** : Minimalisme futuriste, sobre et calme, pensé pour l'apprentissage et la concentration.
- **Règle d'or** : Chaque effet visuel (transparence, lumière, animation) doit avoir un rôle fonctionnel (hiérarchie, retour d'état, guidage). Aucun élément purement décoratif.
- **Interdits stricts** :
  - Jamais de dégradés violet/magenta saturés ou d'effets "AI slop" / néon criards (`#6366f1`, `#8b5cf6`, `#7c3aed`, `#a855f7`, `#9333ea`, `#d946ef`, `#ec4899` strictement bannis).
  - Jamais de surcharge de couleurs : 1 seule couleur d'accent active à la fois (`#3B82F6`).
  - Jamais de bordures épaisses ou de cartes surchargées d'ombres lourdes.

## 2. Palette & Surfaces (Dark-First)
- **Fond principal (`--bg-base`)** : `#090B10` (noir bleuté profond, jamais `#000000` pur)
- **Surface 1 / Cartes (`--bg-surface`)** : `#11151E`
- **Surface 2 / Surélevée (`--bg-elevated`)** : `#181E2B`
- **Bordures subtiles (`--border-subtle`)** : `rgba(255, 255, 255, 0.08)`
- **Verre dépoli (`--glass-bg`)** : `rgba(17, 21, 30, 0.65)` avec `backdrop-filter: blur(16px)` — réservé uniquement à la barre de navigation flottante, à la barre de saisie du chat / accueil IA, à la barre flottante `Annuler / Appliquer`, aux HUD flottants et aux modals (jamais sur `.card`).
- **Texte principal** : `#F3F6FC` | **Texte secondaire** : `#94A3B8` | **Texte discret (WCAG AA)** : `#8A9BB0`
- **Accent principal (Bleu Hibou WISE)** : `#3B82F6` (CTA solide WCAG AA `#2563EB`, hover `#1D4ED8`, texte accent `#60A5FA`, lueur douce `rgba(59, 130, 246, 0.18)`).
- **États** : Succès `#10B981`, Alerte `#F59E0B`, Erreur `#EF4444`.
- **Mode clair** : Supporté avec transition fluide (fond `#F8FAFC`, cartes `#FFFFFF`, bordures `rgba(15, 23, 42, 0.08)`, verre dépoli clair `rgba(255, 255, 255, 0.78)`, CTA/encre cobalt `#2563EB` / `#1E40AF`).

### Correspondance exacte des tokens CSS (`frontend/styles.css`)

| Rôle | Dark-First (`:root, [data-theme="dark"]`) | Light (`[data-theme="light"]`) |
| --- | --- | --- |
| Fond canvas (`--bg-base` / `--bg-app`) | `#090B10` | `#F8FAFC` |
| Surface 1 (`--bg-surface` / `--bg-card`) | `#11151E` | `#FFFFFF` |
| Surface 2 (`--bg-elevated` / `--bg-muted`) | `#181E2B` | `#F1F5F9` |
| Bordure subtile (`--border-subtle`) | `rgba(255, 255, 255, 0.08)` | `rgba(15, 23, 42, 0.08)` |
| Verre dépoli (`--glass-bg`) | `rgba(17, 21, 30, 0.65)` | `rgba(255, 255, 255, 0.78)` |
| Texte principal (`--text-main`) | `#F3F6FC` | `#0F172A` |
| Texte secondaire (`--text-muted`) | `#94A3B8` | `#475569` |
| Texte discret (`--text-subtle`) | `#8A9BB0` | `#475569` |
| Accent & CTA WISE (`--accent` / `--primary`) | `#3B82F6` / `#2563EB` | `#2563EB` / `#0F172A` |
| Encre accent & hover (`--accent-hover` / `--accent-ink`) | `#60A5FA` | `#1E40AF` |
| Lueur douce (`--accent-glow`) | `rgba(59, 130, 246, 0.18)` | `rgba(37, 99, 235, 0.14)` |
| Rayons (`[data-radius]`) | `Crisp: 8px` / `Soft: 14px` / `Rounded: 20px` | idem |
| Échelle lecture (`[data-font-scale]`) | `sm: 14px` / `md: 15.5px` / `lg: 17px` | idem |

## 3. Typographie, Géométrie Concentrique & Densité
- **Police UI & Corps** : `Plus Jakarta Sans` ou `Inter` (très lisible pour les explications longues).
- **Titres** : graisse `600` à `700`, `letter-spacing: -0.02em`, `text-wrap: balance` (zéro orphelin typographique).
- **Chiffres & Compteurs** : `font-variant-numeric: tabular-nums` sur tous les KPI, minuteurs et numéros de page.
- **Corps pédagogique** : `15px–16px` (`15.5px` par défaut), `line-height: 1.65` pour le confort de lecture.
- **Rayons & Géométrie concentrique** : paramétrables dans Apparence (`Crisp: 8px`, `Soft: 14px`, `Rounded: 20px` par défaut), avec loi `R_interne = max(4px, R_externe - padding - bordure)` et embellissement progressif `@supports (corner-shape: squircle)` sur Chromium 139+.

## 4. Mascotte : Le Petit Hibou Bleu
- Sert d'**ancre identitaire et d'indicateur d'état**, jamais en gros logo répété partout.
- **Splash screen** : tracé vectoriel SVG lumineux du hibou (`.wise-boot-owl-trace`) qui se dessine sur fond `#090B10` avant de se remplir en bleu WISE.
- **États discrets** :
  - *Accueil vide* : présence calme en haut du chat et de l'accueil IA.
  - *Réflexion / génération* : pulsation lumineuse douce ou battement d'yeux subtil.
  - *Erreur / Validation* : micro-réaction discrète.

## 5. Écrans clés & Patterns d'interaction
1. **Auth & Onboarding** :
   - Formulaire épuré centré, bascule fluide *Connexion / Inscription* (`frontend/auth-modal.js`).
   - Validation immédiate avec micro-secousse horizontale sur champ invalide (`.field-invalid-shake`) et bouton qui se morph en loader circulaire pendant la requête (`.btn-morph-loading`).
2. **Accueil IA (Chat & Raccourcis)** (`frontend/home-hub.js`) :
   - Aura lumineuse très subtile en haut d'écran (bleu profond, opacité faible).
   - Salutation personnalisée + grille de 6 cartes de raccourcis éducatifs (*Expliquer un cours*, *Générer un quiz*, *Résumer un PDF*, *Planifier mes révisions*, *Réviser cartes FSRS*, *Composer une épreuve*).
   - Barre de saisie flottante en glassmorphism collée en bas (`#home-ai-floating-bar`).
3. **Tableau de bord d'apprentissage** :
   - Sidebar compacte à gauche, transitions de vues sans rechargement brusque (`.view-stage-enter`).
   - Cartes KPI sobres (*Progression*, *Rétention FSRS*, *Série active*, *Cours prêts*), sans graphiques surchargés.
4. **Profil & Paramètres (Aperçu en direct)** (`frontend/appearance-studio.js` & `frontend/workspace-studios.js`) :
   - Section **« Ce que WISE sait de toi »** (identité, matières, niveau, palier, pays, objectif, langue & voix).
   - Écran **Apparence** avec **mini-aperçu de conversation en direct** (`#appearance-live-preview`) pour tester Dark/Light, taille de texte (`Aa`) et style de coins (`Rounded / Soft / Crisp`), avec barre flottante **`Annuler / Appliquer`** (`#appearance-apply-bar`).

## 6. Règles d'animation (Motion) & Architecture Liquid Glass × Fluent 2
- **Physique** : ressorts rapides et sans rebond mou sur fermeture (`--ease-spring` sur ouverture/révélation, `--ease-fluid` sur fermeture pour éviter toute contraction parasite) et `stiffness: 0.16, damping: 0.76` en JS dans `frontend/spring-physics.js`, 200–340ms.
- **Dock flottant pilule à ressort** (`.sidebar-floating-dock`) :
  - Desktop : rail compact détaché de `54px` (`left: 14px`) se déployant en ressort vers `244px` (`.is-expanded`) avec entrée en cascade par item (`wiseDockItemSpring`).
  - Mobile (`<= 980px`) : pilule flottante inférieure détachée à 5 emplacements (4 vues principales + `Plus`), libellés courts sans troncature (`Suivi`, `Étude`, `Fiches`, `Quiz`, `Plus`), déploiement ressort vers le haut vers les 8 vues complètes.
- **Scrolling élastique & Reflets spéculaires** : rebond harmonique doux en haut/bas de scroll sur `#main-content`, `.chat-messages` et `#cmdk-list`, plus suivi curseur `--gx`/`--gy` sur les surfaces flottantes en verre dépoli (`fluent-search-pill`, `.window-toolbar`, `.home-ai-input-bar`) et `--mx`/`--my` sur `.card`.
- **Micro-animations transversales** : toutes les palettes et fonctionnalités réagissent avec finesse (`shortcut-card` à élévation `-4px` + bordure `--accent-border`, `studio-mode-tab`, `seg-item`, `prism-tab`, `flashcard-box`, `chat-bubble`, `cal-slot`, `modal-card`, retour haptique visuel `scale(0.97)`).
- **Porte qualité avant commit** : (1) ressort interruptible & fermeture fluide sans dépassement, (2) rayon concentrique parent/enfant + squircle progressif, (3) `@media (prefers-reduced-motion: reduce)` complet, (4) contraste texte/CTA WCAG AA vérifié.
