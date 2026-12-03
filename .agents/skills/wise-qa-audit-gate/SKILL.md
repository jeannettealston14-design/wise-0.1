---
name: wise-qa-audit-gate
description: P0 blocking QA gate (score >= 90/100 and 0 [P0] failures) for WISE UI changes. Verifies OKLCH token usage, zero horizontal overflow at 375x812 and 1366x768, axe-core WCAG compliance, prefers-reduced-motion, and R-025 lockfile integrity.
---

# WISE QA Audit Gate (P0)

Run this gate after every UI change in WISE before marking work complete.

## Blocking Checks
1. **Score >= 90/100** across: Anti-Slop (20), Tokens/Geometry (20), Motion/Owl (15), Responsive (20), iGPU Perf (15), A11y & R-025 Security (10).
2. **Zero `[P0]` failures**:
   - No raw hardcoded UI colors outside `--wise-*` CSS variables.
   - Zero horizontal overflow at `375x812` (mobile) and `1366x768` (Dell iGPU desktop).
   - Zero `@axe-core/playwright` WCAG 2.1 AA/AAA contrast or focus violations.
   - `prefers-reduced-motion: reduce` collapses animations without stealing input focus.
   - Streaming answers use `role="log" aria-live="polite" aria-atomic="false"`.
   - `.agents/skills-lock.json` SHA-256 digests match current `SKILL.md` files.

## Commands
- `npx.cmd tsc --noEmit && npx.cmd eslint . --max-warnings=0 && npx.cmd vitest run && npm.cmd run build`
- `npx.cmd playwright test` (including `e2e/qa-audit-gate.spec.ts`).
