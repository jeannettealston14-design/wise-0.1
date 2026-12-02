import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/components/AppShell';
import { AuthView } from '@/components/AuthView';
import { Input, Modal } from '@/components/ui';
import { AssessmentsAndMastery } from '@/features/AssessmentsAndMastery';
import { LiveVoiceCallModal } from '@/features/LiveVoiceCallModal';
import { TutorWorkspace } from '@/features/TutorWorkspace';
import { apiFetch, getStoredSession, saveSession, type UserSession } from '@/lib/api';

const BASE_LEARNER_SESSION: UserSession = {
  access_token: 'jwt-access-123',
  refresh_token: 'ref-tok-456',
  user: {
    id: 'u-learner',
    email: 'eleve@ecole.cm',
    display_name: 'Amina N.',
    platform_role: 'learner',
    email_verified: true,
    requires_guardian_consent: false,
    active_org_id: 'org-1',
  },
};

describe('Design System, Accessibility (WCAG 2.1 AA) & Security Flows', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    saveSession(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('Modal exposes role="dialog", aria-modal="true", aria-labelledby, closes on Escape and restores focus', () => {
    function ModalHarness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Ouvrir la modale
          </button>
          <Modal open={open} onClose={() => setOpen(false)} title="Titre accessible">
            <div className="p-4">
              <button type="button" onClick={() => setOpen(false)}>
                Action interne
              </button>
            </div>
          </Modal>
        </div>
      );
    }

    render(<ModalHarness />);
    const trigger = screen.getByRole('button', { name: 'Ouvrir la modale' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy as string)).toHaveTextContent('Titre accessible');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('Modal does not steal focus back when parent re-renders with a new inline onClose callback', () => {
    function FocusStabilityHarness() {
      const [open, setOpen] = useState(true);
      const [text, setText] = useState('');
      return (
        <Modal open={open} onClose={() => setOpen(false)} title="Focus stable">
          <div className="p-4 space-y-2">
            <button type="button">Premier bouton</button>
            <input
              aria-label="Champ texte"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
        </Modal>
      );
    }

    render(<FocusStabilityHarness />);
    const input = screen.getByLabelText('Champ texte');
    input.focus();
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'abc' } });
    expect(document.activeElement).toBe(input);
  });

  it('Input links label htmlFor to input id and sets aria-invalid + aria-describedby on error', () => {
    render(
      <Input
        label="Adresse e-mail"
        type="email"
        error="Adresse invalide"
        defaultValue="bad"
      />
    );
    const input = screen.getByLabelText('Adresse e-mail');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const describedBy = input.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    const errorEl = document.getElementById(describedBy as string);
    expect(errorEl).toHaveAttribute('role', 'alert');
    expect(errorEl).toHaveTextContent('Adresse invalide');
  });

  it('AppShell renders #main-content, toggles dark mode cleanly, and isolates role navigation', () => {
    const { rerender } = render(
      <AppShell
        session={BASE_LEARNER_SESSION}
        activeTab="dashboard"
        onSelectTab={vi.fn()}
        onLogout={vi.fn()}
      >
        <p>Tableau</p>
      </AppShell>
    );

    const main = document.getElementById('main-content');
    expect(main).toBeInTheDocument();
    expect(main?.tagName).toBe('MAIN');

    // Learner should not see teacher or admin tabs
    expect(screen.queryByRole('button', { name: 'Espace Enseignant' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Administration' })).not.toBeInTheDocument();

    // Dark mode toggle persists to localStorage and toggles html.dark
    const toggleButtons = screen.getAllByRole('button', { name: 'Activer le thème sombre' });
    fireEvent.click(toggleButtons[0]);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem('apm_theme')).toBe('dark');

    // Teacher sees teacher tab but still not admin tab
    const teacherSession: UserSession = {
      ...BASE_LEARNER_SESSION,
      user: { ...BASE_LEARNER_SESSION.user, platform_role: 'teacher' },
    };
    rerender(
      <AppShell
        session={teacherSession}
        activeTab="dashboard"
        onSelectTab={vi.fn()}
        onLogout={vi.fn()}
      >
        <p>Tableau</p>
      </AppShell>
    );
    expect(screen.getByRole('button', { name: 'Espace Enseignant' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Administration' })).not.toBeInTheDocument();
  });

  it('LiveVoiceCallModal renders accessible dialog and passes ws_ticket via subprotocol without URL tokens', async () => {
    const wsUrls: string[] = [];
    const wsProtocols: Array<string | string[] | undefined> = [];
    class MockWebSocket {
      static OPEN = 1;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor(url: string, protocols?: string | string[]) {
        wsUrls.push(url);
        wsProtocols.push(protocols);
      }
      send = vi.fn();
      close = vi.fn();
    }
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (String(url).includes('/end')) {
          return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              session_id: 'lv-1',
              ws_path: '/api/v1/live-voice/ws/lv-1',
              ws_ticket: 'ephemeral-ws-ticket-xyz',
              provider: 'mock-live-voice',
              is_simulated: true,
            }),
            { status: 201 }
          )
        );
      })
    );

    const onClose = vi.fn();
    render(<LiveVoiceCallModal session={BASE_LEARNER_SESSION} onClose={onClose} />);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('button', { name: 'Explique-moi' })).toBeInTheDocument();

    const startBtn = screen.getByRole('button', { name: "Démarrer l'appel live" });
    await act(async () => {
      fireEvent.click(startBtn);
    });

    await waitFor(() => {
      expect(wsUrls.length).toBe(1);
    });
    expect(wsUrls[0]).not.toContain('?ticket=');
    expect(wsUrls[0]).not.toContain('?token=');
    expect(wsUrls[0]).not.toContain('jwt-access-123');
    expect(wsProtocols[0]).toEqual(['ticket.ephemeral-ws-ticket-xyz']);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('TutorWorkspace and AssessmentsAndMastery render accessible controls and headings', () => {
    const courses = [{ id: 'c1', title: 'Biologie Terminale' }];
    const resources = [
      {
        id: 'r1',
        title: 'Chapitre 1 — Cellule',
        resource_type: 'pdf',
        version_no: 1,
        processing_status: 'ready',
      },
    ];

    const { unmount } = render(
      <TutorWorkspace session={BASE_LEARNER_SESSION} courses={courses} resources={resources} />
    );
    expect(screen.getByRole('button', { name: /Explique-moi/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Cours actif')).toBeInTheDocument();
    expect(screen.getByLabelText('Support prioritaire')).toBeInTheDocument();
    expect(screen.getByLabelText('Votre question sur le cours')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Appel vocal live' })).toBeInTheDocument();
    expect(screen.getByText('Lecteur de preuves')).toBeInTheDocument();
    unmount();

    const { rerender } = render(
      <AssessmentsAndMastery
        session={BASE_LEARNER_SESSION}
        courses={courses}
        resources={resources}
        mastery={[
          {
            objective_id: 'obj-1',
            course_id: 'c1',
            course_title: 'Biologie Terminale',
            objective_title: 'Mitose cellulaire',
            mastery_state: 'mastered',
            display_score: 92,
            display_label: '92 %',
            confidence_score: 88,
            evidence_count: 3,
            effective_evidence_weight: 2.1,
            algorithm_version: 'v2.0',
            review_interval_days: 7,
          },
        ]}
        reviews={[]}
        mode="assessments"
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />
    );

    expect(screen.getByLabelText('Cours')).toBeInTheDocument();
    expect(screen.getByLabelText('Support indexé')).toBeInTheDocument();
    expect(screen.getByLabelText("Type d'évaluation")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lancer' })).toBeInTheDocument();

    rerender(
      <AssessmentsAndMastery
        session={BASE_LEARNER_SESSION}
        courses={courses}
        resources={resources}
        mastery={[
          {
            objective_id: 'obj-1',
            course_id: 'c1',
            course_title: 'Biologie Terminale',
            objective_title: 'Mitose cellulaire',
            mastery_state: 'mastered',
            display_score: 92,
            display_label: '92 %',
            confidence_score: 88,
            evidence_count: 3,
            effective_evidence_weight: 2.1,
            algorithm_version: 'v2.0',
            review_interval_days: 7,
          },
        ]}
        reviews={[]}
        mode="mastery"
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />
    );
    expect(screen.getByText('Mitose cellulaire')).toBeInTheDocument();
    expect(screen.getByText('Maîtrisé')).toBeInTheDocument();
  });

  it('AuthView only displays local demo login when local_prototype === true and app_env !== production', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ local_prototype: true, app_env: 'production' }), { status: 200 })
      )
    );
    const { unmount } = render(<AuthView onAuthenticated={vi.fn()} />);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /Démo Locale/i })).not.toBeInTheDocument();
    unmount();

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ local_prototype: true, app_env: 'development' }), { status: 200 })
      )
    );
    render(<AuthView onAuthenticated={vi.fn()} />);
    expect(await screen.findByRole('button', { name: /Démo Locale/i })).toBeInTheDocument();
  });

  it('api.ts stores session in sessionStorage (not localStorage), sends credentials: include, and transparently refreshes on 401', async () => {
    saveSession(BASE_LEARNER_SESSION);
    expect(window.localStorage.getItem('apm_session_v2')).toBeNull();
    expect(window.sessionStorage.getItem('apm_session_v2')).toContain('jwt-access-123');
    expect(getStoredSession()?.access_token).toBe('jwt-access-123');

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'Token expired' }), { status: 401 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: 'new-jwt-999',
            refresh_token: 'new-ref-999',
            token_type: 'bearer',
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ courses: [{ id: 'c1' }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const data = await apiFetch<{ courses: Array<{ id: string }> }>('/courses', {
      token: BASE_LEARNER_SESSION.access_token,
    });
    expect(data.courses).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe('include');
    expect(fetchMock.mock.calls[1][0]).toContain('/auth/refresh');
    expect(getStoredSession()?.access_token).toBe('new-jwt-999');
  });

  it('Modal keeps focus on typed input when onClose callback reference changes across renders', () => {
    function TypingModalHarness() {
      const [val, setVal] = useState('');
      return (
        <Modal open={true} onClose={() => undefined} title="Saisie stable">
          <input aria-label="Champ stable" value={val} onChange={(e) => setVal(e.target.value)} />
        </Modal>
      );
    }
    render(<TypingModalHarness />);
    const input = screen.getByLabelText('Champ stable');
    input.focus();
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: 'abc' } });
    expect(document.activeElement).toBe(input);
  });

  it('AuthView enforces WCAG autoComplete attributes and excludes admin self-registration', () => {
    render(<AuthView onAuthenticated={vi.fn()} />);
    expect(screen.getByLabelText('Adresse e-mail')).toHaveAttribute('autocomplete', 'email');
    expect(screen.getByLabelText('Mot de passe')).toHaveAttribute('autocomplete', 'current-password');

    fireEvent.click(screen.getByRole('button', { name: 'Créer un compte' }));
    const roleSelect = screen.getByLabelText('Profil') as HTMLSelectElement;
    const optionValues = Array.from(roleSelect.options).map((o) => o.value);
    expect(optionValues).not.toContain('admin');
    expect(screen.getByLabelText('Nom affiché')).toHaveAttribute('autocomplete', 'name');
  });
});
