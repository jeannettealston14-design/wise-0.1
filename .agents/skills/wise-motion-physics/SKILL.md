---
name: wise-motion-physics
description: P2 GPU-only spring physics and View Transitions motion rules for WISE (Intel UHD 620 60fps target), including Circular Reveal theme switching, 320ms error micro-shake, and reduced-motion compliance.
---

# WISE Motion Physics (P2)

Design motion for responsive clarity on modest hardware (Intel UHD 620 / 2-4 GB Android).

## 90/10 Architecture
1. **90% Lightweight CSS & View Transitions**: Use `document.startViewTransition` (`240ms`, radial `clip-path`) for Light/Dark switching (`toggleThemeCircularReveal`) and GPU-only CSS (`transform`, `opacity`, `clip-path`).
2. **10% Interruptible Springs**: Follow reference constants — Buttons (`500/32/0.8`), Toggles (`450/30/1`), Tabs (`380/34/1`), Drawers (`320/34/1`), Owl Body (`240/26/1.1`), Owl Pupils (`300/28/0.6`), Celebrating (`340/20/0.9`).
3. **Forbidden**: Never animate `width`, `height`, `top`, `left`, `box-shadow`, or `<feGaussianBlur>`.
4. **Liquid Glass**: Limit `.wise-liquid-glass` to 1 surface per viewport; disable blur when nested or `[data-gpu-tier="low"]`.
5. **Reduced Motion**: Always check `prefers-reduced-motion: reduce` before JS animations and enforce CSS instant fallback.
