'use client';

import React, { useId, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSearch,
  Flag,
  HelpCircle,
  LayoutGrid,
  Paperclip,
  PhoneCall,
  Send,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { Alert, Badge, Button, Card, Input, Select } from '@/components/ui';
import { RichPedagogicalText } from '@/components/ui/RichPedagogicalText';
import { WiseOwlMascot, type OwlState } from '@/components/wise/WiseOwlMascot';
import {
  apiDownloadBlob,
  apiFetch,
  streamTutorMessage,
  type CitationItem,
  type UserSession,
} from '@/lib/api';
import type { CourseItem, ResourceItem } from '@/features/LibraryAndViewer';
import { LiveVoiceCallModal } from '@/features/live-voice';
import { LiveWhiteboardPanel } from '@/features/tutor/LiveWhiteboardPanel';
import { PdfStudyViewer } from '@/features/tutor/PdfStudyViewer';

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
  courses: CourseItem[];
  resources: ResourceItem[];
  onRefresh?: () => Promise<void>;
}

const TUTOR_MODES = [
  { id: 'explain', label: 'Explique-moi', desc: 'Explication progressive et structurée' },
  { id: 'guided_practice', label: 'Guide-moi', desc: 'Étapes et indices sans livrer la solution' },
  { id: 'socratic', label: 'Interroge-moi', desc: 'Une question socratique par tour' },
];

const QUICK_PROMPTS = [
  'Résumer les points clés',
  'Expliquer la formule étape par étape',
  'Créer 3 questions de révision',
  'Vérifier ma compréhension',
];

