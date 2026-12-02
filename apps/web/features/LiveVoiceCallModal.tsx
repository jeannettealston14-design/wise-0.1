'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookMarked,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Radio,
  Send,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { Alert, Button, Input, Modal } from '@/components/ui';
import { API_BASE, apiFetch, type CitationItem, type UserSession } from '@/lib/api';

interface LiveVoiceCallModalProps {
  open?: boolean;
  session: UserSession;
  courseId?: string;
  resourceId?: string;
  initialMode?: string;
  supportOnly?: boolean;
  onClose: () => void;
  onSelectCitation?: (cit: CitationItem) => void;
}

interface LiveTranscriptLine {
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

interface LiveTurnHttpResponse {
  agent_spoken_text: string;
  citations?: CitationItem[];
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  onresult: ((event: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
  start: () => void;
  stop: () => void;
}

type WindowWithSpeech = Window & {
  SpeechRecognition?: new () => SpeechRecognitionInstance;
  webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  webkitAudioContext?: typeof AudioContext;
};

function toWebSocketUrl(httpBase: string, wsPath: string): string {
  const origin = httpBase.replace(/\/api\/v1\/?$/, '');
  const wsOrigin = origin.replace(/^http/, 'ws');
  return `${wsOrigin}${wsPath}`;
}

export function LiveVoiceCallModal({
  open = true,
  session,
  courseId,
  resourceId,
  initialMode = 'explain',
  supportOnly = true,
  onClose,
  onSelectCitation,
}: LiveVoiceCallModalProps) {
  const [callState, setCallState] = useState<'idle' | 'connecting' | 'connected' | 'ended'>('idle');
  const [liveSessionId, setLiveSessionId] = useState<string | null>(null);
  const [providerLabel, setProviderLabel] = useState<string>('');
  const [isSimulated, setIsSimulated] = useState<boolean>(true);
  const [mode, setMode] = useState<string>(initialMode);
  const [muted, setMuted] = useState<boolean>(false);
  const [listening, setListening] = useState<boolean>(false);
  const [speaking, setSpeaking] = useState<boolean>(false);
  const [transcript, setTranscript] = useState<LiveTranscriptLine[]>([]);
  const [liveCitations, setLiveCitations] = useState<CitationItem[]>([]);
  const [manualInput, setManualInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const playQueueTimeRef = useRef<number>(0);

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

  const speakBrowserFrench = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'fr-FR';
    utter.rate = 1.02;
    utter.onstart = () => setSpeaking(true);
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utter);
  };

  const playPcm24kBase64 = (b64: string, sampleRate = 24000) => {
    if (typeof window === 'undefined') return;
    const win = window as WindowWithSpeech;
    const AudioCtor = window.AudioContext || win.webkitAudioContext;
    if (!AudioCtor) return;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtor({ sampleRate });
    }
    const ctx = audioCtxRef.current;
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
      if (ctx.currentTime >= playQueueTimeRef.current - 0.05) setSpeaking(false);
    };
  };

