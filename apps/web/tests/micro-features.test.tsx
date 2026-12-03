import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthView } from '@/components/AuthView';
import { StudyTimerChip } from '@/components/wise/StudyTimerChip';
import { FlashcardsFsrsView } from '@/features/study/FlashcardsFsrsView';
import { TutorWorkspace } from '@/features/TutorWorkspace';
import type { UserSession } from '@/lib/api';

const SESSION: UserSession = {
  access_token: 'tok-micro',
  refresh_token: 'ref-micro',
  user: {
    id: 'u-micro',
    email: 'micro@lycee.cm',
    display_name: 'Clara M.',
    platform_role: 'learner',
    email_verified: true,
    requires_guardian_consent: false,
    active_org_id: 'org-1',
  },
};

describe('WISE Micro-Functionalities — Auth UX, StudyTimer, Live Log, FSRS Shortcuts', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('AuthView toggles password visibility and shows live registration strength meter', () => {
    render(<AuthView onAuthenticated={vi.fn()} />);

    const loginPass = screen.getByLabelText('Mot de passe') as HTMLInputElement;
    expect(loginPass.type).toBe('password');

    const toggleBtn = screen.getByRole('button', { name: 'Afficher la saisie secrète' });
    fireEvent.click(toggleBtn);
    expect(loginPass.type).toBe('text');

    fireEvent.click(screen.getByRole('button', { name: 'Créer un compte' }));
    const regPass = screen.getByLabelText(/Mot de passe \(8 caractères min\.\)/i);
    fireEvent.change(regPass, { target: { value: 'abc' } });
    expect(screen.getByText('Faible')).toBeInTheDocument();

    fireEvent.change(regPass, { target: { value: 'Wise2026!' } });
    expect(screen.getByText('Robuste')).toBeInTheDocument();
  });

  it('StudyTimerChip switches 25m/5m modes, counts down when started, and resets cleanly', () => {
    vi.useFakeTimers();
    render(<StudyTimerChip />);

    expect(screen.getByTestId('study-timer-display')).toHaveTextContent('25:00');
    fireEvent.click(screen.getByRole('button', { name: "Démarrer le minuteur d'étude" }));

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByTestId('study-timer-display')).toHaveTextContent('24:57');

    fireEvent.click(screen.getByRole('button', { name: "Réinitialiser le minuteur d'étude" }));
    expect(screen.getByTestId('study-timer-display')).toHaveTextContent('25:00');

    fireEvent.click(screen.getByRole('button', { name: '5m' }));
    expect(screen.getByTestId('study-timer-display')).toHaveTextContent('05:00');
  });

  it('TutorWorkspace exposes accessible role="log" aria-live="polite" and quick prompt chips', () => {
    render(
      <TutorWorkspace
        session={SESSION}
        courses={[{ id: 'c1', title: 'Physique-Chimie Terminale' }]}
        resources={[]}
      />
    );

    const logEl = screen.getByRole('log', { name: /Fil de conversation du tuteur/i });
    expect(logEl).toHaveAttribute('aria-live', 'polite');
    expect(logEl).toHaveAttribute('aria-atomic', 'false');

    expect(screen.getByRole('button', { name: 'Résumer les points clés' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expliquer la formule étape par étape' })).toBeInTheDocument();
  });

  it('FlashcardsFsrsView supports Space flip, keyboard 1-4 rating, and celebrating completion + restart', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ reps: 2 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const onReviewed = vi.fn();
    render(
      <FlashcardsFsrsView
        session={SESSION}
        onReviewed={onReviewed}
        cards={[
          {
            id: 'fc-real-1',
            front_md: 'Question réelle',
            back_md: 'Réponse réelle',
            stability: 1,
            difficulty: 5,
            reps: 0,
            lapses: 0,
            due_at: '2026-12-03T00:00:00Z',
          },
          {
            id: 'demo-fc-2',
            front_md: 'Question démo',
            back_md: 'Réponse démo',
            stability: 1,
            difficulty: 5,
            reps: 1,
            lapses: 0,
            due_at: '2026-12-03T00:00:00Z',
          },
        ]}
      />
    );

    expect(screen.getByText('Question réelle')).toBeInTheDocument();
    const cardRegion = screen.getByRole('region', { name: /Carte FSRS-6 active/i });
    cardRegion.focus();
    fireEvent.keyDown(cardRegion, { code: 'Space' });
    expect(screen.getByText('Réponse réelle')).toBeInTheDocument();

    fireEvent.keyDown(cardRegion, { key: '3' });
    await waitFor(() => {
      expect(onReviewed).toHaveBeenCalledWith('fc-real-1', { reps: 2 });
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Second card is a demo card: advances locally without hitting API
    await waitFor(() => {
      expect(screen.getByText('Question démo')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /4\. Facile/i })).toBeEnabled();
    });
    fireEvent.keyDown(cardRegion, { key: '4' });
    await waitFor(() => {
      expect(screen.getByText('Toutes les cartes FSRS-6 dues sont révisées.')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Recommencer la série/i }));
    expect(screen.getByText('Question réelle')).toBeInTheDocument();
  });
});
