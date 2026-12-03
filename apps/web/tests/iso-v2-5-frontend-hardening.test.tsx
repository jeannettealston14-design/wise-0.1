import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Button } from '@/components/ui/Button';
import { WiseOwlMascot } from '@/components/wise/WiseOwlMascot';
import { MultiPagePhotoUpload } from '@/features/concours/MultiPagePhotoUpload';
import { LiveVoiceCallModal } from '@/features/live-voice/LiveVoiceCallModal';
import { useLiveVoiceSession } from '@/features/live-voice/useLiveVoiceSession';
import { CommandPalette } from '@/features/navigation/CommandPalette';
import { AppearanceStudio } from '@/features/profile/AppearanceStudio';
import { ActiveRecallStudio } from '@/features/study/ActiveRecallStudio';
import { CasVerifierPanel } from '@/features/study/CasVerifierPanel';
import { ErrorNotebookView } from '@/features/study/ErrorNotebookView';
import { FlashcardsFsrsView } from '@/features/study/FlashcardsFsrsView';
import { StudySheetsView } from '@/features/study/StudySheetsView';
import { StudyWorkspace } from '@/features/study/StudyWorkspace';
import { ParentConsentSpace } from '@/features/TeacherParentAdmin';
import { InteractiveStemLab } from '@/features/tutor/InteractiveStemLab';
import { isSafeHttpUrl, LiveWhiteboardPanel } from '@/features/tutor/LiveWhiteboardPanel';
import { TutorWorkspace } from '@/features/TutorWorkspace';
import {
  apiDownloadBlob,
  apiFetch,
  getStoredSession,
  saveSession,
  streamTutorMessage,
  subscribeSession,
  type UserSession,
} from '@/lib/api';
import { validateUploadFileSize } from '@/lib/upload';
import nextConfig from '@/next.config';

const BASE_SESSION: UserSession = {
  access_token: 'acc-v251',
  refresh_token: 'ref-secret-v251',
  user: {
    id: 'u-v251',
    email: 'eleve@lycee.cm',
    display_name: 'Amina K.',
    platform_role: 'learner',
    email_verified: true,
    requires_guardian_consent: false,
    active_org_id: 'org-cm-42',
  },
};

function makeSseStream(frames: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) {
        controller.enqueue(encoder.encode(frame));
      }
      controller.close();
    },
  });
}

