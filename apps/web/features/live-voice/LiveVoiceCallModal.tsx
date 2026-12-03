'use client';

import React, { useState } from 'react';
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
import { Alert, BlurIconSwap, Button, ElasticScrollArea, Input, Modal } from '@/components/ui';
import { WiseOwlMascot } from '@/components/wise/WiseOwlMascot';
import type { CitationItem, UserSession } from '@/lib/api';
import {
  useLiveVoiceSession,
  type LiveTutorMode,
} from './useLiveVoiceSession';

export interface LiveVoiceCallModalProps {
  open?: boolean;
  session: UserSession;
  courseId?: string;
  resourceId?: string;
  initialMode?: LiveTutorMode;
  supportOnly?: boolean;
  onClose: () => void;
  onSelectCitation?: (cit: CitationItem) => void;
  onNavigatePdfPage?: (page: number) => void;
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
  onNavigatePdfPage,
}: LiveVoiceCallModalProps) {
  const [manualInput, setManualInput] = useState('');
  const {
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
    handleInterrupt,
    handleHangUp,
  } = useLiveVoiceSession({
    session,
    courseId,
    resourceId,
    initialMode,
    supportOnly,
    onNavigatePdfPage,
  });

  const handleCloseModal = () => {
    void handleHangUp();
    onClose();
  };

  const customHeader = (
    <div className="flex items-center justify-between px-5 py-4 bg-[var(--wise-s2)] text-[var(--wise-t1)] border-b border-[var(--wise-b2)]">
      <div className="flex items-center gap-3">
        <div
          className={`h-9 w-9 rounded-full flex items-center justify-center ${
            callState === 'connected'
              ? 'bg-[var(--wise-success)] text-[var(--wise-s0)]'
              : 'bg-[var(--wise-accent)] text-[var(--wise-on-accent)]'
          }`}
        >
          <Radio className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-sm font-bold">Appel Vocal Live — Tuteur Pédagogique (F-025)</h2>
          <p className="text-xs text-[var(--wise-t2)]">
            {callState === 'connected'
              ? `Actif · ${providerLabel}${isSimulated ? ' (mode vocal navigateur + RAG)' : ' (Gemini Live Failover)'}`
              : 'Interaction vocale bidirectionnelle ancrée sur vos supports'}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={handleCloseModal}
        aria-label="Fermer l'appel vocal live"
        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-[var(--wise-t1)] hover:bg-[var(--wise-s3)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--wise-accent-text)]"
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
      <div className="px-5 py-3 bg-surface border-b border-subtle flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Mode pédagogique vocal">
          <span className="font-semibold text-muted">Mode vocal :</span>
          {(['explain', 'guided_practice', 'socratic'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className={`min-h-[44px] rounded-lg px-3 py-2 font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--wise-accent-text)] ${
                mode === m
                  ? 'bg-[var(--wise-accent)] text-[var(--wise-on-accent)]'
                  : 'bg-elevated border border-subtle text-ink hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {m === 'explain' ? 'Explique-moi' : m === 'guided_practice' ? 'Guide-moi' : 'Interroge-moi'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2" aria-live="polite">
          {speaking && (
            <span className="inline-flex items-center gap-1 text-[var(--wise-success-text)] font-semibold">
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> Tuteur en train de parler
            </span>
          )}
          {listening && (
            <span className="inline-flex items-center gap-1 text-[var(--wise-danger-text)] font-semibold">
              <Mic className="h-3.5 w-3.5" aria-hidden="true" /> Écoute micro…
            </span>
          )}
        </div>
      </div>

      <ElasticScrollArea className="flex-1 p-5" innerClassName="space-y-4">
        <div className="flex items-center justify-center rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] dark:bg-[var(--wise-s2)] py-3 px-4 gap-3 wise-elevation-card">
          <WiseOwlMascot
            state={speaking ? 'explaining' : listening ? 'listening' : 'idle'}
            size={56}
          />
          <div className="min-w-0 text-left">
            <p className="text-xs font-semibold text-[var(--wise-t1)]">
              {speaking
                ? 'Le compagnon WISE explique à voix haute…'
                : listening
                  ? 'À l’écoute…'
                  : 'Compagnon vocal prêt'}
            </p>
            <p className="text-[11px] text-[var(--wise-t3)]">
              Réponses vocales ancrées sur vos documents et citations en direct.
            </p>
          </div>
        </div>

        {error && (
          <Alert variant="danger" className="text-xs">
            {error}
          </Alert>
        )}

        {transcript.length === 0 ? (
          <div className="text-center py-6 space-y-2 text-[var(--wise-t3)]">
            <p className="text-sm font-semibold text-[var(--wise-t1)]">Prêt à lancer un appel vocal en direct</p>
            <p className="text-xs max-w-md mx-auto">
              Posez vos questions à voix haute : l&apos;agent interroge vos supports versionnés, répond
              oralement et synchronise les pages du document en direct.
            </p>
          </div>
        ) : (
          <ul className="space-y-3 list-none p-0 m-0" aria-live="polite" aria-label="Transcription vocale en direct">
            {transcript.map((line) => (
              <li
                key={line.id}
                className={`rounded-xl px-4 py-2.5 text-sm ${
                  line.speaker === 'user'
                    ? 'ml-10 bg-[var(--wise-accent)] text-[var(--wise-on-accent)]'
                    : line.speaker === 'system'
                      ? 'bg-[var(--wise-s2)] text-[var(--wise-t2)] border border-[var(--wise-b1)] text-xs text-center'
                      : 'mr-10 bg-[var(--wise-s1)] border border-[var(--wise-b2)] text-[var(--wise-t1)]'
                }`}
              >
                {line.text}
              </li>
            ))}
          </ul>
        )}

        {liveCitations.length > 0 && (
          <div className="rounded-xl border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--wise-t1)]">
              <BookMarked className="h-4 w-4 text-[var(--wise-accent-text)]" aria-hidden="true" />
              Preuves affichées en direct ({liveCitations.length})
            </div>
            <div className="space-y-1.5">
              {liveCitations.map((c, idx) => (
                <button
                  key={`${c.source_block_id}-${idx}`}
                  type="button"
                  onClick={() => {
                    onSelectCitation?.(c);
                    if (typeof c.page_number === 'number' && c.page_number > 0) {
                      onNavigatePdfPage?.(c.page_number);
                    }
                  }}
                  className="w-full min-h-[44px] text-left rounded-lg bg-[var(--wise-s1)] px-3 py-2 text-xs border border-[var(--wise-b2)] hover:border-[var(--wise-accent)] transition-colors"
                >
                  <span className="font-semibold text-[var(--wise-accent-text)]">
                    {c.resource_title} (v{c.version_no}
                    {c.page_number ? ` · p.${c.page_number}` : ''})
                  </span>
                  <p className="text-[var(--wise-t3)] line-clamp-2 mt-0.5">{c.quote_text}</p>
                </button>
              ))}
            </div>
          </div>
        )}
      </ElasticScrollArea>

      <div className="border-t border-subtle bg-surface p-4 space-y-3">
        {liveSessionId !== null && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendTranscriptTurn(manualInput);
              setManualInput('');
            }}
            className="flex gap-2"
          >
            <Input
              aria-label="Saisir un tour vocal manuellement"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="Ou saisissez une question pour la session vocale..."
              wrapperClassName="flex-1"
            />
            <Button type="submit" size="sm" aria-label="Envoyer le tour vocal" className="min-h-[44px] min-w-[44px]">
              <Send className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {callState === 'idle' || callState === 'ended' ? (
              <Button
                type="button"
                variant="success"
                onClick={() => void startCall()}
                className="min-h-[44px]"
              >
                <Phone className="h-4 w-4" aria-hidden="true" />
                {callState === 'ended' ? 'Relancer appel' : 'Démarrer appel vocal'}
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  onClick={startBrowserVoiceListening}
                  className="min-h-[44px]"
                >
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  Parler (Micro)
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  motionFreq="high"
                  onClick={() => setMuted((v) => !v)}
                  aria-pressed={muted}
                  aria-label={muted ? 'Réactiver le micro' : 'Couper le micro'}
                  className="min-h-[44px]"
                >
                  <BlurIconSwap
                    activeKey={muted ? 'muted' : 'active'}
                    items={{
                      muted: <MicOff className="h-4 w-4" aria-hidden="true" />,
                      active: <Mic className="h-4 w-4" aria-hidden="true" />,
                    }}
                  />
                  <span>{muted ? 'Muet' : 'Micro actif'}</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleInterrupt}
                  className="min-h-[44px]"
                >
                  <Square className="h-4 w-4" aria-hidden="true" />
                  Interrompre
                </Button>
              </>
            )}
          </div>

          <Button
            type="button"
            variant="danger"
            onClick={handleCloseModal}
            className="min-h-[44px]"
          >
            <PhoneOff className="h-4 w-4" aria-hidden="true" />
            Raccrocher
          </Button>
        </div>
      </div>
    </Modal>
  );
}
