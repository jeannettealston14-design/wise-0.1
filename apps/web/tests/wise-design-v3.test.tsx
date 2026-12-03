import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OWL_STATE_LABELS, WiseOwlMascot, type OwlState } from '@/components/wise/WiseOwlMascot';
import { AppearanceStudio } from '@/features/profile/AppearanceStudio';
import type { UserSession } from '@/lib/api';
import { DEFAULT_APPEARANCE, saveAppearance, toggleThemeCircularReveal } from '@/lib/wiseAppearance';

const TEST_SESSION: UserSession = {
  access_token: 'tok-v3',
  refresh_token: 'ref-v3',
  user: {
    id: 'u-v3',
    email: 'amina@lycee.cm',
    display_name: 'Amina N.',
    platform_role: 'learner',
    email_verified: true,
    requires_guardian_consent: false,
  },
};

describe('WISE Design Engineering v3 — Mascot, Tokens & Live Appearance Studio', () => {
  beforeEach(() => {
    window.localStorage.clear();
    const root = document.documentElement;
    root.classList.remove('dark');
    delete root.dataset.theme;
    delete root.dataset.accent;
    delete root.dataset.textScale;
    delete root.dataset.uiStyle;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders all 8 Hibou WISE states cleanly with zero <feGaussianBlur>', () => {
    const states = Object.keys(OWL_STATE_LABELS) as OwlState[];
    expect(states).toHaveLength(8);
    for (const st of states) {
      const { container, unmount } = render(<WiseOwlMascot state={st} decorative={false} />);
      const wrapper = container.querySelector('[data-owl-state]');
      expect(wrapper).toHaveAttribute('data-owl-state', st);
      expect(container.querySelector('feGaussianBlur')).toBeNull();
      expect(container.querySelector('#layer-body')).not.toBeNull();
      unmount();
    }
  });

  it('AppearanceStudio previews live changes on <html>, rolls back on Annuler, and persists on Appliquer', () => {
    saveAppearance(DEFAULT_APPEARANCE);

    render(
      <AppearanceStudio
        session={TEST_SESSION}
        courseCount={3}
        resourceCount={5}
        masteredCount={2}
        objectiveCount={4}
      />
    );

    expect(screen.getByText(/Ce que WISE sait de toi/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Menthe' }));
    fireEvent.click(screen.getByRole('button', { name: /Crisp \(8px\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Aa Confort/i }));

    expect(document.documentElement.dataset.accent).toBe('mint');
    expect(document.documentElement.dataset.uiStyle).toBe('crisp');
    expect(document.documentElement.dataset.textScale).toBe('lg');
    expect(screen.getByRole('status')).toHaveTextContent(/3 changements/i);

    fireEvent.click(screen.getByRole('button', { name: /Annuler/i }));
    expect(document.documentElement.dataset.accent).toBe('ocean');
    expect(document.documentElement.dataset.uiStyle).toBe('rounded');
    expect(document.documentElement.dataset.textScale).toBe('md');

    fireEvent.click(screen.getByRole('button', { name: 'Ambre' }));
    fireEvent.click(screen.getByRole('button', { name: /Soft \(16px\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Appliquer/i }));

    expect(window.localStorage.getItem('wise_accent')).toBe('amber');
    expect(window.localStorage.getItem('wise_ui_style')).toBe('soft');
    expect(screen.getByRole('status')).toHaveTextContent(/synchronisée/i);
  });

  it('toggleThemeCircularReveal respects prefers-reduced-motion and invokes apply callback cleanly', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('reduced-motion'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );

    const applied: string[] = [];
    await toggleThemeCircularReveal('dark', (theme) => applied.push(theme), { x: 100, y: 40 });
    expect(applied).toEqual(['dark']);
  });
});
