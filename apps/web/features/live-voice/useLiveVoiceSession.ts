'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE, apiFetch, type CitationItem, type UserSession } from '@/lib/api';

export type LiveCallState = 'idle' | 'connecting' | 'connected' | 'ended';
export type LiveTutorMode = 'explain' | 'guided_practice' | 'socratic';

export interface LiveTranscriptLine {
  id: string;
  speaker: 'user' | 'agent' | 'system';
  text: string;
}

interface CreatedLiveSession {
  session_id: string;
  ws_path: string;
  ws_ticket?: string;
  provider: string;
  is_simulated?: boolean;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onresult: ((event: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
  start: () => void;
  stop: () => void;
}

type WindowWithMedia = Window & {
  SpeechRecognition?: new () => SpeechRecognitionInstance;
  webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  webkitAudioContext?: typeof AudioContext;
};

export interface UseLiveVoiceSessionOptions {
  session: UserSession;
  courseId?: string;
  resourceId?: string;
  initialMode?: LiveTutorMode;
  supportOnly?: boolean;
  onNavigatePdfPage?: (page: number) => void;
}

const CONNECT_TIMEOUT_MS = 9000;
const MAX_RECOGNITION_RETRIES = 3;
const RETRYABLE_SPEECH_ERRORS = new Set(['no-speech', 'aborted', 'network', 'audio-capture']);
const ALLER_PAGE_RE = /\[ALLER_PAGE\s*[: ]?\s*(\d+)\]/i;

export function toSafeWebSocketUrl(httpBase: string, wsPath: string): string {
  const cleanPath = wsPath.split('?')[0];
  let resolvedBase = httpBase.trim();
  if (!/^https?:\/\//i.test(resolvedBase)) {
    const fallbackOrigin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost:8000';
    resolvedBase = `${fallbackOrigin.replace(/\/$/, '')}/${resolvedBase.replace(/^\//, '')}`;
  }
  const origin = resolvedBase.replace(/\/api\/v1\/?$/, '').replace(/\/$/, '');
  const wsOrigin = origin.replace(/^http/i, 'ws');
  // Strip any accidental query tokens so credentials never leak into URLs
  const normalizedPath = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
  return `${wsOrigin}${normalizedPath}`;
}

export function extractPdfPageCommand(text: string): number | null {
  const match = ALLER_PAGE_RE.exec(text);
  if (!match) return null;
  const page = Number.parseInt(match[1], 10);
  return Number.isFinite(page) && page >= 1 ? page : null;
}

export function useLiveVoiceSession({
  session,
  courseId,
  resourceId,
  initialMode = 'explain',
  supportOnly = true,
  onNavigatePdfPage,
}: UseLiveVoiceSessionOptions) {
  const [callState, setCallState] = useState<LiveCallState>('idle');
  const [liveSessionId, setLiveSessionId] = useState<string | null>(null);
  const [providerLabel, setProviderLabel] = useState<string>('');
  const [isSimulated, setIsSimulated] = useState<boolean>(false);
  const [mode, setModeState] = useState<LiveTutorMode>(initialMode);
  const [muted, setMuted] = useState<boolean>(false);
  const [listening, setListening] = useState<boolean>(false);
  const [speaking, setSpeaking] = useState<boolean>(false);
  const [transcript, setTranscript] = useState<LiveTranscriptLine[]>([]);
  const [liveCitations, setLiveCitations] = useState<CitationItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const connectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const recognitionRetriesRef = useRef<number>(0);
  const recognitionStoppedByUserRef = useRef<boolean>(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const playQueueTimeRef = useRef<number>(0);
  const mutedRef = useRef<boolean>(false);
  mutedRef.current = muted;
  const onNavigateRef = useRef(onNavigatePdfPage);
  onNavigateRef.current = onNavigatePdfPage;

  useEffect(() => {
    const stream = mediaStreamRef.current;
    if (stream) {
      const tracks =
        typeof stream.getAudioTracks === 'function'
          ? stream.getAudioTracks()
          : typeof stream.getTracks === 'function'
            ? stream.getTracks()
            : [];
      tracks.forEach((track) => {
        track.enabled = !muted;
      });
    }
    if (muted) {
      recognitionStoppedByUserRef.current = true;
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore already-stopped recognition
      }
      setListening(false);
    }
  }, [muted]);

  const stopPlayback = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped source
      }
    }
    activeSourcesRef.current.clear();
    playQueueTimeRef.current = 0;
    setSpeaking(false);
  }, []);

  const releaseMicrophoneTracks = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  const cleanupMedia = useCallback(() => {
    if (connectTimerRef.current) {
      clearTimeout(connectTimerRef.current);
      connectTimerRef.current = null;
    }
    stopPlayback();
    recognitionStoppedByUserRef.current = true;
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore already-stopped recognition
    }
    recognitionRef.current = null;
    releaseMicrophoneTracks();

    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx) {
      ctx.close().catch(() => undefined);
    }

    if (wsRef.current) {
      try {
        wsRef.current.close(1000, 'client_cleanup');
      } catch {
        // Ignore close error
      }
      wsRef.current = null;
    }
    setListening(false);
  }, [releaseMicrophoneTracks, stopPlayback]);

  useEffect(() => {
    return () => {
      cleanupMedia();
    };
  }, [cleanupMedia]);

  const speakBrowserFrench = useCallback((text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'fr-FR';
    utter.rate = 1.02;
    utter.onstart = () => setSpeaking(true);
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utter);
  }, []);

  const playPcm24kBase64 = useCallback((b64: string, sampleRate = 24000) => {
    if (typeof window === 'undefined') return;
    const win = window as WindowWithMedia;
    const AudioCtor = window.AudioContext || win.webkitAudioContext;
    if (!AudioCtor) return;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtor({ sampleRate });
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => undefined);
    }
    const raw = atob(b64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const int16 = new Int16Array(bytes.buffer);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768;

    const audioBuffer = ctx.createBuffer(1, float32.length, sampleRate);
    audioBuffer.copyToChannel(float32, 0);
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);
    activeSourcesRef.current.add(source);
    const startAt = Math.max(ctx.currentTime, playQueueTimeRef.current);
    source.start(startAt);
    playQueueTimeRef.current = startAt + audioBuffer.duration;
    setSpeaking(true);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (ctx.currentTime >= playQueueTimeRef.current - 0.05) {
        setSpeaking(false);
      }
    };
  }, []);

  const attachSilentMicMonitor = useCallback((stream: MediaStream) => {
    const tracks =
      typeof stream.getAudioTracks === 'function'
        ? stream.getAudioTracks()
        : typeof stream.getTracks === 'function'
          ? stream.getTracks()
          : [];
    tracks.forEach((track) => {
      track.enabled = !mutedRef.current;
    });
    mediaStreamRef.current = stream;
    if (typeof window === 'undefined') return;
    const win = window as WindowWithMedia;
    const AudioCtor = window.AudioContext || win.webkitAudioContext;
    if (!AudioCtor) return;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtor({ sampleRate: 24000 });
    }
    const ctx = audioCtxRef.current;
    const source = ctx.createMediaStreamSource(stream);
    const zeroGain = ctx.createGain();
    zeroGain.gain.value = 0;
    source.connect(zeroGain);
    zeroGain.connect(ctx.destination);
  }, []);

  const startCall = useCallback(async () => {
    setError(null);
    setCallState('connecting');
    try {
      const created = await apiFetch<CreatedLiveSession>('/live-voice/sessions', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          course_id: courseId || null,
          resource_ids: resourceId ? [resourceId] : [],
          tutor_mode: mode,
          support_only: supportOnly,
        }),
      });
      if (!created.ws_ticket) {
        throw new Error('Ticket WebSocket manquant : connexion vocale refusée.');
      }

      setLiveSessionId(created.session_id);
      setProviderLabel(created.provider);
      setIsSimulated(Boolean(created.is_simulated));

      const wsUrl = toSafeWebSocketUrl(API_BASE, created.ws_path);
      // Ticket is transmitted ONLY via WebSocket subprotocol, never in URL query strings
      const ws = new WebSocket(wsUrl, [`ticket.${created.ws_ticket}`]);
      wsRef.current = ws;

      connectTimerRef.current = setTimeout(() => {
        if (ws.readyState === WebSocket.CONNECTING) {
          setError('Délai de connexion WebSocket dépassé (9 s). Veuillez réessayer.');
          ws.close(4008, 'connect_timeout');
          setCallState('ended');
        }
      }, CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
        if (connectTimerRef.current) {
          clearTimeout(connectTimerRef.current);
          connectTimerRef.current = null;
        }
        setCallState('connected');
        setTranscript([
          {
            id: `sys-${Date.now()}`,
            speaker: 'system',
            text: created.is_simulated
              ? 'Appel live démarré en mode vocal navigateur + RAG ancré.'
              : `Appel live connecté sur ${created.provider} (PCM 16 kHz / 24 kHz + bascule auto).`,
          },
        ]);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as {
            type?: string;
            text?: string;
            replacement?: string;
            reason?: string;
            detail?: string;
            message?: string;
            page?: number;
            page_number?: number;
            is_simulated?: boolean;
            data_b64?: string;
            sample_rate_hz?: number;
            citations?: CitationItem[];
          };
          if (msg.type === 'interrupted') {
            stopPlayback();
          } else if (msg.type === 'retract') {
            stopPlayback();
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
              window.speechSynthesis.cancel();
            }
            const replacement =
              msg.replacement ||
              msg.text ||
              'Cette réponse vocale a été retirée par le contrôle de sécurité pédagogique.';
            setTranscript((prev) => {
              const lastAgentOffset = [...prev]
                .reverse()
                .findIndex((line) => line.speaker === 'agent');
              if (lastAgentOffset === -1) {
                return [
                  ...prev,
                  { id: `a-retract-${Date.now()}`, speaker: 'agent', text: replacement },
                ];
              }
              const targetIdx = prev.length - 1 - lastAgentOffset;
              return prev.map((line, idx) =>
                idx === targetIdx ? { ...line, text: replacement } : line
              );
            });
            setLiveCitations([]);
            if (msg.reason || msg.detail) {
              setError(msg.reason || msg.detail || null);
            }
          } else if (msg.type === 'session_expired') {
            stopPlayback();
            setError(
              msg.detail ||
                msg.message ||
                msg.text ||
                'Session vocale expirée. Veuillez relancer un appel vocal.'
            );
            cleanupMedia();
            setCallState('ended');
          } else if (msg.type === 'error') {
            stopPlayback();
            setError(
              msg.detail ||
                msg.message ||
                msg.text ||
                'Une erreur est survenue pendant la session vocale.'
            );
          } else if (msg.type === 'nav_page' || msg.type === 'point_pdf_page') {
            const target = msg.page ?? msg.page_number;
            if (typeof target === 'number' && target >= 1) {
              onNavigateRef.current?.(target);
            }
          } else if (msg.type === 'input_transcription' && msg.text) {
            setTranscript((prev) => [
              ...prev,
              { id: `u-${Date.now()}`, speaker: 'user', text: msg.text || '' },
            ]);
          } else if (msg.type === 'output_transcription' && msg.text) {
            const cmdPage = extractPdfPageCommand(msg.text);
            if (cmdPage !== null) {
              onNavigateRef.current?.(cmdPage);
            }
            setTranscript((prev) => [
              ...prev,
              { id: `a-${Date.now()}`, speaker: 'agent', text: msg.text || '' },
            ]);
            if (msg.is_simulated || created.is_simulated) {
              speakBrowserFrench(msg.text);
            }
          } else if (msg.type === 'audio_pcm_out' && msg.data_b64) {
            playPcm24kBase64(msg.data_b64, msg.sample_rate_hz || 24000);
          } else if (msg.type === 'citations' && Array.isArray(msg.citations)) {
            setLiveCitations(msg.citations);
            const firstPage = msg.citations.find((c) => typeof c.page_number === 'number' && c.page_number > 0)?.page_number;
            if (typeof firstPage === 'number') {
              onNavigateRef.current?.(firstPage);
            }
          }
        } catch {
          // Ignore malformed WS frame
        }
      };

      ws.onerror = () => {
        setError('Connexion WebSocket interrompue. Relancez l’appel ou utilisez la saisie texte.');
      };

      ws.onclose = () => {
        if (connectTimerRef.current) {
          clearTimeout(connectTimerRef.current);
          connectTimerRef.current = null;
        }
        setCallState((prev) => (prev === 'idle' ? 'idle' : 'ended'));
      };
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Impossible de démarrer l'appel live.");
      setCallState('idle');
    }
  }, [cleanupMedia, courseId, mode, playPcm24kBase64, resourceId, session.access_token, session.user.active_org_id, speakBrowserFrench, stopPlayback, supportOnly]);

  const sendTranscriptTurn = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      stopPlayback();
      try {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'transcript_turn', text: clean, mode }));
          return;
        }
        if (!liveSessionId) {
          setError("Aucune session vocale active : démarrez d'abord l'appel.");
          return;
        }
        const res = await apiFetch<{ agent_spoken_text: string; citations?: CitationItem[] }>(
          `/live-voice/sessions/${liveSessionId}/turn`,
          {
            method: 'POST',
            token: session.access_token,
            orgId: session.user.active_org_id,
            body: JSON.stringify({ transcript: clean, mode }),
          }
        );
        const cmdPage = extractPdfPageCommand(res.agent_spoken_text);
        if (cmdPage !== null) {
          onNavigateRef.current?.(cmdPage);
        }
        setTranscript((prev) => [
          ...prev,
          { id: `u-${Date.now()}`, speaker: 'user', text: clean },
          { id: `a-${Date.now() + 1}`, speaker: 'agent', text: res.agent_spoken_text },
        ]);
        setLiveCitations(res.citations || []);
        speakBrowserFrench(res.agent_spoken_text);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Erreur lors de l'envoi vocal.");
      }
    },
    [liveSessionId, mode, session.access_token, session.user.active_org_id, speakBrowserFrench, stopPlayback]
  );

  const startBrowserVoiceListening = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (mutedRef.current) {
      setMuted(false);
    }
    const win = window as WindowWithMedia;
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setError("La reconnaissance vocale navigateur n'est pas disponible : utilisez la saisie directe.");
      return;
    }
    // Release raw MediaStream first so Windows Chromium microphone does not deadlock SpeechRecognition
    releaseMicrophoneTracks();
    stopPlayback();
    recognitionStoppedByUserRef.current = false;

    const launchRecognition = () => {
      const rec = new SR();
      rec.lang = 'fr-FR';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onstart = () => setListening(true);
      rec.onend = () => setListening(false);
      rec.onerror = (evt) => {
        setListening(false);
        const errCode = evt?.error || '';
        if (
          !recognitionStoppedByUserRef.current &&
          RETRYABLE_SPEECH_ERRORS.has(errCode) &&
          recognitionRetriesRef.current < MAX_RECOGNITION_RETRIES
        ) {
          recognitionRetriesRef.current += 1;
          setTimeout(() => {
            if (!recognitionStoppedByUserRef.current) launchRecognition();
          }, 350 * recognitionRetriesRef.current);
        }
      };
      rec.onresult = (event) => {
        recognitionRetriesRef.current = 0;
        const spoken = event.results?.[0]?.[0]?.transcript;
        if (spoken) {
          void sendTranscriptTurn(spoken);
        }
      };
      recognitionRef.current = rec;
      rec.start();
    };

    launchRecognition();
  }, [releaseMicrophoneTracks, sendTranscriptTurn, stopPlayback]);

  const setMode = useCallback((nextMode: LiveTutorMode) => {
    setModeState(nextMode);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'set_mode', mode: nextMode }));
    }
  }, []);

  const handleInterrupt = useCallback(() => {
    stopPlayback();
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'interrupt' }));
    }
  }, [stopPlayback]);

  const handleHangUp = useCallback(async () => {
    cleanupMedia();
    if (liveSessionId) {
      await apiFetch(`/live-voice/sessions/${liveSessionId}/end`, {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
      }).catch(() => undefined);
    }
    setCallState('ended');
  }, [cleanupMedia, liveSessionId, session.access_token, session.user.active_org_id]);

  return {
    callState,
    liveSessionId,
    providerLabel,
    isSimulated,
    mode,
    muted,
    listening,
    speaking,
    transcript,
    liveCitations,
    error,
    setMuted,
    setMode,
    startCall,
    sendTranscriptTurn,
    startBrowserVoiceListening,
    attachSilentMicMonitor,
    handleInterrupt,
    handleHangUp,
  };
}
