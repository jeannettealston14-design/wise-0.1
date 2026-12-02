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
import { Alert, Button, Input, Modal } from '@/components/ui';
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
    <div className="flex items-center justify-between px-5 py-4 bg-brand-900 text-white">
      <div className="flex items-center gap-3">
        <div
          className={`h-9 w-9 rounded-full flex items-center justify-center ${
            callState === 'connected' ? 'bg-emerald-600' : 'bg-brand-600'
          }`}
        >
          <Radio className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-sm font-bold">Appel Vocal Live — Tuteur Pédagogique (F-025)</h2>
          <p className="text-xs text-slate-200">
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
        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-100 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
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
              className={`min-h-[44px] rounded-lg px-3 py-2 font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 ${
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
            <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-300 font-semibold">
              <Mic className="h-3.5 w-3.5" aria-hidden="true" /> Écoute micro…
            </span>
          )}
        </div>
      </div>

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
                    ? 'ml-10 bg-brand-600 text-white'
                    : line.speaker === 'system'
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs text-center'
                      : 'mr-10 bg-elevated border border-subtle text-ink'
                }`}
              >
                {line.text}
              </li>
            ))}
          </ul>
        )}

        {liveCitations.length > 0 && (
          <div className="rounded-xl border border-subtle bg-surface p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <BookMarked className="h-4 w-4 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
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
                  className="w-full min-h-[44px] text-left rounded-lg bg-elevated px-3 py-2 text-xs border border-subtle hover:border-brand-500 transition-colors"
                >
                  <span className="font-semibold text-brand-700 dark:text-indigo-300">
                    {c.resource_title} (v{c.version_no}
                    {c.page_number ? ` · p.${c.page_number}` : ''})
                  </span>
                  <p className="text-muted line-clamp-2 mt-0.5">{c.quote_text}</p>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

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
              className="flex-1"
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
                  onClick={() => setMuted((v) => !v)}
                  aria-pressed={muted}
                  aria-label={muted ? 'Réactiver le micro' : 'Couper le micro'}
                  className="min-h-[44px]"
                >
                  {muted ? (
                    <MicOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Mic className="h-4 w-4" aria-hidden="true" />
                  )}
                  {muted ? 'Muet' : 'Micro actif'}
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
