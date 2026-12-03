import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConcoursStudio, type ConcoursQuestion } from '@/features/concours/ConcoursStudio';
import { ExamBankPanel, type LoadedExamPaper } from '@/features/concours/ExamBankPanel';
import { StudySheetsView } from '@/features/study/StudySheetsView';
import type { FlashcardItem } from '@/features/study/FlashcardsFsrsView';
import { LiveWhiteboardPanel } from '@/features/tutor/LiveWhiteboardPanel';
import { TutorWorkspace } from '@/features/TutorWorkspace';
import type { ExamBankPaperSummary, StudySheetItem } from '@/hooks/useWorkspaceData';
import type { UserSession } from '@/lib/api';

const SESSION: UserSession = {
  access_token: 'tok-lot-c',
  refresh_token: 'ref-lot-c',
  user: {
    id: 'u-lot-c',
    email: 'lotc@lycee.cm',
    display_name: 'Nadia T.',
    platform_role: 'learner',
    email_verified: true,
    requires_guardian_consent: false,
    active_org_id: 'org-cm-1',
  },
};

describe('Lot C — Study Sheets, Exam Bank & Countdown, Dynamic/Online Diagrams, Web Complement', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('StudySheetsView generates a revision sheet, converts it to FSRS flashcards, and deletes it', async () => {
    const generatedSheet: StudySheetItem = {
      id: 'sheet-1',
      course_id: 'c1',
      resource_id: 'r1',
      sheet_kind: 'revision_sheet',
      title: 'Fiche — La Méiose cellulaire',
      content_md: '## Méiose\n\nLa méiose réduit la ploïdie de $2n$ à $n$.',
      key_points_json: ['Prophase I : crossing-over', '4 cellules haploïdes'],
      source_block_ids: ['sb-1', 'sb-2'],
      is_simulated: false,
      updated_at: '2026-12-03T08:00:00Z',
    };

    const generatedCards: FlashcardItem[] = [
      {
        id: 'fc-sheet-1',
        course_id: 'c1',
        front_md: 'Que produit la méiose ?',
        back_md: '4 cellules haploïdes (n)',
        stability: 1.0,
        difficulty: 5.0,
        reps: 0,
        lapses: 0,
        due_at: '2026-12-03T09:00:00Z',
      },
    ];

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/study-sheets/generate')) {
        return Promise.resolve(
          new Response(JSON.stringify(generatedSheet), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      }
      if (target.endsWith('/study-sheets/sheet-1/to-flashcards')) {
        return Promise.resolve(
          new Response(JSON.stringify({ items: generatedCards }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      }
      if (target.endsWith('/study-sheets/sheet-1') && init?.method === 'DELETE') {
        return Promise.resolve(
          new Response(JSON.stringify({ deleted: true, id: 'sheet-1' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const onFlashcardsGenerated = vi.fn();

    render(
      <StudySheetsView
        session={SESSION}
        courses={[{ id: 'c1', title: 'SVT Terminale D' }]}
        resources={[
          {
            id: 'r1',
            title: 'Chapitre 2 — Division cellulaire',
            resource_type: 'pdf',
            processing_status: 'ready',
          },
        ]}
        onFlashcardsGenerated={onFlashcardsGenerated}
      />
    );

    fireEvent.change(screen.getByLabelText('Thème ou chapitre'), {
      target: { value: 'Méiose cellulaire' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Générer la fiche/i }));

    await waitFor(() => {
      expect(screen.getByText('Fiche — La Méiose cellulaire')).toBeInTheDocument();
    });
    expect(screen.getByText('Prophase I : crossing-over')).toBeInTheDocument();
    expect(screen.getByText(/2 SourceBlocks/i)).toBeInTheDocument();

    const genCall = fetchMock.mock.calls.find((c) =>
      String(c[0]).endsWith('/study-sheets/generate')
    );
    expect(genCall).toBeTruthy();
    expect(JSON.parse(String(genCall?.[1]?.body))).toMatchObject({
      course_id: 'c1',
      resource_id: 'r1',
      sheet_kind: 'revision_sheet',
      topic: 'Méiose cellulaire',
    });

    fireEvent.click(screen.getByRole('button', { name: /Créer des flashcards FSRS/i }));
    await waitFor(() => {
      expect(onFlashcardsGenerated).toHaveBeenCalledWith(generatedCards);
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Supprimer la fiche Fiche — La Méiose cellulaire/i })
    );
    await waitFor(() => {
      expect(screen.queryByText('Fiche — La Méiose cellulaire')).not.toBeInTheDocument();
    });
  });

  it('LiveWhiteboardPanel supports dynamic SVG generation and Wikimedia Commons online search', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const target = String(url);
      if (target.includes('/diagrams/generate')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              kind: 'process_flow',
              title: 'Schéma dynamique — Cycle de Krebs',
              caption: 'Chaîne métabolique mitochondriale',
              formula_text: 'Acétyl-CoA + 3 NAD+ → 2 CO2 + 3 NADH',
              nodes: [
                { id: 'n1', label: 'Pyruvate', detail: 'Issu de la glycolyse' },
                { id: 'n2', label: 'Acétyl-CoA', detail: 'Entrée mitochondriale' },
                { id: 'n3', label: 'Citrate', detail: 'Premier intermédiaire' },
              ],
              edges: [
                { from_id: 'n1', to_id: 'n2', label: 'Décarboxylation' },
                { from_id: 'n2', to_id: 'n3', label: 'Synthase' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (target.includes('/diagrams/search-online')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              items: [
                {
                  id: 'wm-1',
                  title: 'Diagramme du Cycle de Krebs (FR)',
                  thumb_url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/krebs.svg/320px.png',
                  image_url: 'https://upload.wikimedia.org/wikipedia/commons/krebs.svg',
                  page_url: 'https://commons.wikimedia.org/wiki/File:Krebs.svg',
                  license: 'CC BY-SA 4.0',
                  author: 'WikimediaBio',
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

    render(
      <LiveWhiteboardPanel
        open={true}
        session={SESSION}
        courseId="c1"
        subject="SVT"
        courseTitle="Biochimie cellulaire"
        onClose={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText('Sujet du schéma dynamique'), {
      target: { value: 'Cycle de Krebs' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Générer un schéma/i }));

    await waitFor(() => {
      expect(screen.getByText('Schéma dynamique — Cycle de Krebs')).toBeInTheDocument();
    });
    expect(screen.getByText('Pyruvate')).toBeInTheDocument();
    expect(screen.getByText('Décarboxylation')).toBeInTheDocument();
    expect(screen.getByText(/Acétyl-CoA \+ 3 NAD\+/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Schémas en ligne' }));
    fireEvent.change(screen.getByLabelText('Rechercher un schéma en ligne'), {
      target: { value: 'Krebs' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Chercher en ligne/i }));

    await waitFor(() => {
      expect(screen.getByText('Diagramme du Cycle de Krebs (FR)')).toBeInTheDocument();
    });
    expect(screen.getByText('CC BY-SA 4.0')).toBeInTheDocument();
    expect(screen.getByText('WikimediaBio')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Source/i })).toHaveAttribute(
      'href',
      'https://commons.wikimedia.org/wiki/File:Krebs.svg'
    );
  });

  it('ExamBankPanel loads a paper into ConcoursStudio with live countdown timer and draft auto-save', async () => {
    const papers: ExamBankPaperSummary[] = [
      {
        id: 'paper-bac-1',
        course_id: 'c-phys',
        title: 'Baccalauréat D — Physique-Chimie 2024',
        exam_type: 'bac',
        series: 'D',
        subject: 'Physique-Chimie',
        education_level: 'Terminale D',
        exam_year: 2024,
        duration_minutes: 4,
        exam_mode: 'concours',
        scoring_policy_json: { correct: 1, wrong: -0.25, blank: 0 },
        question_count: 1,
      },
    ];

    const deadlineIn3Min = new Date(Date.now() + 180 * 1000).toISOString();

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/exam-bank/papers/paper-bac-1')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              paper: papers[0],
              questions: [
                {
                  id: 'uuid-q-1',
                  question_code: 'q1',
                  prompt_md: 'Quelle est l’unité SI de la force ?',
                  question_type: 'single_choice',
                  choices_json: [
                    { key: 'A', label: 'Le Newton (N)' },
                    { key: 'B', label: 'Le Joule (J)' },
                    { key: 'C', label: 'Le Watt (W)' },
                  ],
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (target.endsWith('/assessments/concours')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 'comp-concours-1',
              deadline_at: deadlineIn3Min,
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (target.endsWith('/compositions/comp-concours-1/draft') && init?.method === 'PATCH') {
        return Promise.resolve(
          new Response(JSON.stringify({ saved: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    function ExamBankHarness() {
      const [loaded, setLoaded] = useState<LoadedExamPaper | null>(null);
      const fallbackQuestions: ConcoursQuestion[] = [];
      return (
        <div>
          <ExamBankPanel
            session={SESSION}
            papers={papers}
            activePaperId={loaded?.paperId}
            onSelectPaper={(paper) => setLoaded(paper)}
          />
          {loaded ? (
            <ConcoursStudio
              session={SESSION}
              courseId={loaded.courseId || undefined}
              paperId={loaded.paperId}
              paperTitle={loaded.paperTitle}
              durationMinutes={loaded.durationMinutes}
              scoringPolicy={loaded.scoringPolicy}
              questions={loaded.questions.length > 0 ? loaded.questions : fallbackQuestions}
            />
          ) : null}
        </div>
      );
    }

    render(<ExamBankHarness />);

    fireEvent.click(screen.getByRole('button', { name: 'Bac' }));
    expect(screen.getByText('Baccalauréat D — Physique-Chimie 2024')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Composer cette épreuve/i }));

    await waitFor(() => {
      expect(screen.getByText(/Quelle est l’unité SI de la force \?/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Démarrer le chrono Concours/i }));

    await waitFor(() => {
      expect(screen.getByTestId('concours-countdown-timer')).toBeInTheDocument();
    });
    const timerText = screen.getByTestId('concours-countdown-timer').textContent || '';
    expect(timerText).toMatch(/02:5\d|03:00/);

    const startCall = fetchMock.mock.calls.find((c) =>
      String(c[0]).endsWith('/assessments/concours')
    );
    expect(JSON.parse(String(startCall?.[1]?.body))).toMatchObject({
      paper_id: 'paper-bac-1',
      course_id: 'c-phys',
    });

    fireEvent.click(screen.getByRole('button', { name: 'A. Le Newton (N)' }));

    await waitFor(() => {
      const draftCall = fetchMock.mock.calls.find((c) =>
        String(c[0]).endsWith('/compositions/comp-concours-1/draft')
      );
      expect(draftCall).toBeTruthy();
      expect(draftCall?.[1]?.method).toBe('PATCH');
      expect(JSON.parse(String(draftCall?.[1]?.body))).toEqual({
        draft_answers: { q1: 'A' },
      });
    });
  });

  it('ConcoursStudio auto-submits once when the server countdown reaches zero', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const deadlineIn2Sec = new Date(Date.now() + 2000).toISOString();

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const target = String(url);
      if (target.endsWith('/assessments/concours')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 'comp-auto-1',
              deadline_at: deadlineIn2Sec,
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (target.endsWith('/compositions/comp-auto-1/submit')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              indicative_score: 1,
              details: { correct_count: 1, wrong_count: 0, blank_count: 0 },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ConcoursStudio
        session={SESSION}
        paperId="paper-timer-1"
        durationMinutes={1}
        questions={[{ id: 'q1', prompt: 'Question test ?', choices: ['A', 'B'] }]}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Démarrer le chrono Concours/i }));
    await waitFor(() => {
      expect(screen.getByTestId('concours-countdown-timer')).toBeInTheDocument();
    });

    await act(async () => {
      vi.advanceTimersByTime(3000);
    });

    await waitFor(() => {
      expect(screen.getByText(/Score obtenu : 1 pts/i)).toBeInTheDocument();
    });
    const submitCalls = fetchMock.mock.calls.filter((c) =>
      String(c[0]).endsWith('/compositions/comp-auto-1/submit')
    );
    expect(submitCalls).toHaveLength(1);
  });

  it('TutorWorkspace disables Web Complement when supportOnly=true, enables when unchecked, sends allow_web_search, renders web_sources, and exposes cross-feature buttons', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const target = String(url);
      if (target.endsWith('/conversations')) {
        return Promise.resolve(
          new Response(JSON.stringify({ id: 'conv-web-1' }), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      }
      if (target.endsWith('/conversations/conv-web-1/messages')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              assistant_message_id: 'msg-a-1',
              answer: 'La loi d’Ohm relie tension, résistance et intensité ($U = R \\cdot I$).',
              mode_used: 'explain',
              decision: 'direct',
              evidence_score: 0.91,
              citations: [
                {
                  source_block_id: 'sb-ohm-1',
                  resource_id: 'r1',
                  resource_version_id: 'rv-1',
                  resource_title: 'Électricité Terminale',
                  version_no: 1,
                  page_number: 4,
                  quote_text: 'U = R · I aux bornes d’un conducteur ohmique.',
                },
              ],
              web_sources: [
                {
                  title: 'Loi d’Ohm — Encyclopédie physique',
                  url: 'https://fr.wikipedia.org/wiki/Loi_d%27Ohm',
                  snippet: 'Relation linéaire U = R·I découverte par Georg Ohm en 1827.',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (target.endsWith('/study-sheets/generate')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 'sheet-from-tutor-1',
              sheet_kind: 'revision_sheet',
              title: 'Fiche — Loi d’Ohm',
              content_md: 'U = R·I',
              key_points_json: ['U = R·I'],
              source_block_ids: ['sb-ohm-1'],
              is_simulated: false,
              updated_at: '2026-12-03T08:10:00Z',
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <TutorWorkspace
        session={SESSION}
        courses={[{ id: 'c1', title: 'Physique Terminale' }]}
        resources={[
          {
            id: 'r1',
            title: 'Électricité Terminale',
            resource_type: 'pdf',
            processing_status: 'ready',
          },
        ]}
      />
    );

    const supportCheckbox = screen.getByLabelText('Mode support uniquement') as HTMLInputElement;
    const webCheckbox = screen.getByLabelText('Complément Web sourcé') as HTMLInputElement;

    expect(supportCheckbox.checked).toBe(true);
    expect(webCheckbox.disabled).toBe(true);
    expect(webCheckbox.checked).toBe(false);

    // Uncheck supportOnly -> enables Complément Web sourcé
    fireEvent.click(supportCheckbox);
    expect(supportCheckbox.checked).toBe(false);
    expect(webCheckbox.disabled).toBe(false);

    fireEvent.click(webCheckbox);
    expect(webCheckbox.checked).toBe(true);

    fireEvent.change(screen.getByLabelText('Votre question sur le cours'), {
      target: { value: 'Explique la loi d’Ohm' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer la question' }));

    await waitFor(() => {
      expect(screen.getByText('Compléments Web (distincts du support)')).toBeInTheDocument();
    });

    expect(screen.getByText('D\'après ton support (1 preuve)')).toBeInTheDocument();
    const webLink = screen.getByRole('link', { name: /Loi d’Ohm — Encyclopédie physique/i });
    expect(webLink).toHaveAttribute('target', '_blank');
    expect(webLink).toHaveAttribute('rel', 'noopener noreferrer');

    const msgCall = fetchMock.mock.calls.find((c) =>
      String(c[0]).endsWith('/conversations/conv-web-1/messages')
    );
    expect(JSON.parse(String(msgCall?.[1]?.body))).toMatchObject({
      support_only: false,
      allow_web_search: true,
    });

    // Cross-feature action 1: Générer une fiche
    fireEvent.click(screen.getByRole('button', { name: /Générer une fiche/i }));
    await waitFor(() => {
      expect(screen.getByText(/Fiche de révision générée : « Fiche — Loi d’Ohm »/i)).toBeInTheDocument();
    });

    // Cross-feature action 2: Ouvrir en Schéma Live
    fireEvent.click(screen.getByRole('button', { name: /Ouvrir en Schéma Live/i }));
    expect(screen.getByRole('dialog', { name: /Tableau & Schémas Live/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Sujet du schéma dynamique')).toHaveValue('Explique la loi d’Ohm');
  });
});
