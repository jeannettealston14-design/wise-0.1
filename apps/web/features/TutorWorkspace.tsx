'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  Flag,
  HelpCircle,
  PhoneCall,
  Send,
  Sparkles,
  FileSearch,
  X,
} from 'lucide-react';
import { apiFetch, streamTutorMessage, type CitationItem, type UserSession } from '@/lib/api';
import { LiveVoiceCallModal } from '@/features/LiveVoiceCallModal';

interface TutorMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode_used?: string;
  decision?: string;
  evidence_score?: number;
  is_simulated?: boolean;
  provider?: string;
  warnings?: string[];
  citations: CitationItem[];
}

interface TutorWorkspaceProps {
  session: UserSession;
  courses: any[];
  resources: any[];
}

const TUTOR_MODES = [
  { id: 'explain', label: 'Explique-moi', desc: 'Explication progressive et structurée' },
  { id: 'guided_practice', label: 'Guide-moi', desc: 'Étapes et indices sans livrer la solution' },
  { id: 'socratic', label: 'Interroge-moi', desc: 'Une question socratique par tour' },
];

export function TutorWorkspace({ session, courses, resources }: TutorWorkspaceProps) {
  const [selectedCourseId, setSelectedCourseId] = useState<string>(courses[0]?.id || '');
  const [selectedResourceId, setSelectedResourceId] = useState<string>(resources[0]?.id || '');
  const [mode, setMode] = useState<string>('explain');
  const [supportOnly, setSupportOnly] = useState<boolean>(true);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<CitationItem | null>(null);
  const [flagFeedback, setFlagFeedback] = useState<string | null>(null);
  const [liveCallOpen, setLiveCallOpen] = useState<boolean>(false);

  const ensureConversation = async (): Promise<string> => {
    if (conversationId) return conversationId;
    const conv = await apiFetch<any>('/conversations', {
      method: 'POST',
      token: session.access_token,
      orgId: session.user.active_org_id,
      body: JSON.stringify({
        course_id: selectedCourseId || null,
        primary_resource_id: selectedResourceId || null,
        title: 'Tutorat sur support',
        tutor_mode: mode,
      }),
    });
    setConversationId(conv.id);
    return conv.id;
  };

  const sendPrompt = async (promptText: string, overrideMode?: string) => {
    const clean = promptText.trim();
    if (!clean || streaming) return;
    setError(null);
    setStreaming(true);

    const activeMode = overrideMode || mode;
    const tempUserId = `u-${Date.now()}`;
    const tempAssistantId = `a-${Date.now()}`;

    setMessages((prev) => [
      ...prev,
      { id: tempUserId, role: 'user', content: clean, citations: [] },
      { id: tempAssistantId, role: 'assistant', content: '', citations: [] },
    ]);
    setInput('');

    try {
      const cid = await ensureConversation();
      await streamTutorMessage(
        cid,
        {
          content: clean,
          mode: activeMode,
          course_id: selectedCourseId || null,
          resource_ids: selectedResourceId ? [selectedResourceId] : null,
          support_only: supportOnly,
        },
        session.access_token,
        {
          onMeta: (meta) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? {
                      ...m,
                      id: meta.assistant_message_id || m.id,
                      mode_used: meta.mode_used,
                      decision: meta.decision,
                      evidence_score: meta.evidence_score,
                      provider: meta.provider,
                      is_simulated: meta.is_simulated,
                    }
                  : m
              )
            );
          },
          onToken: (chunk) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId || m.role === 'assistant' && m === prev[prev.length - 1]
                  ? { ...m, content: m.content + chunk }
                  : m
              )
            );
          },
          onCitations: (payload) => {
            setMessages((prev) =>
              prev.map((m, idx) =>
                idx === prev.length - 1
                  ? { ...m, citations: payload.citations || [], warnings: payload.warnings || [] }
                  : m
              )
            );
          },
        }
      );
    } catch (err: any) {
      setError(err.message || "Erreur lors de l'appel au tuteur IA.");
      setMessages((prev) => prev.filter((m) => m.id !== tempAssistantId));
    } finally {
      setStreaming(false);
    }
  };

  const handleFlagCitation = async (cit: CitationItem) => {
    if (!cit.id) {
      setFlagFeedback('Citation signalée localement (enregistrez la session pour persister le signalement).');
      return;
    }
    try {
      const res = await apiFetch<any>(`/citations/${cit.id}/flag`, {
        method: 'POST',
        token: session.access_token,
        body: JSON.stringify({ reason: "Extrait jugé imprécis par l'utilisateur" }),
      });
      setFlagFeedback(
        `Citation signalée. ${res.alternatives?.length || 0} passage(s) alternatif(s) identifié(s) sur la même version.`
      );
    } catch (err: any) {
      setFlagFeedback(err.message || 'Impossible de signaler cette citation.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      {/* Main Conversation Column */}
      <section className="lg:col-span-2 flex flex-col rounded-2xl border border-slate-200 bg-white overflow-hidden min-h-[560px]">
        {/* Toolbar */}
        <div className="border-b border-slate-100 p-4 space-y-3 bg-slate-50/60">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {TUTOR_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`text-left rounded-xl border p-2.5 transition ${
                  mode === m.id
                    ? 'border-brand-600 bg-brand-50/70 text-brand-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                <p className="text-xs font-bold">{m.label}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">{m.desc}</p>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <select
              aria-label="Cours actif"
              value={selectedCourseId}
              onChange={(e) => setSelectedCourseId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">Tous mes supports autorisés</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  Cours : {c.title}
                </option>
              ))}
            </select>

            <select
              aria-label="Support prioritaire"
              value={selectedResourceId}
              onChange={(e) => setSelectedResourceId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">Tous les supports du cours</option>
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title} (v{r.version_no || 1})
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={supportOnly}
                onChange={(e) => setSupportOnly(e.target.checked)}
                className="rounded border-slate-300 text-brand-600"
              />
              Mode support uniquement
            </label>

            <button
              type="button"
              onClick={() => setLiveCallOpen(true)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold shadow-sm"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              Appel vocal live
            </button>
          </div>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 p-4 space-y-4 overflow-y-auto max-h-[420px]">
          {messages.length === 0 && (
            <div className="text-center py-12 space-y-2 text-slate-500">
              <Sparkles className="h-8 w-8 mx-auto text-brand-600/70" />
              <p className="font-medium text-ink">Posez une question sur votre support de cours</p>
              <p className="text-xs max-w-md mx-auto">
                Chaque explication est ancrée sur des <strong>SourceBlocks</strong> versionnés avec numéro de page et
                niveau de confiance vérifiable.
              </p>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-xl p-4 text-sm space-y-3 ${
                msg.role === 'user'
                  ? 'bg-brand-600 text-white ml-8'
                  : 'bg-slate-50 border border-slate-200 text-ink mr-4'
              }`}
            >
              <div className="whitespace-pre-wrap leading-relaxed">{msg.content || 'Génération en cours…'}</div>

              {msg.role === 'assistant' && msg.is_simulated && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1 inline-block">
                  Fournisseur simulé ({msg.provider}) — ajoutez OPENAI_API_KEY pour un LLM externe.
                </p>
              )}

              {msg.role === 'assistant' && msg.citations.length > 0 && (
                <div className="border-t border-slate-200 pt-3 space-y-2">
                  <p className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
                    <BookMarked className="h-3.5 w-3.5 text-brand-600" />
                    D&apos;après ton support ({msg.citations.length} preuve{msg.citations.length > 1 ? 's' : ''})
                    {typeof msg.evidence_score === 'number' && (
                      <span className="ml-auto font-normal text-slate-500">
                        Indice preuve : {Math.round(msg.evidence_score * 100)} %
                      </span>
                    )}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {msg.citations.map((cit, i) => (
                      <button
                        key={`${cit.source_block_id}-${i}`}
                        type="button"
                        onClick={() => {
                          setActiveCitation(cit);
                          setFlagFeedback(null);
                        }}
                        className="text-left rounded-lg border border-slate-200 bg-white hover:border-brand-600 p-2.5 transition"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-brand-700">
                          <span className="truncate">{cit.resource_title}</span>
                          <span className="shrink-0 rounded bg-brand-50 px-1.5 py-0.5 text-[10px]">
                            v{cit.version_no} · p.{cit.page_number || 1}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 line-clamp-2 mt-1">« {cit.quote_text} »</p>
                        {cit.uncertain_ocr_warning && (
                          <p className="text-[10px] text-amber-700 mt-1">⚠ OCR à confirmer</p>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {msg.role === 'assistant' && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => sendPrompt('Pose-moi une question courte sur ce passage pour vérifier ma compréhension.', 'socratic')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    Pose-moi une question
                  </button>
                  {mode === 'socratic' && (
                    <button
                      type="button"
                      onClick={() => sendPrompt('Explique-moi directement ce passage.', 'explain')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50"
                    >
                      Passer en explication directe
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {error && (
          <div className="mx-4 mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt(input);
          }}
          className="border-t border-slate-200 p-3 flex gap-2 bg-white"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Posez votre question sur le cours…"
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
            disabled={streaming}
          />
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">{streaming ? 'Streaming…' : 'Envoyer'}</span>
          </button>
        </form>
      </section>

      {/* Proof Reader Side Panel (Lecteur de preuves §9) */}
      <aside className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 className="text-sm font-bold text-ink flex items-center gap-2">
            <FileSearch className="h-4 w-4 text-brand-600" />
            Lecteur de preuves
          </h2>
          {activeCitation && (
            <button
              type="button"
              onClick={() => setActiveCitation(null)}
              aria-label="Fermer la preuve"
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {!activeCitation ? (
          <p className="text-xs text-slate-500 leading-relaxed">
            Cliquez sur une citation dans le bloc <strong>« D&apos;après ton support »</strong> pour inspecter la version
            immuable exacte, le numéro de page, le score de confiance d&apos;extraction et l&apos;extrait du{' '}
            <code className="font-mono">SourceBlock</code>.
          </p>
        ) : (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
              <p className="font-bold text-ink text-sm">{activeCitation.resource_title}</p>
              <p className="text-slate-600">
                Version immuable : <strong>v{activeCitation.version_no}</strong> · Page / diapositive :{' '}
                <strong>{activeCitation.page_number || 1}</strong>
              </p>
              <p className="text-slate-500 font-mono text-[11px] truncate">
                SourceBlock : {activeCitation.source_block_id}
              </p>
              <p className="text-slate-600">
                Confiance extraction :{' '}
                <strong>
                  {activeCitation.extraction_confidence != null
                    ? `${Math.round(activeCitation.extraction_confidence * 100)} %`
                    : 'Non évaluée'}
                </strong>
              </p>
            </div>

            <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3 text-slate-800 leading-relaxed">
              <p className="font-semibold text-amber-900 mb-1">Extrait surligné</p>
              <p>« {activeCitation.quote_text} »</p>
            </div>

            <button
              type="button"
              onClick={() => handleFlagCitation(activeCitation)}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 py-2 font-medium"
            >
              <Flag className="h-3.5 w-3.5" />
              Cette citation est incorrecte
            </button>

            {flagFeedback && (
              <p className="rounded-lg bg-slate-100 p-2.5 text-slate-700">{flagFeedback}</p>
            )}
          </div>
        )}
      </aside>

      {liveCallOpen && (
        <LiveVoiceCallModal
          session={session}
          courseId={selectedCourseId || undefined}
          resourceId={selectedResourceId || undefined}
          initialMode={mode}
          supportOnly={supportOnly}
          onClose={() => setLiveCallOpen(false)}
          onSelectCitation={(cit) => {
            setActiveCitation(cit);
            setFlagFeedback(null);
          }}
        />
      )}
    </div>
  );
}
