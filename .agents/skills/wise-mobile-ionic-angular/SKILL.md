---
name: wise-mobile-ionic-angular
description: P2 mobile hybrid architecture skill for Angular 19+ Zoneless/Signals + Ionic 8 + Spartan UI + Capacitor with touch-zone ergonomics, 44x44px hit targets, safe-area insets, and offline-first sync.
---

# WISE Mobile Stack (Angular + Ionic 8 + Spartan + Capacitor)

Never mix React UI imports into this stack; load only when working on a Capacitor/Ionic mobile target.

## Key Constraints
1. **Zoneless & Signals**: `provideZonelessChangeDetection()`, `withViewTransitions({ skipInitialTransition: true })`, Signals-based UI store (`owlState`, `theme`, `uiStyle`, `voiceAmplitude`).
2. **Ionic Containment**: Use Ionic strictly for `ion-app`, `ion-router-outlet`, `ion-content`, `ion-menu`, and breakpoint `ion-modal` (`[0, 0.35, 0.65, 0.92]`) with `rippleEffect: false`; style controls via `@spartan-ng/brain` (`Taiga UI`/`SparkNG`/`Konsta`) + `Open Props` `:host` + `@wise/design-tokens`.
3. **Mobile Ergonomics**: Primary controls in lower thumb third, `>= 44x44px` hit targets, `16px` input font to prevent iOS/Android auto-zoom, `embla-carousel` (`MIT`) for FSRS card swiping, full `env(safe-area-inset-*)` support, and calibrated `Capacitor Haptics`.