export function TutorWorkspace({ session, courses, resources, onRefresh }: TutorWorkspaceProps) {
  const [selectedCourseId, setSelectedCourseId] = useState<string>(courses[0]?.id || '');
  const [selectedResourceId, setSelectedResourceId] = useState<string>(resources[0]?.id || '');
  const [mode, setMode] = useState<string>('explain');
  const [supportOnly, setSupportOnly] = useState<boolean>(true);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<CitationItem | null>(null);
  const [flagFeedback, setFlagFeedback] = useState<string | null>(null);
  const [liveCallOpen, setLiveCallOpen] = useState<boolean>(false);
  const [whiteboardOpen, setWhiteboardOpen] = useState<boolean>(false);
  const [activePdfPage, setActivePdfPage] = useState<number>(1);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const supportOnlyId = useId();

  const owlState: OwlState = liveCallOpen
    ? 'listening'
    : streaming
    ? 'thinking'
    : activeCitation
    ? 'reading_pdf'
    : mode === 'guided_practice'
    ? 'guiding'
    : messages.length > 0
    ? 'explaining'
    : 'idle';

  const handleCopyMessage = async (msgId: string, content: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
      }
      setCopiedMessageId(msgId);
      window.setTimeout(() => {
        setCopiedMessageId((cur) => (cur === msgId ? null : cur));
      }, 1500);
    } catch {
      // Ignore clipboard permission denial
    }
  };

  const activeCourse = courses.find((c) => c.id === selectedCourseId) || courses[0];
  const activeResource = resources.find((r) => r.id === selectedResourceId) || resources[0];
  const activeSubject =
    (activeCourse as (CourseItem & { subject?: string }) | undefined)?.subject ||
    activeCourse?.title ||
    'SVT';

  const handleQuickUpload = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setUploadSuccess(null);
    setUploadingFile(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', file.name.replace(/\.[^.]+$/, ''));
      if (selectedCourseId) fd.append('course_id', selectedCourseId);
      fd.append('is_private', 'false');
      fd.append('authorized_declaration', 'true');
      fd.append('process_sync', 'true');
      fd.append('auto_publish', 'true');

      const res = await apiFetch<{ resource_id?: string; ingestion?: { blocks_count?: number } }>(
        '/resources/upload',
        {
          method: 'POST',
          token: session.access_token,
          orgId: session.user.active_org_id,
          body: fd,
        }
      );
      if (onRefresh) await onRefresh();
      if (res.resource_id) setSelectedResourceId(res.resource_id);
      setUploadSuccess(
        `Cours « ${file.name} » importé et indexé (${res.ingestion?.blocks_count || 0} blocs). Vous pouvez poser vos questions dessus maintenant !`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'import du cours.");
    } finally {
      setUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDownloadSelected = async () => {
    if (!selectedResourceId) return;
    try {
      const blob = await apiDownloadBlob(
        `/resources/${selectedResourceId}/download`,
        session.access_token,
        session.user.active_org_id
      );
      const chosen = resources.find((r) => r.id === selectedResourceId);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${chosen?.title || 'support-cours'}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de télécharger ce support.');
    }
  };

  const ensureConversation = async (): Promise<string> => {
    if (conversationId) return conversationId;
    const conv = await apiFetch<{ id: string }>('/conversations', {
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
                m.id === tempAssistantId || (m.role === 'assistant' && m === prev[prev.length - 1])
                  ? { ...m, content: m.content + chunk }
                  : m
              )
            );
          },
          onCitations: (payload) => {
            const firstCitPage = payload.citations?.find(
              (c) => typeof c.page_number === 'number' && c.page_number > 0
            )?.page_number;
            if (typeof firstCitPage === 'number') {
              setActivePdfPage(firstCitPage);
            }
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
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'appel au tuteur IA.");
      setMessages((prev) => prev.filter((m) => m.id !== tempAssistantId));
    } finally {
      setStreaming(false);
    }
  };

  const handleFlagCitation = async (cit: CitationItem) => {
    if (!cit.id) {
      setFlagFeedback(
        'Citation signalée localement (enregistrez la session pour persister le signalement).'
      );
      return;
    }
    try {
      const res = await apiFetch<{ alternatives?: unknown[] }>(`/citations/${cit.id}/flag`, {
        method: 'POST',
        token: session.access_token,
        body: JSON.stringify({ reason: "Extrait jugé imprécis par l'utilisateur" }),
      });
      setFlagFeedback(
        `Citation signalée. ${res.alternatives?.length || 0} passage(s) alternatif(s) identifié(s) sur la même version.`
      );
    } catch (err: unknown) {
      setFlagFeedback(
        err instanceof Error ? err.message : 'Impossible de signaler cette citation.'
      );
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      {/* Main Conversation Column */}
      <Card
        as="section"
        padding="none"
        className="lg:col-span-2 flex flex-col overflow-hidden min-h-[560px]"
      >
        {/* Toolbar */}
        <div className="border-b border-[var(--wise-b1)] p-4 space-y-3 bg-[var(--wise-s2)]">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" role="group" aria-label="Mode pédagogique">
            {TUTOR_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                aria-pressed={mode === m.id}
                className={`text-left rounded-[var(--wise-r-control)] border p-2.5 transition-colors ${
                  mode === m.id
                    ? 'border-[var(--wise-accent)] bg-[var(--wise-accent-subtle)] text-[var(--wise-t1)]'
                    : 'border-[var(--wise-b2)] bg-[var(--wise-s1)] text-[var(--wise-t1)] hover:border-[var(--wise-accent)]'
                }`}
              >
                <p className="text-xs font-bold">{m.label}</p>
                <p className="text-[11px] text-[var(--wise-t3)] mt-0.5">{m.desc}</p>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <Select
              label="Cours actif"
              srOnlyLabel
              value={selectedCourseId}
              onChange={(e) => setSelectedCourseId(e.target.value)}
              className="py-1.5 text-xs"
            >
              <option value="">Tous mes supports autorisés</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  Cours : {c.title}
                </option>
              ))}
            </Select>

            <Select
              label="Support prioritaire"
              srOnlyLabel
              value={selectedResourceId}
              onChange={(e) => setSelectedResourceId(e.target.value)}
              className="py-1.5 text-xs"
            >
              <option value="">Tous les supports du cours</option>
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title} (v{r.version_no || 1})
                </option>
              ))}
            </Select>

            <label
              htmlFor={supportOnlyId}
              className="inline-flex items-center gap-1.5 font-medium text-ink cursor-pointer"
            >
              <input
                id={supportOnlyId}
                type="checkbox"
                checked={supportOnly}
                onChange={(e) => setSupportOnly(e.target.checked)}
                className="rounded border-slate-300 text-brand-600"
              />
              Mode support uniquement
            </label>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                aria-label="Sélectionner un fichier de cours à importer"
                accept=".pdf,.docx,.pptx,.xlsx,.txt,.md,.png,.jpg,.jpeg,.webp,.wav,.mp3,.ogg,.flac,.m4a,.mp4,.webm,.mkv,.mov"
                onChange={(e) => handleQuickUpload(e.target.files?.[0] || null)}
                className="hidden"
              />
              <Button
                type="button"
                size="sm"
                isLoading={uploadingFile}
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
                {uploadingFile ? 'Import en cours…' : 'Importer un cours'}
              </Button>
              {selectedResourceId && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadSelected}
                  title="Télécharger le support sélectionné"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Télécharger
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setWhiteboardOpen(true)}
                className="min-h-[44px]"
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                Tableau Live
              </Button>
              <Button
                type="button"
                variant="success"
                size="sm"
                onClick={() => setLiveCallOpen(true)}
                className="min-h-[44px]"
              >
                <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                Appel vocal live
              </Button>
              {messages.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={streaming}
                  onClick={() => {
                    setMessages([]);
                    setConversationId(null);
                    setActiveCitation(null);
                    setError(null);
                  }}
                  title="Nouvelle conversation"
                  aria-label="Nouvelle conversation"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>

          {uploadSuccess && (
            <Alert variant="success" icon={<CheckCircle2 className="h-4 w-4" />} className="text-xs py-2">
              {uploadSuccess}
            </Alert>
          )}
        </div>

        {/* Messages Feed */}
        <div
          role="log"
          aria-live="polite"
          aria-atomic="false"
          aria-label="Fil de conversation du tuteur"
          className="flex-1 p-4 space-y-4 overflow-y-auto max-h-[420px]"
        >
          {messages.length === 0 && (
            <div className="text-center py-8 space-y-4 text-[var(--wise-t3)]">
              <div className="flex justify-center">
                <WiseOwlMascot state={owlState} size={56} />
              </div>
              <div className="space-y-1">
                <p className="font-semibold text-[var(--wise-t1)]">
                  Posez une question sur votre support de cours
                </p>
                <p className="text-xs max-w-[56ch] mx-auto">
                  Chaque explication est ancrée sur des <strong>SourceBlocks</strong> versionnés avec numéro de page et
                  niveau de confiance vérifiable.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={streaming}
                    onClick={() => {
                      setInput(prompt);
                      void sendPrompt(prompt);
                    }}
                    className="min-h-[36px] rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] px-3 py-1.5 text-xs font-medium text-[var(--wise-t1)] hover:border-[var(--wise-accent)] hover:bg-[var(--wise-accent-subtle)] transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-[var(--wise-r-inner)] p-4 text-sm space-y-3 ${
                msg.role === 'user'
                  ? 'bg-[var(--wise-accent)] text-[var(--wise-on-accent)] ml-8'
                  : 'bg-[var(--wise-s2)] border border-[var(--wise-b2)] text-[var(--wise-t1)] mr-4 max-w-[65ch]'
              }`}
            >
              {msg.role === 'assistant' ? (
                <RichPedagogicalText content={msg.content || 'Génération en cours…'} />
              ) : (
                <div className="whitespace-pre-wrap leading-relaxed">{msg.content || 'Génération en cours…'}</div>
              )}

              {msg.role === 'assistant' && msg.is_simulated && (
                <Badge variant="warning">
                  Fournisseur simulé ({msg.provider}) — ajoutez OPENAI_API_KEY pour un LLM externe.
                </Badge>
              )}

              {msg.role === 'assistant' && msg.citations.length > 0 && (
                <div className="border-t border-subtle pt-3 space-y-2">
                  <p className="text-xs font-semibold text-[var(--wise-t2)] flex items-center gap-1.5">
                    <BookMarked className="h-3.5 w-3.5 text-[var(--wise-accent-text)]" aria-hidden="true" />
                    D&apos;après ton support ({msg.citations.length} preuve{msg.citations.length > 1 ? 's' : ''})
                    {typeof msg.evidence_score === 'number' && (
                      <span className="ml-auto font-normal text-[var(--wise-t3)] tabular-nums">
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
                          setActivePdfPage(cit.page_number || 1);
                          setFlagFeedback(null);
                        }}
                        className="text-left rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] hover:border-[var(--wise-accent)] p-2.5 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--wise-accent-text)]">
                          <span className="truncate">{cit.resource_title}</span>
                          <Badge variant="brand" className="shrink-0 text-[10px] px-1.5 py-0.5 tabular-nums">
                            v{cit.version_no} · p.{cit.page_number || 1}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted line-clamp-2 mt-1">« {cit.quote_text} »</p>
                        {cit.uncertain_ocr_warning && (
                          <p className="text-[10px] text-amber-700 dark:text-amber-300 mt-1">⚠ OCR à confirmer</p>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {msg.role === 'assistant' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopyMessage(msg.id, msg.content)}
                    aria-label="Copier la réponse"
                  >
                    {copiedMessageId === msg.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[var(--wise-success)]" aria-hidden="true" />
                        Copié
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copier
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      sendPrompt(
                        'Pose-moi une question courte sur ce passage pour vérifier ma compréhension.',
                        'socratic'
                      )
                    }
                  >
                    <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Pose-moi une question
                  </Button>
                  {mode === 'socratic' && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => sendPrompt('Explique-moi directement ce passage.', 'explain')}
                    >
                      Passer en explication directe
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {error && (
          <div className="mx-4 mb-2">
            <Alert variant="danger" icon={<AlertCircle className="h-4 w-4" />} className="text-xs py-2">
              {error}
            </Alert>
          </div>
        )}

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt(input);
          }}
          className="wise-liquid-glass border-t border-[var(--wise-b2)] p-3 flex items-center gap-2"
        >
          <Button
            type="button"
            variant="outline"
            size="icon"
            disabled={uploadingFile}
            onClick={() => fileInputRef.current?.click()}
            title="Joindre / importer un support de cours (PDF, Word, Excel, PowerPoint, image, audio, vidéo)"
            aria-label="Importer un support de cours"
          >
            <Paperclip className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Input
            id="tutor-prompt-input"
            label="Votre question sur le cours"
            srOnlyLabel
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Posez votre question sur le cours…"
            wrapperClassName="flex-1"
            className="rounded-xl"
            disabled={streaming}
          />
          <Button
            type="submit"
            disabled={streaming || !input.trim()}
            aria-label={streaming ? 'Streaming en cours' : 'Envoyer la question'}
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">{streaming ? 'Streaming…' : 'Envoyer'}</span>
          </Button>
        </form>
      </Card>

      {/* Proof Reader Side Panel (Lecteur de preuves §9) */}
      <Card as="aside" aria-label="Lecteur de preuves" padding="sm" className="space-y-4">
        <div className="flex items-center justify-between border-b border-[var(--wise-b1)] pb-3">
          <h2 className="text-sm font-bold text-[var(--wise-t1)] flex items-center gap-2">
            {activeCitation ? (
              <WiseOwlMascot state="reading_pdf" size={24} interactive={false} />
            ) : (
              <FileSearch className="h-4 w-4 text-[var(--wise-accent-text)]" aria-hidden="true" />
            )}
            Lecteur de preuves
          </h2>
          {activeCitation && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setActiveCitation(null)}
              aria-label="Fermer la preuve"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>

        {!activeCitation ? (
          <p className="text-xs text-muted leading-relaxed">
            Cliquez sur une citation dans le bloc <strong>« D&apos;après ton support »</strong> pour inspecter la version
            immuable exacte, le numéro de page, le score de confiance d&apos;extraction et l&apos;extrait du{' '}
            <code className="font-mono">SourceBlock</code>.
          </p>
        ) : (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl bg-surface border border-subtle p-3 space-y-1">
              <p className="font-bold text-ink text-sm">{activeCitation.resource_title}</p>
              <p className="text-muted">
                Version immuable : <strong>v{activeCitation.version_no}</strong> · Page / diapositive :{' '}
                <strong>{activeCitation.page_number || 1}</strong>
              </p>
              <p className="text-muted font-mono text-[11px] truncate">
                SourceBlock : {activeCitation.source_block_id}
              </p>
              <p className="text-muted">
                Confiance extraction :{' '}
                <strong>
                  {activeCitation.extraction_confidence != null
                    ? `${Math.round(activeCitation.extraction_confidence * 100)} %`
                    : 'Non évaluée'}
                </strong>
              </p>
            </div>

            <Alert variant="warning" title="Extrait surligné" className="text-xs">
              « {activeCitation.quote_text} »
            </Alert>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleFlagCitation(activeCitation)}
              className="w-full border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/50"
            >
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
              Cette citation est incorrecte
            </Button>

            {flagFeedback && (
              <p className="rounded-lg bg-surface p-2.5 text-ink border border-subtle">{flagFeedback}</p>
            )}
          </div>
        )}

        {(activeResource || activeCitation) && (
          <PdfStudyViewer
            documentTitle={activeCitation?.resource_title || activeResource?.title || 'Support de cours'}
            totalPages={Math.max(12, activePdfPage)}
            activePage={activePdfPage}
            pageExcerpt={activeCitation?.quote_text}
            onPageChange={setActivePdfPage}
          />
        )}
      </Card>

      <LiveWhiteboardPanel
        open={whiteboardOpen}
        subject={activeSubject}
        courseTitle={activeCourse?.title || 'Cours actif'}
        onClose={() => setWhiteboardOpen(false)}
      />

      {liveCallOpen && (
        <LiveVoiceCallModal
          session={session}
          courseId={selectedCourseId || undefined}
          resourceId={selectedResourceId || undefined}
          initialMode={mode === 'guided_practice' || mode === 'socratic' ? mode : 'explain'}
          supportOnly={supportOnly}
          onClose={() => setLiveCallOpen(false)}
          onNavigatePdfPage={(page) => setActivePdfPage(page)}
          onSelectCitation={(cit) => {
            setActiveCitation(cit);
            setActivePdfPage(cit.page_number || 1);
            setFlagFeedback(null);
          }}
        />
      )}
    </div>
  );
}
