'use client';

export type WiseTheme = 'dark' | 'light';
export type WiseAccent = 'ocean' | 'violet' | 'mint' | 'coral' | 'amber';
export type WiseTextScale = 'sm' | 'md' | 'lg' | 'xl';
export type WiseUiStyle = 'crisp' | 'soft' | 'rounded';

export interface WiseAppearanceState {
  theme: WiseTheme;
  accent: WiseAccent;
  textScale: WiseTextScale;
  uiStyle: WiseUiStyle;
}

export const DEFAULT_APPEARANCE: WiseAppearanceState = {
  theme: 'dark',
  accent: 'ocean',
  textScale: 'md',
  uiStyle: 'rounded',
};

const THEME_STORAGE_KEY = 'apm_theme';
const ACCENT_STORAGE_KEY = 'wise_accent';
const TEXT_SCALE_STORAGE_KEY = 'wise_text_scale';
const UI_STYLE_STORAGE_KEY = 'wise_ui_style';

const VALID_ACCENTS: ReadonlySet<string> = new Set(['ocean', 'violet', 'mint', 'coral', 'amber']);
const VALID_SCALES: ReadonlySet<string> = new Set(['sm', 'md', 'lg', 'xl']);
const VALID_STYLES: ReadonlySet<string> = new Set(['crisp', 'soft', 'rounded']);

export function loadAppearance(): WiseAppearanceState {
  if (typeof window === 'undefined') return { ...DEFAULT_APPEARANCE };

  const domDark =
    typeof document !== 'undefined' &&
    (document.documentElement.classList.contains('dark') ||
      document.documentElement.dataset.theme === 'dark');

  let theme: WiseTheme = domDark ? 'dark' : 'light';
  let accent: WiseAccent = DEFAULT_APPEARANCE.accent;
  let textScale: WiseTextScale = DEFAULT_APPEARANCE.textScale;
  let uiStyle: WiseUiStyle = DEFAULT_APPEARANCE.uiStyle;

  try {
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === 'dark' || savedTheme === 'light') {
      theme = savedTheme;
    } else if (
      !domDark &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
      theme = 'dark';
    }

    const savedAccent = window.localStorage.getItem(ACCENT_STORAGE_KEY);
    if (savedAccent && VALID_ACCENTS.has(savedAccent)) {
      accent = savedAccent as WiseAccent;
    }

    const savedScale = window.localStorage.getItem(TEXT_SCALE_STORAGE_KEY);
    if (savedScale && VALID_SCALES.has(savedScale)) {
      textScale = savedScale as WiseTextScale;
    }

    const savedStyle = window.localStorage.getItem(UI_STYLE_STORAGE_KEY);
    if (savedStyle && VALID_STYLES.has(savedStyle)) {
      uiStyle = savedStyle as WiseUiStyle;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }

  return { theme, accent, textScale, uiStyle };
}

export function applyAppearanceDom(state: WiseAppearanceState): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', state.theme === 'dark');
  root.dataset.theme = state.theme;
  root.dataset.accent = state.accent;
  root.dataset.textScale = state.textScale;
  root.dataset.uiStyle = state.uiStyle;
}

export function saveAppearance(state: WiseAppearanceState): void {
  applyAppearanceDom(state);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, state.theme);
    window.localStorage.setItem(ACCENT_STORAGE_KEY, state.accent);
    window.localStorage.setItem(TEXT_SCALE_STORAGE_KEY, state.textScale);
    window.localStorage.setItem(UI_STYLE_STORAGE_KEY, state.uiStyle);
    window.dispatchEvent(new CustomEvent('wise-appearance-change', { detail: state }));
  } catch {
    // Ignore storage access errors
  }
}

export async function toggleThemeCircularReveal(
  nextTheme: WiseTheme,
  applyThemeDom: (theme: WiseTheme) => void,
  origin?: { x?: number; y?: number }
): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    applyThemeDom(nextTheme);
    return;
  }

  const reduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => { ready: Promise<void> };
  };

  if (!doc.startViewTransition || reduced) {
    applyThemeDom(nextTheme);
    return;
  }

  const x = origin?.x ?? window.innerWidth / 2;
  const y = origin?.y ?? window.innerHeight / 2;
  const radius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );

  try {
    const transition = doc.startViewTransition(() => applyThemeDom(nextTheme));
    await transition.ready;
    if (typeof document.documentElement.animate === 'function') {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${radius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 240,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          pseudoElement: '::view-transition-new(root)',
        }
      );
    }
  } catch {
    applyThemeDom(nextTheme);
  }
}
