---
name: wise-desktop-study-workspace
description: P2 desktop PowerWeb stack skill for Next.js/React 19 + shadcn/Tailwind in WISE — 1366x768 split-view efficiency, <= 48px chrome, KaTeX trust:false streaming, Docling PDF anchors, and 44px FloatingWindow studios.
---

# WISE Desktop Study Workspace (React + Next.js)

Never mix Angular/Ionic imports into `apps/web`. Target crisp legibility on Dell `1366x768` screens (`~656px` usable viewport height).

## Workspace Rules
1. **Compact Chrome**: Sidebar/topbar compact, zero decorative hero banners > `120px`, prioritize reading & active study zones.
2. **Split & Floating Studios**: Keep `TutorWorkspace`, `FloatingWindow` (`8` resizers + keyboard arrows + `<640px` fullscreen fallback), `LiveWhiteboardPanel`, `PdfStudyViewer`, `ConcoursStudio`, and `AppearanceStudio` accessible via `Ctrl+K` `CommandPalette`.
3. **Safe Math & Streaming**: Render formulas without `innerHTML`/`dangerouslySetInnerHTML`, keep streaming containers in `role="log" aria-live="polite" aria-atomic="false"`, and anchor `WiseOwlMascot` calmly alongside tutor/proof panels.
4. **Offline Resilience**: Keep icons/SVG local (no CDN font dependencies) and `devicePixelRatio` capped at `1.5` for PDF canvases.
