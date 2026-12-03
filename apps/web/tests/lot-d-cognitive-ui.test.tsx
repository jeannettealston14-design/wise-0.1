import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudyTimerChip } from '@/components/wise/StudyTimerChip';
import { ActiveRecallStudio } from '@/features/study/ActiveRecallStudio';
import { ErrorNotebookView } from '@/features/study/ErrorNotebookView';
import { FlashcardsFsrsView, type FlashcardItem } from '@/features/study/FlashcardsFsrsView';
import { StudySheetsView } from '@/features/study/StudySheetsView';
import { WeeklyScheduleView } from '@/features/study/WeeklyScheduleView';
import type { StudySheetItem } from '@/hooks/useWorkspaceData';
import type { UserSession } from '@/lib/api';

const SESSION: UserSession = {
  access_token: 'tok-lot-d',
  refresh_token: 'ref-lot-d',
  user: {
    id: 'u-lot-d',
    email: 'lotd@lycee.cm',
    display_name: 'Samuel E.',
    platform_role: 'learner',
    email_verified: true,
    requires_guardian_consent: false,
    active_org_id: 'org-cm-1',
  },
};

describe('Lot D — Cœur cognitif Frontend (Chantier 3)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('ActiveRecallStudio evaluates Blurting & Feynman modes, shows jargon alerts, auto FSRS count, and history', async () => {
    const generatedCard: FlashcardItem = {
      id: 'fc-auto-1',
      course_id: 'c1',
      front_md: 'Quel événement se produit en prophase I ?',
      back_md: 'Le crossing-over entre chromosomes homologues (p. 14).',
      stability: 1.0,
      difficulty: 5.0,
      reps: 0,
      lapses: 0,
      due_at: '2026-12-03T10:00:00Z',
    };

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const target = String(url);
      if (target.endsWith('/active-recall/evaluate')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 'ar-1',
              mode: 'feynman',
              topic: 'Méiose cellulaire',
              score_pct: 72,
              clarity_score: 64,
              retained_points: ['Réduction de 2n à n chromosomes'],
              missed_points: [
                {
                  concept: 'Crossing-over en prophase I',
                  resource_title: 'SVT Terminale D — Chapitre 2',
                  page_number: 14,
                  source_excerpt: 'Les chiasmas assurent le brassage intrachromosomique.',
                },
              ],
              jargon_alerts: [
                {
                  term: 'Anaphase méiotique',
                  suggestion: 'Explique plutôt : séparation des chromosomes vers les pôles.',
                },
              ],
              feedback_md: '**Bon départ** : simplifie encore les termes techniques.',
              created_flashcards: [generatedCard],
              created_flashcards_count: 1,
              errors_logged_count: 1,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (target.endsWith('/active-recall/sessions')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              items: [
                {
                  id: 'ar-prev-1',
                  mode: 'blurting',
                  topic: 'Loi d’Ohm',
                  score_pct: 85,
                  created_at: '2026-12-02T14:00:00Z',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const onFlashcardsGenerated = vi.fn();
    const onErrorsLogged = vi.fn();
    const onRefresh = vi.fn().mockResolvedValue(undefined);

    render(
      <ActiveRecallStudio
        session={SESSION}
        courses={[{ id: 'c1', title: 'SVT Terminale D' }]}
        resources={[
          {
            id: 'r1',
            title: 'SVT Terminale D — Chapitre 2',
            resource_type: 'pdf',
            processing_status: 'ready',
          },
        ]}
        onFlashcardsGenerated={onFlashcardsGenerated}
        onErrorsLogged={onErrorsLogged}
        onRefresh={onRefresh}
      />
    );

    expect(
      screen.getByText(/Support masqué pendant l'effort de restitution pour activer le Testing Effect/i)
    ).toBeInTheDocument();

    const blurtingTab = screen.getByRole('tab', { name: /Blurting \(Feuille blanche\)/i });
    const feynmanTab = screen.getByRole('tab', { name: /Technique Feynman \(Expliquer simple\)/i });
    expect(blurtingTab).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(feynmanTab);
    expect(feynmanTab).toHaveAttribute('aria-selected', 'true');

    fireEvent.change(screen.getByLabelText('Thème'), {
      target: { value: 'Méiose cellulaire' },
    });
    fireEvent.change(screen.getByLabelText(/Support \(optionnel\)/i), {
      target: { value: 'r1' },
    });
    fireEvent.change(
      screen.getByLabelText(/Explication Feynman — Explique le concept avec des mots simples/i),
      { target: { value: 'La cellule passe de 2n à n chromosomes via l’anaphase méiotique.' } }
    );

    fireEvent.click(screen.getByRole('button', { name: /Évaluer mon explication Feynman/i }));

    await waitFor(() => {
      expect(screen.getByText(/Couverture : 72 %/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Clarté Feynman : 64 %/i)).toBeInTheDocument();
    expect(screen.getByText('Réduction de 2n à n chromosomes')).toBeInTheDocument();
    expect(screen.getByText('Crossing-over en prophase I')).toBeInTheDocument();
    expect(screen.getByText(/SVT Terminale D — Chapitre 2 · p\. 14/i)).toBeInTheDocument();
    expect(screen.getByText('Anaphase méiotique')).toBeInTheDocument();
    expect(screen.getByText(/1 carte FSRS-6 créée/i)).toBeInTheDocument();

    const evalCall = fetchMock.mock.calls.find((c) =>
      String(c[0]).endsWith('/active-recall/evaluate')
    );
    expect(JSON.parse(String(evalCall?.[1]?.body))).toEqual({
      mode: 'feynman',
      topic: 'Méiose cellulaire',
      learner_response: 'La cellule passe de 2n à n chromosomes via l’anaphase méiotique.',
      course_id: 'c1',
      resource_id: 'r1',
      auto_create_flashcards: true,
      auto_log_errors: true,
    });

    expect(onFlashcardsGenerated).toHaveBeenCalledWith([generatedCard]);
    expect(onErrorsLogged).toHaveBeenCalledTimes(1);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Historique des rappels/i }));
    await waitFor(() => {
      expect(screen.getByText('Loi d’Ohm')).toBeInTheDocument();
    });
    expect(screen.getByText('85 %')).toBeInTheDocument();
  });

  it('StudyTimerChip supports 15m longBreak, Cycle 1/4 increment, interleaving selector, and focus-end Testing Effect alert', () => {
    vi.useFakeTimers();
    render(<StudyTimerChip />);

    expect(screen.getByText('Cycle 1/4')).toBeInTheDocument();

    const activitySelect = screen.getByLabelText(/Activité d'étude entrelacée/i) as HTMLSelectElement;
    fireEvent.change(activitySelect, { target: { value: 'Feynman' } });
    expect(activitySelect.value).toBe('Feynman');

    fireEvent.click(screen.getByRole('button', { name: '15m' }));
    expect(screen.getByText('Pause longue')).toBeInTheDocument();
    expect(screen.getByTestId('study-timer-display')).toHaveTextContent('15:00');

    fireEvent.click(screen.getByRole('button', { name: '25m' }));
    expect(screen.getByText('Concentration')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Démarrer le minuteur d'étude" }));

    act(() => {
      vi.advanceTimersByTime(25 * 60 * 1000);
    });

    expect(screen.getByTestId('study-timer-display')).toHaveTextContent('00:00');
    expect(screen.getByText('Cycle 2/4')).toBeInTheDocument();
    expect(
      screen.getByText('Bilan actif : note 3 idées clés de mémoire avant la pause !')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Passer en pause/i }));
    expect(screen.getByText('Pause courte')).toBeInTheDocument();
    expect(screen.getByTestId('study-timer-display')).toHaveTextContent('05:00');
  });

  it('ErrorNotebookView renders Error-Linking source excerpt & page number and creates an FSRS flashcard', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'fc-err-1',
          course_id: 'c1',
          front_md: 'Corriger cette erreur : Confusion entre mitose et méiose',
          back_md: 'La méiose produit 4 cellules haploïdes.',
          stability: 1.0,
          difficulty: 5.0,
          reps: 0,
          lapses: 0,
          due_at: '2026-12-03T12:00:00Z',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ErrorNotebookView
        session={SESSION}
        courseId="c1"
        initialItems={[
          {
            id: 'err-link-1',
            course_id: 'c1',
            fingerprint: 'fp-meiose',
            status: 'open',
            error_summary: 'Confusion entre mitose et méiose',
            source_block_id: 'sb-19',
            resource_id: 'res-svt',
            resource_title: 'SVT Terminale D',
            page_number: 22,
            source_excerpt: 'La méiose produit 4 cellules haploïdes.',
          },
        ]}
      />
    );

    expect(screen.getByText(/Source liée \(Error-Linking\)/i)).toBeInTheDocument();
    expect(screen.getByText(/SVT Terminale D/i)).toBeInTheDocument();
    expect(screen.getByText(/p\. 22/i)).toBeInTheDocument();
    expect(screen.getByText('La méiose produit 4 cellules haploïdes.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Créer carte FSRS/i }));

    await waitFor(() => {
      expect(screen.getByText('Carte FSRS ajoutée')).toBeInTheDocument();
    });

    const postCall = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/flashcards'));
    expect(postCall).toBeTruthy();
    expect(JSON.parse(String(postCall?.[1]?.body))).toEqual({
      course_id: 'c1',
      source_block_id: 'sb-19',
      front_md: 'Corriger cette erreur : Confusion entre mitose et méiose',
      back_md: 'La méiose produit 4 cellules haploïdes.',
    });
  });

  it('FlashcardsFsrsView filters difficult cards in Distillation Goldlist J+14 mode', () => {
    const cards: FlashcardItem[] = [
      {
        id: 'fc-easy',
        course_id: 'c1',
        front_md: 'Question facile',
        back_md: 'Réponse facile',
        stability: 12,
        difficulty: 3,
        reps: 4,
        lapses: 0,
        due_at: '2026-12-03T10:00:00Z',
      },
      {
        id: 'fc-hard-lapses',
        course_id: 'c1',
        front_md: 'Question difficile (oubliée)',
        back_md: 'Réponse difficile',
        stability: 1,
        difficulty: 5,
        reps: 3,
        lapses: 2,
        due_at: '2026-12-03T10:00:00Z',
      },
      {
        id: 'fc-hard-diff',
        course_id: 'c1',
        front_md: 'Question complexité élevée',
        back_md: 'Réponse complexe',
        stability: 2,
        difficulty: 8,
        reps: 2,
        lapses: 1,
        due_at: '2026-12-03T10:00:00Z',
      },
    ];

    render(<FlashcardsFsrsView session={SESSION} cards={cards} />);

    expect(screen.getByText(/Distillation Goldlist \(J\+14\)/i)).toBeInTheDocument();
    expect(screen.getByText('Cartes FSRS-6 (1 / 3)')).toBeInTheDocument();
    expect(screen.getByText('Question facile')).toBeInTheDocument();

    const goldlistBtn = screen.getByRole('button', {
      name: /Distillation Goldlist \(difficiles\)/i,
    });
    expect(goldlistBtn).toHaveTextContent('2');
    fireEvent.click(goldlistBtn);

    expect(screen.getByText('Cartes FSRS-6 (1 / 2)')).toBeInTheDocument();
    expect(screen.getByText('Question difficile (oubliée)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Toutes/i }));
    expect(screen.getByText('Cartes FSRS-6 (1 / 3)')).toBeInTheDocument();
    expect(screen.getByText('Question facile')).toBeInTheDocument();
  });

  it('WeeklyScheduleView opens Rétro-planning Date d’Examen, calls POST /schedule/exam-plan, and merges slots', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [
            {
              id: 'slot-exam-1',
              day_of_week: 2,
              start_time: '18:00',
              end_time: '19:30',
              subject: 'Maths',
              activity: 'Rétro-planning — Intégrales',
            },
          ],
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const onAddSlot = vi.fn();
    render(<WeeklyScheduleView session={SESSION} onAddSlot={onAddSlot} />);

    fireEvent.click(screen.getByRole('button', { name: /Rétro-planning Date d'Examen/i }));

    fireEvent.change(screen.getByLabelText("Date d'examen"), {
      target: { value: '2026-12-20' },
    });
    fireEvent.change(screen.getByLabelText(/Matières du rétro-planning/i), {
      target: { value: 'Maths, Physique' },
    });
    fireEvent.change(screen.getByLabelText(/Minutes par jour/i), {
      target: { value: '90' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Générer le rétro-planning/i }));

    await waitFor(() => {
      expect(screen.getByText(/18:00–19:30 · Maths/)).toBeInTheDocument();
    });

    const planCall = fetchMock.mock.calls.find((c) =>
      String(c[0]).endsWith('/schedule/exam-plan')
    );
    expect(planCall).toBeTruthy();
    expect(JSON.parse(String(planCall?.[1]?.body))).toEqual({
      exam_date: '2026-12-20',
      subjects: ['Maths', 'Physique'],
      daily_minutes: 90,
    });
    expect(onAddSlot).toHaveBeenCalledWith({
      id: 'slot-exam-1',
      dayOfWeek: 2,
      startTime: '18:00',
      endTime: '19:30',
      subject: 'Maths',
      activity: 'Rétro-planning — Intégrales',
    });
  });

  it('StudySheetsView supports Podcast speechSynthesis playback in fr-FR with speed selector and unmount cleanup', () => {
    const speakMock = vi.fn();
    const cancelMock = vi.fn();
    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    vi.stubGlobal('speechSynthesis', { speak: speakMock, cancel: cancelMock });
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);

    const sheet: StudySheetItem = {
      id: 'sheet-pod-1',
      course_id: 'c1',
      resource_id: 'r1',
      sheet_kind: 'revision_sheet',
      title: 'Fiche — Potentiel d’action',
      content_md: 'La dépolarisation ouvre les canaux sodiques.',
      key_points_json: ['Seuil à -55 mV'],
      source_block_ids: ['sb-1'],
      is_simulated: false,
      updated_at: '2026-12-03T08:00:00Z',
    };

    const { unmount } = render(
      <StudySheetsView
        session={SESSION}
        courses={[{ id: 'c1', title: 'SVT' }]}
        resources={[]}
        initialSheets={[sheet]}
      />
    );

    const speedSelect = screen.getByLabelText(/Vitesse de lecture audio/i) as HTMLSelectElement;
    fireEvent.change(speedSelect, { target: { value: '1.25' } });

    fireEvent.click(screen.getByRole('button', { name: /Écouter \(Podcast\)/i }));

    expect(speakMock).toHaveBeenCalledTimes(1);
    const spoken = speakMock.mock.calls[0][0] as MockUtterance;
    expect(spoken.lang).toBe('fr-FR');
    expect(spoken.rate).toBe(1.25);
    expect(spoken.text).toContain('Fiche — Potentiel d’action');

    expect(screen.getByRole('button', { name: /Arrêter l'audio/i })).toBeInTheDocument();

    unmount();
    expect(cancelMock).toHaveBeenCalled();
  });

  it('ActiveRecallStudio supports Blurting mode with local 3m timer and SpeechRecognition dictation', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let triggerResult: ((e: unknown) => void) | null = null;

    class MockSpeechRecognition {
      lang = '';
      continuous = false;
      interimResults = false;
      onresult: ((e: unknown) => void) | null = null;
      onerror: (() => void) | null = null;
      onend: (() => void) | null = null;
      start = vi.fn(() => {
        triggerResult = (e: unknown) => {
          this.onresult?.(e);
        };
      });
      stop = vi.fn();
    }
    vi.stubGlobal('SpeechRecognition', MockSpeechRecognition);

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'ar-blurt-1',
          mode: 'blurting',
          topic: 'Titrage acido-basique',
          score_pct: 88,
          retained_points: ['Équivalence CA·VA = CB·VB'],
          missed_points: [],
          feedback_md: 'Excellente restitution.',
          created_flashcards_count: 0,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ActiveRecallStudio
        session={SESSION}
        courses={[{ id: 'c-chimie', title: 'Chimie Terminale' }]}
        resources={[]}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '3 min' }));
    expect(screen.getByTestId('active-recall-timer-display')).toHaveTextContent('03:00');
    fireEvent.click(screen.getByRole('button', { name: 'Démarrer le chrono' }));
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByTestId('active-recall-timer-display')).toHaveTextContent('02:58');

    fireEvent.click(screen.getByRole('button', { name: /Dictée vocale/i }));
    expect(triggerResult).not.toBeNull();
    act(() => {
      triggerResult?.({
        resultIndex: 0,
        results: [{ isFinal: true, 0: { transcript: 'À l’équivalence les réactifs sont stœchiométriques.' } }],
      });
    });

    fireEvent.change(screen.getByLabelText('Thème'), {
      target: { value: 'Titrage acido-basique' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Évaluer ma feuille blanche/i }));

    await waitFor(() => {
      expect(screen.getByText(/Couverture : 88 %/i)).toBeInTheDocument();
    });
    const evalCall = fetchMock.mock.calls.find((c) =>
      String(c[0]).endsWith('/active-recall/evaluate')
    );
    expect(JSON.parse(String(evalCall?.[1]?.body))).toMatchObject({
      mode: 'blurting',
      topic: 'Titrage acido-basique',
      learner_response: 'À l’équivalence les réactifs sont stœchiométriques.',
      course_id: 'c-chimie',
    });
  });

  it('StudySheetsView shows a clean notice when speechSynthesis is absent and WeeklyScheduleView works locally without session', () => {
    vi.stubGlobal('speechSynthesis', undefined);

    const sheet: StudySheetItem = {
      id: 'sheet-nosynth-1',
      course_id: 'c1',
      resource_id: null,
      sheet_kind: 'summary',
      title: 'Résumé — Cinétique',
      content_md: 'Vitesse de réaction.',
      key_points_json: [],
      source_block_ids: [],
      is_simulated: false,
      updated_at: '2026-12-03T08:00:00Z',
    };

    const onAddSlot = vi.fn();
    render(
      <div>
        <StudySheetsView session={SESSION} initialSheets={[sheet]} />
        <WeeklyScheduleView onAddSlot={onAddSlot} />
      </div>
    );

    fireEvent.click(screen.getByRole('button', { name: /Écouter \(Podcast\)/i }));
    expect(
      screen.getByText(/La synthèse vocale \(SpeechSynthesis\) n'est pas disponible sur ce navigateur\./i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Rétro-planning Date d'Examen/i }));
    fireEvent.change(screen.getByLabelText(/Matières du rétro-planning/i), {
      target: { value: 'Histoire, Philosophie' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Générer le rétro-planning/i }));

    expect(screen.getByText(/18:00–19:00 · Histoire/)).toBeInTheDocument();
    expect(screen.getByText(/18:00–19:00 · Philosophie/)).toBeInTheDocument();
    expect(onAddSlot).toHaveBeenCalledTimes(2);
  });
});
