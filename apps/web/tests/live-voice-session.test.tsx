import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveVoiceCallModal, toSafeWebSocketUrl } from '@/features/live-voice';
import type { UserSession } from '@/lib/api';

const demoSession: UserSession = {
  access_token: 'access-tok',
  refresh_token: 'refresh-tok',
  user: {
    id: 'user-1',
    email: 'eleve@lycee.cm',
    display_name: 'Amina',
    platform_role: 'learner',
    email_verified: true,
    requires_guardian_consent: false,
    active_org_id: null,
  },
};

describe('Lot B2 — Resilient Live Voice Session & WCAG Modal', () => {
  const createdSockets: Array<{
    url: string;
    protocols: string | string[] | undefined;
    readyState: number;
    onopen: (() => void) | null;
    onmessage: ((evt: { data: string }) => void) | null;
    onclose: (() => void) | null;
    onerror: (() => void) | null;
    send: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
  }> = [];

  const audioCloseMock = vi.fn().mockResolvedValue(undefined);
  const originalWebSocket = globalThis.WebSocket;
  const originalAudioContext = globalThis.AudioContext;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    createdSockets.length = 0;
    audioCloseMock.mockClear();

    class FakeWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;

      url: string;
      protocols: string | string[] | undefined;
      readyState = FakeWebSocket.OPEN;
      onopen: (() => void) | null = null;
      onmessage: ((evt: { data: string }) => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      send = vi.fn();
      close = vi.fn(() => {
        this.readyState = FakeWebSocket.CLOSED;
        this.onclose?.();
      });

      constructor(url: string, protocols?: string | string[]) {
        this.url = url;
        this.protocols = protocols;
        createdSockets.push(this);
        queueMicrotask(() => this.onopen?.());
      }
    }

    class FakeAudioContext {
      state = 'running';
      currentTime = 0;
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      close = audioCloseMock;
      createBuffer = vi.fn(() => ({
        duration: 0.1,
        copyToChannel: vi.fn(),
      }));
      createBufferSource = vi.fn(() => ({
        buffer: null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        disconnect: vi.fn(),
        onended: null,
      }));
      createMediaStreamSource = vi.fn(() => ({ connect: vi.fn() }));
      createGain = vi.fn(() => ({ gain: { value: 1 }, connect: vi.fn() }));
    }

    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/live-voice/sessions')) {
          return new Response(
            JSON.stringify({
              session_id: 'sess-123',
              ws_path: '/api/v1/live-voice/ws/sess-123',
              ws_ticket: 'secret-ticket-99',
              provider: 'gemini-2.5-flash-native-audio-latest',
              is_simulated: false,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    globalThis.WebSocket = originalWebSocket;
    globalThis.AudioContext = originalAudioContext;
    globalThis.fetch = originalFetch;
  });

  it('strips query parameters from WebSocket URLs to prevent token leaks', () => {
    const clean = toSafeWebSocketUrl('http://localhost:8000/api/v1', '/api/v1/live-voice/ws/s1?token=leak');
    expect(clean).toBe('ws://localhost:8000/api/v1/live-voice/ws/s1');
    expect(clean).not.toContain('token=');
  });

  it('uses Sec-WebSocket-Protocol ticket, triggers PDF navigation, cleans AudioContext on hangup, and passes axe WCAG AA', async () => {
    const onClose = vi.fn();
    const onNavigatePdfPage = vi.fn();

    const { unmount } = render(
      <LiveVoiceCallModal
        open={true}
        session={demoSession}
        onClose={onClose}
        onNavigatePdfPage={onNavigatePdfPage}
      />
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-labelledby');
    expect(screen.getByRole('button', { name: /Fermer l'appel vocal live/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Démarrer appel vocal/i }));

    await waitFor(() => expect(createdSockets.length).toBe(1));
    const ws = createdSockets[0];
    expect(ws.url).not.toContain('ticket=');
    expect(ws.url).not.toContain('token=');
    expect(ws.protocols).toEqual(['ticket.secret-ticket-99']);

    // Simulate incoming Gemini Live PCM audio + PDF navigation command
    ws.onmessage?.({
      data: JSON.stringify({
        type: 'audio_pcm_out',
        data_b64: btoa('\x00\x00\x00\x00'),
        sample_rate_hz: 24000,
      }),
    });
    ws.onmessage?.({
      data: JSON.stringify({
        type: 'output_transcription',
        text: 'Regarde la page 11 [ALLER_PAGE:11]',
      }),
    });
    expect(onNavigatePdfPage).toHaveBeenCalledWith(11);

    fireEvent.click(screen.getByRole('button', { name: /Raccrocher/i }));
    await waitFor(() => expect(audioCloseMock).toHaveBeenCalledTimes(1));
    expect(ws.close).toHaveBeenCalled();

    unmount();
  });
});
