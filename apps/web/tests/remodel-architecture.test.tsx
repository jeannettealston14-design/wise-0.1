import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssessmentsWorkspace } from '@/features/assessments/AssessmentsWorkspace';
import { DashboardWorkspace } from '@/features/dashboard/DashboardWorkspace';
import { CasVerifierPanel } from '@/features/study/CasVerifierPanel';
import { FlashcardsFsrsView } from '@/features/study/FlashcardsFsrsView';
import { WeeklyScheduleView } from '@/features/study/WeeklyScheduleView';
import type { UserSession } from '@/lib/api';

const SESSION: UserSession = {
  access_token: 'tok-v23',
  refresh_token: 'ref-v23',
  user: {
    id: 'u-v23',
    email: 'v23@lycee.cm',
    display_name: 'Kamel',
    platform_role: 'learner',
    email_verified: true,
    requires_guardian_consent: false,
    active_org_id: 'org-1',
  },
};

describe('v2.3 Remodel — CAS Verifier, Persisted FSRS/Schedule, Dashboard Brief & APC Workspace', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('CasVerifierPanel posts to /cas/verify and displays equivalence verdict + SI dimension', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          equivalent: true,
          normalized_expected: '10 m/s',
          normalized_actual: '10 m/s',
          mode: 'unit',
          unit_dimension: 'L / T',
          error_detail: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<CasVerifierPanel session={SESSION} />);
    fireEvent.click(screen.getByRole('button', { name: 'Exemple physique SI' }));
    fireEvent.click(screen.getByRole('button', { name: /Vérifier l’équivalence/i }));

    await waitFor(() => {
      expect(screen.getByText('Équivalent')).toBeInTheDocument();
    });
    expect(screen.getByText(/Dimension SI : L \/ T/i)).toBeInTheDocument();
    expect(String(fetchMock.mock.calls[0][0])).toContain('/cas/verify');
  });

  it('WeeklyScheduleView persists slot via POST /schedule/slots and deletes via DELETE when session is provided', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'slot-db-1',
            day_of_week: 0,
            start_time: '18:00',
            end_time: '19:00',
            subject: 'SVT',
            activity: 'Révision ciblée + Quiz',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ deleted: true, id: 'slot-db-1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    render(<WeeklyScheduleView session={SESSION} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter' }));

    await waitFor(() => {
      expect(screen.getByText(/18:00–19:00 · SVT/)).toBeInTheDocument();
    });
    expect(String(fetchMock.mock.calls[0][0])).toContain('/schedule/slots');

    fireEvent.click(screen.getByRole('button', { name: /Supprimer le créneau SVT 18:00/i }));
    await waitFor(() => {
      expect(screen.queryByText(/18:00–19:00 · SVT/)).not.toBeInTheDocument();
    });
    expect(String(fetchMock.mock.calls[1][0])).toContain('/schedule/slots/slot-db-1');
  });

  it('FlashcardsFsrsView creates a persisted card via POST /flashcards', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'fc-created-1',
          course_id: 'c1',
          front_md: 'Quelle unité SI mesure la force ?',
          back_md: 'Le Newton (N)',
          stability: 1.0,
          difficulty: 5.0,
          reps: 0,
          lapses: 0,
          due_at: '2026-12-03T10:00:00Z',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const onCardCreated = vi.fn();
    render(
      <FlashcardsFsrsView
        session={SESSION}
        cards={[]}
        courses={[{ id: 'c1', title: 'Physique Tle' }]}
        onCardCreated={onCardCreated}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Nouvelle carte FSRS/i }));
    fireEvent.change(screen.getByLabelText(/Question \(recto\)/i), {
      target: { value: 'Quelle unité SI mesure la force ?' },
    });
    fireEvent.change(screen.getByLabelText(/Réponse attendue \(verso\)/i), {
      target: { value: 'Le Newton (N)' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer la carte/i }));

    await waitFor(() => {
      expect(onCardCreated).toHaveBeenCalledTimes(1);
    });
    expect(String(fetchMock.mock.calls[0][0])).toContain('/flashcards');
  });

  it('DashboardWorkspace displays live Cognitive Brain Brief metrics', () => {
    render(
      <DashboardWorkspace
        session={SESSION}
        courses={[{ id: 'c1', title: 'Biologie' }]}
        resources={[]}
        mastery={[]}
        brainBrief={{
          active_course: { id: 'c1', title: 'Biologie', subject: 'SVT' },
          weak_objectives: [{ objective_id: 'o1', course_id: 'c1', title: 'Méiose', mastery_score: 0.45, evidence_count: 1 }],
          open_errors: [{ id: 'e1', course_id: 'c1', fingerprint: 'fp1', error_summary: 'Crossing-over' }],
          due_flashcards_count: 3,
          active_exams: [],
          orchestration_prompt: 'Brief actif',
        }}
        loadingData={false}
        loadError={null}
        onSelectTab={vi.fn()}
        onOpenCommandPalette={vi.fn()}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />
    );

    expect(screen.getByText('Brief cognitif du jour')).toBeInTheDocument();
    expect(screen.getByText('SVT · Biologie')).toBeInTheDocument();
    expect(screen.getByText(/3 carte\(s\) FSRS due\(s\)/i)).toBeInTheDocument();
    expect(screen.getByText(/1 erreur\(s\) ouverte\(s\)/i)).toBeInTheDocument();
    expect(screen.getByText('Méiose')).toBeInTheDocument();
  });

  it('AssessmentsWorkspace opens a real APC composition and mounts MultiPagePhotoUpload', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ id: 'comp-apc-1', status: 'in_progress' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AssessmentsWorkspace
        session={SESSION}
        courses={[{ id: 'c1', title: 'SVT' }]}
        resources={[]}
        mastery={[]}
        reviews={[]}
        compositions={[]}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Nouvelle copie APC/i }));

    await waitFor(() => {
      expect(screen.getByText(/Copie manuscrite multi-pages/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Grille officielle APC/i)).toBeInTheDocument();
    expect(String(fetchMock.mock.calls[0][0])).toContain('/compositions');
  });
});