describe('ISO v2.5.1 Chantier 3 — Sécurité, WCAG 2.1 AA, Zéro-Hex & Parité Contrats API', () => {
  const originalPhetEnv = process.env.NEXT_PUBLIC_ENABLE_PHET_EMBED;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    saveSession(null);
  });

  afterEach(() => {
    if (originalPhetEnv === undefined) {
      delete process.env.NEXT_PUBLIC_ENABLE_PHET_EMBED;
    } else {
      process.env.NEXT_PUBLIC_ENABLE_PHET_EMBED = originalPhetEnv;
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps refresh_token in memory only, notifies subscribeSession, uses latest token in apiFetch/apiDownloadBlob, and passes X-Org-Id + retract/error in SSE', async () => {
    const listener = vi.fn();
    const unsub = subscribeSession(listener);

    saveSession(BASE_SESSION);
    expect(listener).toHaveBeenCalledWith(BASE_SESSION);

    const rawStored = window.sessionStorage.getItem('apm_session_v2') || '';
    expect(rawStored).toContain('acc-v251');
    expect(rawStored).not.toContain('ref-secret-v251');
    expect(rawStored).not.toContain('refresh_token');
    expect(getStoredSession()?.refresh_token).toBe('ref-secret-v251');

    // Simulate refreshed session in memory: apiFetch and apiDownloadBlob must prefer getStoredSession().access_token over stale prop token
    saveSession({ ...BASE_SESSION, access_token: 'acc-fresh-999' });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(new Blob(['pdf-bytes']), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          makeSseStream([
            'event: meta\ndata: {"assistant_message_id":"m1","provider":"gemini"}\n\n',
            'event: retract\ndata: {"replacement":"Contenu sécurisé","reason":"Politique pédagogique"}\n\n',
            'event: error\ndata: {"detail":"Flux interrompu"}\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    await apiFetch('/courses', { token: 'stale-token-1', orgId: 'org-cm-42' });
    expect((fetchMock.mock.calls[0][1]?.headers as Record<string, string>)['Authorization']).toBe(
      'Bearer acc-fresh-999'
    );

    await apiDownloadBlob('/resources/r1/download', 'stale-token-1', 'org-cm-42');
    expect((fetchMock.mock.calls[1][1]?.headers as Record<string, string>)['Authorization']).toBe(
      'Bearer acc-fresh-999'
    );

    const onRetract = vi.fn();
    const onError = vi.fn();
    await streamTutorMessage(
      'conv-1',
      { content: 'Bonjour', mode: 'explain' },
      'stale-token-1',
      { onRetract, onError },
      'org-cm-42'
    );

    const sseHeaders = fetchMock.mock.calls[2][1]?.headers as Record<string, string>;
    expect(sseHeaders['X-Org-Id']).toBe('org-cm-42');
    expect(sseHeaders['Authorization']).toBe('Bearer acc-fresh-999');
    expect(onRetract).toHaveBeenCalledWith({
      replacement: 'Contenu sécurisé',
      reason: 'Politique pédagogique',
    });
    expect(onError).toHaveBeenCalledWith({ detail: 'Flux interrompu' });

    unsub();
  });

  it('TutorWorkspace handles SSE retract, SSE error, warnings, mock-pedagogical-v2 notice, and async courses/resources sync', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const target = String(url);
      if (target.endsWith('/conversations')) {
        return Promise.resolve(
          new Response(JSON.stringify({ id: 'conv-sec-1' }), { status: 201 })
        );
      }
      if (target.endsWith('/conversations/conv-sec-1/messages/stream')) {
        const callCount = fetchMock.mock.calls.filter((c) =>
          String(c[0]).endsWith('/messages/stream')
        ).length;
        if (callCount === 1) {
          return Promise.resolve(
            new Response(
              makeSseStream([
                'event: meta\ndata: {"assistant_message_id":"a-1","provider":"mock-pedagogical-v2","is_simulated":true}\n\n',
                'event: token\ndata: {"text":"Texte initial non vérifié"}\n\n',
                'event: citations\ndata: {"citations":[{"source_block_id":"sb-1","resource_id":"r1","resource_version_id":"rv1","resource_title":"Maths","version_no":1,"page_number":3,"quote_text":"Extrait"}],"warnings":["Vérifiez la borne de l’intégrale"]}\n\n',
                'event: retract\ndata: {"replacement":"Réponse remplacée par modération","reason":"Contenu hors support retiré"}\n\n',
                'event: done\ndata: {}\n\n',
              ]),
              { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
            )
          );
        }
        return Promise.resolve(
          new Response(
            makeSseStream([
              'event: meta\ndata: {"assistant_message_id":"a-2","provider":"gemini-2.5-flash","is_simulated":true}\n\n',
              'event: error\ndata: {"detail":"Quota fournisseur dépassé"}\n\n',
            ]),
            { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
          )
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    // Start with empty courses/resources, then rerender with loaded lists
    const { rerender } = render(
      <TutorWorkspace session={BASE_SESSION} courses={[]} resources={[]} />
    );
    expect((screen.getByLabelText('Cours actif') as HTMLSelectElement).value).toBe('');

    rerender(
      <TutorWorkspace
        session={BASE_SESSION}
        courses={[{ id: 'c-sync', title: 'Maths Terminale' }]}
        resources={[
          {
            id: 'r-sync',
            title: 'Analyse Tle',
            resource_type: 'pdf',
            version_no: 1,
            processing_status: 'ready',
          },
        ]}
      />
    );
    expect((screen.getByLabelText('Cours actif') as HTMLSelectElement).value).toBe('c-sync');
    expect((screen.getByLabelText('Support prioritaire') as HTMLSelectElement).value).toBe('r-sync');

    // 1. SSE retract replaces content, clears citations, shows alert & warnings + mock-pedagogical-v2 badge
    fireEvent.change(screen.getByLabelText('Votre question sur le cours'), {
      target: { value: 'Explique les intégrales' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer la question' }));

    await waitFor(() => {
      expect(screen.getByText('Réponse remplacée par modération')).toBeInTheDocument();
    });
    expect(screen.queryByText('Texte initial non vérifié')).not.toBeInTheDocument();
    expect(screen.queryByText(/D'après ton support \(/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Indice preuve/i)).not.toBeInTheDocument();
    expect(screen.getByText('Contenu hors support retiré')).toBeInTheDocument();
    expect(screen.getByText('Vérifiez la borne de l’intégrale')).toBeInTheDocument();
    expect(screen.getByText(/GEMINI_API_KEY ou OPENAI_API_KEY/i)).toBeInTheDocument();

    // 2. SSE error exits streaming state and surfaces error
    fireEvent.change(screen.getByLabelText('Votre question sur le cours'), {
      target: { value: 'Deuxième question' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer la question' }));

    await waitFor(() => {
      expect(screen.getByText('Quota fournisseur dépassé')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Envoyer la question' })).toBeInTheDocument();
  });

  it('useLiveVoiceSession handles WS retract, session_expired, muted mic track & SpeechRecognition stop, and sends X-Org-Id on /turn and /end', async () => {
    const cancelSpeechMock = vi.fn();
    vi.stubGlobal('speechSynthesis', { speak: vi.fn(), cancel: cancelSpeechMock });

    const createdSockets: Array<{
      onmessage: ((e: { data: string }) => void) | null;
      onopen: (() => void) | null;
      readyState: number;
      close: ReturnType<typeof vi.fn>;
    }> = [];
    class FakeWs {
      static CONNECTING = 0;
      static OPEN = 1;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      send = vi.fn();
      close = vi.fn();
      constructor() {
        createdSockets.push(this);
        queueMicrotask(() => this.onopen?.());
      }
    }
    vi.stubGlobal('WebSocket', FakeWs);

    const stopRecognitionMock = vi.fn();
    class FakeSpeechRec {
      lang = 'fr-FR';
      interimResults = false;
      continuous = false;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onresult: (() => void) | null = null;
      start = vi.fn(() => this.onstart?.());
      stop = stopRecognitionMock;
    }
    vi.stubGlobal('SpeechRecognition', FakeSpeechRec);

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const target = String(url);
      if (target.endsWith('/live-voice/sessions')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              session_id: 'lv-v251',
              ws_path: '/api/v1/live-voice/ws/lv-v251',
              ws_ticket: 'ticket-v251',
              provider: 'gemini-live',
              is_simulated: false,
            }),
            { status: 201 }
          )
        );
      }
      if (target.endsWith('/turn')) {
        return Promise.resolve(
          new Response(JSON.stringify({ agent_spoken_text: 'Réponse HTTP fallback', citations: [] }), {
            status: 200,
          })
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const fakeTrack = { enabled: true, stop: vi.fn() };
    const fakeStream = {
      getAudioTracks: () => [fakeTrack],
      getTracks: () => [fakeTrack],
    } as unknown as MediaStream;

    let hookApi: ReturnType<typeof useLiveVoiceSession> | null = null;
    function HookHarness() {
      hookApi = useLiveVoiceSession({ session: BASE_SESSION });
      return (
        <div>
          <span data-testid="lv-state">{hookApi.callState}</span>
          <span data-testid="lv-err">{hookApi.error || ''}</span>
          <ul data-testid="lv-lines">
            {hookApi.transcript.map((l) => (
              <li key={l.id}>{l.text}</li>
            ))}
          </ul>
        </div>
      );
    }

    render(<HookHarness />);
    await act(async () => {
      await hookApi!.startCall();
    });
    await waitFor(() => expect(screen.getByTestId('lv-state')).toHaveTextContent('connected'));

    // Attach mic & test mute on MediaStream tracks, then SpeechRecognition stop
    act(() => {
      hookApi!.attachSilentMicMonitor(fakeStream);
    });
    act(() => {
      hookApi!.setMuted(true);
    });
    expect(fakeTrack.enabled).toBe(false);

    act(() => {
      hookApi!.setMuted(false);
    });
    expect(fakeTrack.enabled).toBe(true);

    act(() => {
      hookApi!.startBrowserVoiceListening();
    });
    act(() => {
      hookApi!.setMuted(true);
    });
    expect(stopRecognitionMock).toHaveBeenCalled();

    // WS agent output then retract
    const ws = createdSockets[0];
    act(() => {
      ws.onmessage?.({
        data: JSON.stringify({ type: 'output_transcription', text: 'Réponse initiale risquée' }),
      });
    });
    expect(screen.getByTestId('lv-lines')).toHaveTextContent('Réponse initiale risquée');

    act(() => {
      ws.onmessage?.({
        data: JSON.stringify({
          type: 'retract',
          replacement: 'Réponse vocale sécurisée',
          reason: 'Rétractation vocale appliquée',
        }),
      });
    });
    expect(cancelSpeechMock).toHaveBeenCalled();
    expect(screen.getByTestId('lv-lines')).toHaveTextContent('Réponse vocale sécurisée');
    expect(screen.getByTestId('lv-lines')).not.toHaveTextContent('Réponse initiale risquée');
    expect(screen.getByTestId('lv-err')).toHaveTextContent('Rétractation vocale appliquée');

    // WS error & session_expired
    act(() => {
      ws.onmessage?.({ data: JSON.stringify({ type: 'error', detail: 'Erreur WS ponctuelle' }) });
    });
    expect(screen.getByTestId('lv-err')).toHaveTextContent('Erreur WS ponctuelle');

    act(() => {
      ws.onmessage?.({
        data: JSON.stringify({ type: 'session_expired', detail: 'Session expirée côté serveur' }),
      });
    });
    expect(screen.getByTestId('lv-state')).toHaveTextContent('ended');
    expect(screen.getByTestId('lv-err')).toHaveTextContent('Session expirée côté serveur');

    // HTTP /turn fallback & /end send X-Org-Id
    ws.readyState = 3; // CLOSED -> HTTP fallback
    await act(async () => {
      await hookApi!.sendTranscriptTurn('Question après fermeture');
      await hookApi!.handleHangUp();
    });
    const turnCall = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/turn'));
    const endCall = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/end'));
    expect((turnCall?.[1]?.headers as Record<string, string>)['X-Org-Id']).toBe('org-cm-42');
    expect((endCall?.[1]?.headers as Record<string, string>)['X-Org-Id']).toBe('org-cm-42');
  });

  it('LiveVoiceCallModal uses OKLCH Wise tokens and MultiPagePhotoUpload uses apiFetch + max pageIndex', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 201 }))
    );
    vi.stubGlobal('fetch', fetchMock);

    const { unmount } = render(<LiveVoiceCallModal session={BASE_SESSION} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.innerHTML).not.toContain('bg-brand-900');
    expect(dialog.innerHTML).toContain('bg-[var(--wise-s2)]');
    unmount();

    const { container } = render(<MultiPagePhotoUpload session={BASE_SESSION} compositionId="comp-9" />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const p1 = new File(['a'], 'p1.png', { type: 'image/png' });
    const p2 = new File(['b'], 'p2.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [p1, p2] } });

    await waitFor(() => expect(screen.getByText(/Page 2 · p2\.png/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Retirer la page 1' }));

    const p3 = new File(['c'], 'p3.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [p3] } });
    await waitFor(() => expect(screen.getByText(/Page 3 · p3\.png/i)).toBeInTheDocument());
    expect((fetchMock.mock.calls[2][1]?.headers as Record<string, string>)['X-Org-Id']).toBe(
      'org-cm-42'
    );
  });

  it('enforces Zero-Hex in AppearanceStudio & WiseOwlMascot, h-11 w-11 icon Button, CommandPalette auto-focus, and scoped Flashcards shortcuts (WCAG 2.1.4)', () => {
    const appearanceSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'features/profile/AppearanceStudio.tsx'),
      'utf8'
    );
    const owlSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'components/wise/WiseOwlMascot.tsx'),
      'utf8'
    );
    expect(appearanceSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(owlSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);

    const { container: owlDom } = render(<WiseOwlMascot state="idle" />);
    expect(owlDom.innerHTML).toContain('var(--wise-cobalt)');
    render(
      <AppearanceStudio
        session={BASE_SESSION}
        courseCount={1}
        resourceCount={1}
        masteredCount={1}
        objectiveCount={1}
      />
    );

    const iconBtn = render(
      <Button size="icon" aria-label="Icône">
        <span>+</span>
      </Button>
    ).getByRole('button', { name: 'Icône' });
    expect(iconBtn.className).toContain('h-11 w-11');

    // CommandPalette auto-focuses its search input on open
    render(
      <CommandPalette
        open={true}
        onOpenChange={vi.fn()}
        items={[{ id: '1', label: 'Action', onSelect: vi.fn() }]}
      />
    );
    expect(document.activeElement).toBe(
      screen.getByLabelText('Rechercher une commande ou un cours')
    );

    // FlashcardsFsrsView ignores window Space and <button> target Space, works on focused cardRef
    render(
      <FlashcardsFsrsView
        session={BASE_SESSION}
        cards={[
          {
            id: 'fc-sc-1',
            front_md: 'Recto test',
            back_md: 'Verso test',
            stability: 1,
            difficulty: 5,
            reps: 0,
            lapses: 0,
            due_at: '2026-12-03T10:00:00Z',
          },
        ]}
      />
    );
    fireEvent.keyDown(window, { code: 'Space' });
    expect(screen.queryByText('Verso test')).not.toBeInTheDocument();

    const showBtn = screen.getByRole('button', { name: /Afficher la réponse/i });
    fireEvent.keyDown(showBtn, { code: 'Space' });
    expect(screen.queryByText('Verso test')).not.toBeInTheDocument();

    const cardRegion = screen.getByRole('region', { name: /Carte FSRS-6 active/i });
    cardRegion.focus();
    fireEvent.keyDown(cardRegion, { code: 'Space' });
    expect(screen.getByText('Verso test')).toBeInTheDocument();
  });

  it('supports ArrowLeft/ArrowRight/Home/End + roving tabIndex on tablists in LiveWhiteboardPanel, InteractiveStemLab, and ActiveRecallStudio', () => {
    render(<ActiveRecallStudio session={BASE_SESSION} courses={[{ id: 'c1', title: 'SVT' }]} />);
    const blurtTab = screen.getByRole('tab', { name: /Blurting/i });
    const feynmanTab = screen.getByRole('tab', { name: /Feynman/i });
    expect(blurtTab).toHaveAttribute('tabindex', '0');
    expect(feynmanTab).toHaveAttribute('tabindex', '-1');

    blurtTab.focus();
    fireEvent.keyDown(blurtTab, { key: 'ArrowRight' });
    expect(feynmanTab).toHaveAttribute('aria-selected', 'true');
    expect(feynmanTab).toHaveAttribute('tabindex', '0');
    expect(document.activeElement).toBe(feynmanTab);

    fireEvent.keyDown(feynmanTab, { key: 'Home' });
    expect(blurtTab).toHaveAttribute('aria-selected', 'true');

    render(<InteractiveStemLab session={BASE_SESSION} initialSubject="Chimie" />);
    const titrationTab = screen.getByRole('tab', { name: /Titrage pH/i });
    const phetTab = screen.getByRole('tab', { name: /Simulations PhET/i });
    titrationTab.focus();
    fireEvent.keyDown(titrationTab, { key: 'End' });
    expect(phetTab).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(phetTab);

    render(<LiveWhiteboardPanel open={true} session={BASE_SESSION} onClose={vi.fn()} />);
    const dynTab = screen.getByRole('tab', { name: 'Schéma dynamique' });
    const onlineTab = screen.getByRole('tab', { name: 'Schémas en ligne' });
    dynTab.focus();
    fireEvent.keyDown(dynTab, { key: 'ArrowRight' });
    expect(onlineTab).toHaveAttribute('aria-selected', 'true');
  });

  it('verifies API contract parity: LiveWhiteboardPanel layers/citations/Wikimedia URLs, CasVerifier solved=false, StudySheets to-flashcards body, ErrorNotebook refresh & merge, Parent 2-step F-017', async () => {
    // 1. isSafeHttpUrl strict check
    expect(isSafeHttpUrl('https://upload.wikimedia.org/wikipedia/commons/a.png')).toBeTruthy();
    expect(isSafeHttpUrl('https://commons.wikimedia.org/wiki/File:A.png')).toBeTruthy();
    expect(isSafeHttpUrl('http://upload.wikimedia.org/a.png')).toBeNull();
    expect(isSafeHttpUrl('https://evil.example.com/a.png')).toBeNull();

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const target = String(url);
      if (target.includes('/diagrams/generate')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              title: 'Schéma test',
              nodes: [{ id: 'n1', label: 'A' }],
              layers: [{ id: 'l1', title: 'Couche Titre Backend', node_ids: ['n1'] }],
              citations: [
                {
                  source_block_id: 'sb-diag-1',
                  resource_id: 'r1',
                  resource_version_id: 'rv1',
                  resource_title: 'Physique Tle',
                  version_no: 1,
                  page_number: 8,
                  quote_text: 'Loi fondamentale',
                },
              ],
            }),
            { status: 200 }
          )
        );
      }
      if (target.endsWith('/cas/solve')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ solved: false, final_result: 'Indéterminé', error_detail: 'Équation non supportée' }),
            { status: 200 }
          )
        );
      }
      if (target.endsWith('/study-sheets/sh-1/to-flashcards')) {
        return Promise.resolve(new Response(JSON.stringify({ items: [] }), { status: 201 }));
      }
      if (target.includes('/errors/err-1') && init?.method === 'PATCH') {
        return Promise.resolve(
          new Response(JSON.stringify({ id: 'err-1', status: 'resolved' }), { status: 200 })
        );
      }
      if (target.includes('/errors?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              items: [{ id: 'err-1', course_id: 'c1', fingerprint: 'fp', status: 'open', error_summary: 'Erreur persistée' }],
            }),
            { status: 200 }
          )
        );
      }
      if (target.endsWith('/active-recall/evaluate')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ score_pct: 60, missed_points: [{ concept: 'Oubli' }], errors_logged_count: 1 }),
            { status: 200 }
          )
        );
      }
      if (target.endsWith('/guardians/links') && init?.method === 'POST') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: 'lg-42', authorization_status: 'pending', dev_confirm_code: 'CODE42' }),
            { status: 201 }
          )
        );
      }
      if (target.endsWith('/guardians/links/lg-42/confirm')) {
        return Promise.resolve(
          new Response(JSON.stringify({ id: 'lg-42', authorization_status: 'active', confirmed: true }), { status: 200 })
        );
      }
      if (target.endsWith('/guardians/consents')) {
        return Promise.resolve(new Response(JSON.stringify({ id: 'gc-1' }), { status: 201 }));
      }
      if (target.endsWith('/guardians/links')) {
        return Promise.resolve(new Response(JSON.stringify({ links: [], consents: [] }), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    // LiveWhiteboardPanel layers title fallback & citations
    const wb = render(<LiveWhiteboardPanel open={true} session={BASE_SESSION} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Sujet du schéma dynamique'), { target: { value: 'Test' } });
    fireEvent.click(screen.getByRole('button', { name: /Générer un schéma/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Couche Titre Backend' })).toBeInTheDocument());
    expect(screen.getByText(/Sources du schéma \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Physique Tle · p\. 8/i)).toBeInTheDocument();
    wb.unmount();

    // CasVerifierPanel solved: false -> Non résolu
    const cas = render(<CasVerifierPanel session={BASE_SESSION} />);
    fireEvent.click(screen.getByRole('button', { name: /Résoudre pas-à-pas \(CAG\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Résoudre pas-à-pas$/i }));
    await waitFor(() => expect(screen.getByText(/Non résolu : Indéterminé/i)).toBeInTheDocument());
    cas.unmount();

    // StudySheetsView /to-flashcards sends { course_id }
    const sheets = render(
      <StudySheetsView
        session={BASE_SESSION}
        courses={[{ id: 'c1', title: 'SVT' }]}
        initialSheets={[
          {
            id: 'sh-1',
            course_id: 'c1',
            resource_id: null,
            sheet_kind: 'revision_sheet',
            title: 'Fiche 1',
            content_md: 'Contenu',
            key_points_json: [],
            source_block_ids: [],
            is_simulated: false,
            updated_at: '2026-12-03T08:00:00Z',
          },
        ]}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Créer des flashcards FSRS/i }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/to-flashcards'));
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ course_id: 'c1' });
    });
    sheets.unmount();

    // ErrorNotebookView PATCH merge preserves error_summary
    const errView = render(
      <ErrorNotebookView
        session={BASE_SESSION}
        courseId="c1"
        initialItems={[
          { id: 'err-1', course_id: 'c1', fingerprint: 'fp', status: 'open', error_summary: 'Texte conservé' },
        ]}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Toutes' }));
    await waitFor(() => expect(screen.getByText('Erreur persistée')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Résoudre' }));
    await waitFor(() => expect(screen.getByText('Résolue')).toBeInTheDocument());
    expect(screen.getByText('Erreur persistée')).toBeInTheDocument();
    errView.unmount();

    // ActiveRecallStudio note when courseId === '' & StudyWorkspace refreshes ErrorNotebook
    const arEmpty = render(<ActiveRecallStudio session={BASE_SESSION} courses={[]} />);
    expect(screen.getByText(/Aucun cours sélectionné/i)).toBeInTheDocument();
    arEmpty.unmount();

    const wsView = render(
      <StudyWorkspace
        session={BASE_SESSION}
        courses={[{ id: 'c1', title: 'SVT' }]}
        resources={[]}
        mastery={[]}
        reviews={[]}
        flashcards={[]}
        scheduleSlots={[]}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
        onFlashcardsChange={vi.fn()}
        onScheduleSlotsChange={vi.fn()}
      />
    );
    const errorsCallsBefore = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/errors?')).length;
    fireEvent.change(screen.getByLabelText(/Feuille blanche — Écris tout ce que tu sais/i), {
      target: { value: 'Ma restitution' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Évaluer ma feuille blanche/i }));
    await waitFor(() => {
      const errorsCallsAfter = fetchMock.mock.calls.filter((c) => String(c[0]).includes('/errors?')).length;
      expect(errorsCallsAfter).toBeGreaterThan(errorsCallsBefore);
    });
    wsView.unmount();

    // ParentConsentSpace 2-step F-017 flow
    const guardianSession: UserSession = {
      ...BASE_SESSION,
      user: { ...BASE_SESSION.user, platform_role: 'guardian' },
    };
    render(<ParentConsentSpace session={guardianSession} />);
    fireEvent.change(screen.getByLabelText(/E-mail du compte apprenant mineur/i), {
      target: { value: 'mineur@lycee.cm' },
    });
    fireEvent.click(screen.getByRole('button', { name: /1\. Demander le lien parent-élève/i }));
    await waitFor(() => {
      expect(screen.getByLabelText(/Code de confirmation du lien/i)).toHaveValue('CODE42');
    });
    fireEvent.click(screen.getByRole('button', { name: /2\. Confirmer le code/i }));
    await waitFor(() => {
      expect(screen.getByText(/Lien confirmé \(F-017\)/i)).toBeInTheDocument();
    });
    expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith('/guardians/links/lg-42/confirm'))).toBe(true);
    expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith('/guardians/consents'))).toBe(true);
  });

  it('validates STEM lab Ohm/Titration/PhET fixes, 50 MiB image upload limit, and hardened CSP in next.config.ts', async () => {
    process.env.NEXT_PUBLIC_ENABLE_PHET_EMBED = 'true';
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'phet-valid',
                title: 'Sim Valide',
                url: 'https://phet.colorado.edu/sims/html/ohms-law/latest/ohms-law_fr.html',
              },
              {
                id: 'phet-bad-sub',
                title: 'Sim Sous-domaine Interdit',
                url: 'https://evil.phet.colorado.edu/sims/html/x/latest/x.html',
              },
              {
                id: 'phet-bad-path',
                title: 'Sim Chemin Interdit',
                url: 'https://phet.colorado.edu/en/simulation/ohms-law',
              },
            ],
          }),
          { status: 200 }
        )
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(<InteractiveStemLab session={BASE_SESSION} initialSubject="Chimie" />);
    // Titration dynamic maxVb when Ca=0.20, Va=30 -> Veq=60.0 mL -> maxVb=90
    fireEvent.change(screen.getByLabelText(/Concentration Ca/i), { target: { value: '0.2' } });
    fireEvent.change(screen.getByLabelText(/Volume initial Va/i), { target: { value: '30' } });
    expect(screen.getAllByText(/Veq = 60\.0 mL/i).length).toBeGreaterThanOrEqual(1);
    const vbSlider = screen.getByLabelText(/Base versée Vb/i) as HTMLInputElement;
    expect(vbSlider.max).toBe('90');

    // Ohm's law: no contradictory lamp
    fireEvent.click(screen.getByRole('tab', { name: /Loi d'Ohm/i }));
    expect(screen.queryByText(/^Lampe$/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Dipôle ohmique R/i)).toBeInTheDocument();

    // PhET strict hostname & /sims/html/ + phetLoaded reset on subject change
    fireEvent.click(screen.getByRole('tab', { name: /Simulations PhET/i }));
    await waitFor(() => expect(screen.getByText('Sim Valide')).toBeInTheDocument());
    expect(screen.getAllByRole('button', { name: /Charger dans le cadre interactif/i })).toHaveLength(1);

    rerender(<InteractiveStemLab session={BASE_SESSION} initialSubject="Physique" />);
    fireEvent.click(screen.getByRole('tab', { name: /Simulations PhET/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    // Image > 50 MiB rejected, PDF <= 200 MiB accepted
    const bigImg = new File(['x'], 'photo.png', { type: 'image/png' });
    Object.defineProperty(bigImg, 'size', { value: 55 * 1024 * 1024 });
    expect(validateUploadFileSize(bigImg)).toMatch(/50 Mo/i);

    const okPdf = new File(['%PDF'], 'cours.pdf', { type: 'application/pdf' });
    Object.defineProperty(okPdf, 'size', { value: 120 * 1024 * 1024 });
    expect(validateUploadFileSize(okPdf)).toBeNull();

    // next.config.ts CSP & proxyTimeout
    expect((nextConfig.experimental as { proxyTimeout?: number })?.proxyTimeout).toBe(600_000);
    const headerRules = await nextConfig.headers!();
    const csp = headerRules[0].headers.find((h) => h.key === 'Content-Security-Policy')?.value || '';
    expect(csp).not.toContain('https: wss:');
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain('frame-src');
  });
});