  const cleanupMedia = useCallback(() => {
    stopPlayback();
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop error if recognition not active
    }
    recognitionRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    wsRef.current?.close();
    wsRef.current = null;
    setListening(false);
  }, [stopPlayback]);

  useEffect(() => {
    return () => {
      cleanupMedia();
    };
  }, [cleanupMedia]);

  const startCall = async () => {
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
        throw new Error("Ticket WebSocket manquant : connexion vocale impossible de manière sécurisée.");
      }
      setLiveSessionId(created.session_id);
      setProviderLabel(created.provider);
      setIsSimulated(Boolean(created.is_simulated));

      const wsUrl = toWebSocketUrl(API_BASE, created.ws_path);
      const ws = new WebSocket(wsUrl, [`ticket.${created.ws_ticket}`]);
      wsRef.current = ws;

      ws.onopen = () => {
        setCallState('connected');
        setTranscript([
          {
            id: `sys-${Date.now()}`,
            speaker: 'system',
            text: created.is_simulated
              ? 'Appel live démarré en mode vocal navigateur + RAG ancré (sans clé GEMINI_API_KEY). Parlez ou saisissez une question.'
              : `Appel live connecté sur ${created.provider} (PCM 16 kHz / 24 kHz + outils RAG NON_BLOCKING).`,
          },
        ]);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as {
            type?: string;
            text?: string;
            is_simulated?: boolean;
            data_b64?: string;
            sample_rate_hz?: number;
            citations?: CitationItem[];
          };
          if (msg.type === 'interrupted') {
            stopPlayback();
          } else if (msg.type === 'input_transcription' && msg.text) {
            setTranscript((prev) => [
              ...prev,
              { id: `u-${Date.now()}`, speaker: 'user', text: msg.text || '' },
            ]);
          } else if (msg.type === 'output_transcription' && msg.text) {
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
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        setError(
          "Connexion WebSocket interrompue. Utilisez le champ texte ci-dessous ou relancez l'appel."
        );
      };
      ws.onclose = () => {
        setCallState((prev) => (prev === 'idle' ? 'idle' : 'ended'));
      };
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Impossible de démarrer l'appel live.");
      setCallState('idle');
    }
  };

  const sendTranscriptTurn = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    stopPlayback();
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'transcript_turn', text: clean, mode }));
    } else if (liveSessionId) {
      apiFetch<LiveTurnHttpResponse>(`/live-voice/sessions/${liveSessionId}/turn`, {
        method: 'POST',
        token: session.access_token,
        body: JSON.stringify({ transcript: clean, mode }),
      })
        .then((res) => {
          setTranscript((prev) => [
            ...prev,
            { id: `u-${Date.now()}`, speaker: 'user', text: clean },
            { id: `a-${Date.now() + 1}`, speaker: 'agent', text: res.agent_spoken_text },
          ]);
          setLiveCitations(res.citations || []);
          speakBrowserFrench(res.agent_spoken_text);
        })
        .catch((err: unknown) => {
          setError(err instanceof Error ? err.message : "Erreur lors de l'envoi vocal.");
        });
    }
    setManualInput('');
  };

  const startBrowserVoiceListening = () => {
    if (typeof window === 'undefined') return;
    const win = window as WindowWithSpeech;
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setError(
        "La reconnaissance vocale navigateur n'est pas disponible sur ce navigateur : utilisez la saisie directe."
      );
      return;
    }
    stopPlayback();
    const rec = new SR();
    rec.lang = 'fr-FR';
    rec.interimResults = false;
    rec.continuous = false;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript;
      if (spoken) sendTranscriptTurn(spoken);
    };
    recognitionRef.current = rec;
    rec.start();
  };

  const handleInterrupt = () => {
    stopPlayback();
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'interrupt' }));
    }
  };

  const handleHangUp = useCallback(async () => {
    cleanupMedia();
    if (liveSessionId) {
      await apiFetch(`/live-voice/sessions/${liveSessionId}/end`, {
        method: 'POST',
        token: session.access_token,
      }).catch(() => {
        // Ignore cleanup errors
      });
    }
    setCallState('ended');
  }, [cleanupMedia, liveSessionId, session.access_token]);

  const handleCloseModal = () => {
    void handleHangUp();
    onClose();
  };

  const customHeader = (
    <div className="flex items-center justify-between px-5 py-4 bg-brand-900 text-white">
      <div className="flex items-center gap-3">
        <div
          className={`h-9 w-9 rounded-full flex items-center justify-center ${
            callState === 'connected' ? 'bg-emerald-600 animate-pulse' : 'bg-brand-600'
          }`}
        >
          <Radio className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-sm font-bold">Appel Vocal Live — Tuteur Pédagogique (F-025)</h2>
          <p className="text-xs text-indigo-200">
            {callState === 'connected'
              ? `Actif · ${providerLabel}${isSimulated ? ' (mode vocal navigateur + RAG)' : ' (Gemini 3.8 Live)'}`
              : 'Interaction vocale bidirectionnelle ancrée sur vos supports'}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={handleCloseModal}
        aria-label="Fermer l'appel live"
        className="rounded-lg p-1.5 text-indigo-200 hover:bg-white/10 hover:text-white"
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={handleCloseModal}
      title="Appel Vocal Live — Tuteur Pédagogique (F-025)"
      description="Interaction vocale bidirectionnelle ancrée sur vos supports"
      hideDefaultHeader
      header={customHeader}
    >
      {/* Mode & Status Bar */}
      <div className="px-5 py-3 bg-surface border-b border-subtle flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-muted">Mode vocal :</span>
          {(['explain', 'guided_practice', 'socratic'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                if (wsRef.current?.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({ type: 'set_mode', mode: m }));
                }
              }}
              aria-pressed={mode === m}
              className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                mode === m
                  ? 'bg-brand-600 text-white'
                  : 'bg-elevated border border-subtle text-ink hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {m === 'explain' ? 'Explique-moi' : m === 'guided_practice' ? 'Guide-moi' : 'Interroge-moi'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2" aria-live="polite">
          {speaking && (
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-semibold">
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> Tuteur en train de parler
            </span>
          )}
          {listening && (
            <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-semibold">
              <Mic className="h-3.5 w-3.5" aria-hidden="true" /> Écoute micro…
            </span>
          )}
        </div>
      </div>

      {/* Live Transcript + Real-time Source Citations */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {error && (
          <Alert variant="danger" className="text-xs">
            {error}
          </Alert>
        )}

        {transcript.length === 0 ? (
          <div className="text-center py-8 space-y-2 text-muted">
            <Phone className="h-9 w-9 mx-auto text-brand-600 dark:text-indigo-400" aria-hidden="true" />
            <p className="text-sm font-semibold text-ink">Prêt à lancer un appel vocal en direct</p>
            <p className="text-xs max-w-md mx-auto">
              Posez vos questions à voix haute : l&apos;agent interroge vos supports versionnés (PDF, Word, Excel,
              PowerPoint, images, audio/vidéo), répond oralement et affiche les preuves exactes en temps réel.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {transcript.map((line) => (
              <div
                key={line.id}
                className={`rounded-xl px-3.5 py-2.5 text-sm ${
                  line.speaker === 'user'
                    ? 'bg-brand-600 text-white ml-10'
                    : line.speaker === 'agent'
                    ? 'bg-slate-100 dark:bg-slate-800 text-ink mr-6'
                    : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 text-xs'
                }`}
              >
                {line.text}
              </div>
            ))}
          </div>
        )}

        {liveCitations.length > 0 && (
          <div className="rounded-xl border border-subtle bg-surface p-3 space-y-2">
            <p className="text-xs font-bold text-ink flex items-center gap-1.5">
              <BookMarked className="h-3.5 w-3.5 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
              Preuves citées en direct ({liveCitations.length})
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {liveCitations.map((c, idx) => (
                <button
                  key={`${c.source_block_id}-${idx}`}
                  type="button"
                  onClick={() => onSelectCitation?.(c)}
                  className="text-left rounded-lg border border-subtle bg-elevated p-2 text-xs hover:border-brand-600"
                >
                  <p className="font-semibold text-brand-700 dark:text-indigo-300 truncate">
                    {c.resource_title} (v{c.version_no} · p.{c.page_number || 1})
                  </p>
                  <p className="text-muted line-clamp-2 mt-0.5">« {c.quote_text} »</p>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Call Controls */}
      <div className="border-t border-subtle p-4 bg-elevated space-y-3">
        {liveSessionId !== null && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendTranscriptTurn(manualInput);
            }}
            className="flex gap-2 items-center"
          >
            <Input
              id="live-voice-manual-input"
              label="Question écrite pendant l'appel live"
              srOnlyLabel
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="Ou tapez une question pendant l'appel live…"
              wrapperClassName="flex-1"
              className="rounded-xl text-xs"
            />
            <Button
              type="submit"
              size="sm"
              disabled={!manualInput.trim()}
              aria-label="Envoyer la question"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3">
          {callState !== 'connected' ? (
            <Button
              type="button"
              variant="success"
              disabled={callState === 'connecting'}
              onClick={startCall}
              className="rounded-full px-6"
            >
              <Phone className="h-4 w-4" aria-hidden="true" />
              {callState === 'connecting' ? 'Connexion en cours…' : "Démarrer l'appel live"}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                onClick={startBrowserVoiceListening}
                disabled={muted || listening}
                className="rounded-full px-5"
              >
                <Mic className="h-4 w-4" aria-hidden="true" />
                {listening ? 'Écoute active…' : 'Parler maintenant'}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setMuted(!muted)}
                className="rounded-full text-xs"
              >
                {muted ? (
                  <MicOff className="h-4 w-4 text-red-600 dark:text-red-400" aria-hidden="true" />
                ) : (
                  <Mic className="h-4 w-4" aria-hidden="true" />
                )}
                {muted ? 'Micro coupé' : 'Couper micro'}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleInterrupt}
                className="rounded-full border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100 text-xs"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                Interrompre
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={() => void handleHangUp()}
                className="rounded-full px-5"
              >
                <PhoneOff className="h-4 w-4" aria-hidden="true" />
                Raccrocher
              </Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
