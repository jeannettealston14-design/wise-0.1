---
name: wise-tokens-geometry
description: P1 foundation for WISE OKLCH AAA color tokens, dark-first #081028/#0F1A38 surfaces, 5 live accents, concentric 3-level radius geometry, squircles, tabular numerals, and optical UI rules.
---

# WISE Tokens & Optical Geometry (P1)

All WISE UI primitives must read from `--wise-*` CSS variables synced with `DESIGN.md`.

## Mandatory Rules
1. **Dark-First & Light Support**: Use `--wise-s0..s4`, `--wise-b1..b3`, `--wise-t1..t4`, `--wise-accent`, ensuring `t1/t2/t3` contrast stays >= 7:1 (AAA).
2. **Live Appearance Attributes**: Support `data-theme="dark|light"`, `data-accent="ocean|violet|mint|coral|amber"`, `data-text-scale="sm|md|lg|xl"`, and `data-ui-style="crisp|soft|rounded"` on `<html>`.
3. **Concentric Radii**: Nested containers obey `R_inner = max(4px, R_outer - padding - border)`. Apply `.wise-squircle` (`corner-shape: squircle` fallback-safe).
4. **Anti-Slop**: Never emit purple-magenta gradients, raw hex colors in JSX/TSX, nested `backdrop-filter`, or heavy drop shadows.
5. **Typography**: Use `tabular-nums` on timers, scores, and counts; keep line measure <= 65ch for explanations.
