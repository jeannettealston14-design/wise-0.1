'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  BookText,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileSearch,
  Flag,
  Globe,
  HelpCircle,
  LayoutGrid,
  Paperclip,
  PhoneCall,
  Send,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  Alert,
  Badge,
  BlurIconSwap,
  Button,
  Card,
  ElasticScrollArea,
  Input,
  MaskReveal,
  Select,
  ToneTab,
  type WiseTone,
} from '@/components/ui';
import { RichPedagogicalText } from '@/components/ui/RichPedagogicalText';
import { WiseOwlMascot, type OwlState } from '@/components/wise/WiseOwlMascot';
import type { CourseItem, ResourceItem } from '@/features/LibraryAndViewer';
import { LiveVoiceCallModal } from '@/features/live-voice';
import { LiveWhiteboardPanel } from '@/features/tutor/LiveWhiteboardPanel';
import { PdfStudyViewer } from '@/features/tutor/PdfStudyViewer';
import type { StudySheetItem } from '@/hooks/useWorkspaceData';
import {
  apiDownloadBlob,
  apiFetch,
  streamTutorMessage,
  type CitationItem,
  type UserSession,
} from '@/lib/api';
import {
  SYNC_UPLOAD_THRESHOLD_BYTES,
  pollIngestionJobUntilSettled,
  validateUploadFileSize,
  type UploadResourceResponse,
} from '@/lib/upload';

export interface WebSourceItem {
  title: string;
  url: string;
  snippet: string;
}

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
  web_sources?: WebSourceItem[];
}

interface TutorSendJsonResponse {
  user_message_id?: string;
  assistant_message_id?: string;
  answer?: string;
  mode_used?: string;
  decision?: string;
  evidence_score?: number;
  provider?: string;
  is_simulated?: boolean;
  warnings?: string[];
  citations?: CitationItem[];
  web_sources?: WebSourceItem[];
}

export interface TutorWorkspaceProps {
  session: UserSession;
  courses: CourseItem[];
  resources: ResourceItem[];
  onRefresh?: () => Promise<void>;
  onCreateSheetFromTutor?: (topic: string, resourceId?: string) => void;
  onOpenStudySheets?: () => void;
}

const TUTOR_MODES: ReadonlyArray<{
  id: 'explain' | 'guided_practice' | 'socratic';
  label: string;
  desc: string;
  tone: WiseTone;
}> = [
  { id: 'explain', label: 'Explique-moi', desc: 'Explication progressive et structurée', tone: 'sky' },
  { id: 'guided_practice', label: 'Guide-moi', desc: 'Étapes et indices sans livrer la solution', tone: 'orange' },
  { id: 'socratic', label: 'Interroge-moi', desc: 'Une question socratique par tour', tone: 'lime' },
];

const QUICK_PROMPTS = [
  'Résumer les points clés',
  'Expliquer la formule étape par étape',
  'Créer 3 questions de révision',
  'Vérifier ma compréhension',
];

function toSafeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function TutorWorkspace({
  session,
  courses,
  resources,
  onRefresh,
  onCreateSheetFromTutor,
  onOpenStudySheets,
}: TutorWorkspaceProps) {
  const [selectedCourseId, setSelectedCourseId] = useState<string>(courses[0]?.id || '');
  const [selectedResourceId, setSelectedResourceId] = useState<string>(resources[0]?.id || '');
  const [mode, setMode] = useState<string>('explain');
  const [supportOnly, setSupportOnly] = useState<boolean>(true);
  const [allowWebSearch, setAllowWebSearch] = useState<boolean>(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [sheetNotice, setSheetNotice] = useState<string | null>(null);
  const [generatingSheetMsgId, setGeneratingSheetMsgId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<CitationItem | null>(null);
  const [flagFeedback, setFlagFeedback] = useState<string | null>(null);
  const [liveCallOpen, setLiveCallOpen] = useState<boolean>(false);
  const [whiteboardOpen, setWhiteboardOpen] = useState<boolean>(false);
  const [whiteboardTopic, setWhiteboardTopic] = useState<string>('');
  const [activePdfPage, setActivePdfPage] = useState<number>(1);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const userSelectedCourseRef = useRef(false);
  const userSelectedResourceRef = useRef(false);
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!userSelectedCourseRef.current && !selectedCourseId && courses[0]?.id) {
      setSelectedCourseId(courses[0].id);
    }
  }, [courses, selectedCourseId]);

  useEffect(() => {
    if (!userSelectedResourceRef.current && !selectedResourceId && resources[0]?.id) {
      setSelectedResourceId(resources[0].id);
    }
  }, [resources, selectedResourceId]);
  const supportOnlyId = useId();
  const webComplementId = useId();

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
  const activeCourseId = activeCourse?.id || selectedCourseId || undefined;
  const activeResource = resources.find((r) => r.id === selectedResourceId) || resources[0];
  const activeSubject =
    (activeCourse as (CourseItem & { subject?: string }) | undefined)?.subject ||
    activeCourse?.title ||
    'SVT';

  const deriveTopicForMessage = (msgIdx: number, msgContent: string): string => {
    for (let i = msgIdx - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'user' && messages[i].content.trim()) {
        return messages[i].content.trim().slice(0, 120);
      }
    }
    const firstLine = msgContent.replace(/^#+\s*/, '').split('\n')[0]?.trim();
    if (firstLine) return firstLine.slice(0, 120);
    return activeCourse?.title || activeSubject;
  };

  const handleQuickUpload = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setUploadSuccess(null);

    const sizeError = validateUploadFileSize(file);
    if (sizeError) {
      setError(sizeError);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const useSync = file.size <= SYNC_UPLOAD_THRESHOLD_BYTES;
    const isLearner = session.user.platform_role === 'learner';
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    setUploadingFile(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', file.name.replace(/\.[^.]+$/, ''));
      if (!isLearner && selectedCourseId) fd.append('course_id', selectedCourseId);
      fd.append('is_private', String(isLearner));
      fd.append('authorized_declaration', 'true');
      fd.append('process_sync', String(useSync));
      fd.append('auto_publish', 'true');

      const res = await apiFetch<UploadResourceResponse>('/resources/upload', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: fd,
      });

      if ((res.status === 'queued' || res.async_fallback) && res.job_id) {
        if (isMountedRef.current) {
          setUploadSuccess(
            `Cours « ${file.name} » reçu (${sizeMb} Mo) — indexation en arrière-plan en cours…`
          );
        }
        const pollRes = await pollIngestionJobUntilSettled(res.job_id, {
          token: session.access_token,
          orgId: session.user.active_org_id,
          isCancelled: () => !isMountedRef.current,
          onProgress: (pct) => {
            if (isMountedRef.current) {
              setUploadSuccess(
                `Cours « ${file.name} » (${sizeMb} Mo) — indexation en arrière-plan (${pct} %)…`
              );
            }
          },
        });
        if (pollRes.status === 'cancelled') return;
      }

      if (onRefresh) await onRefresh();
      if (isMountedRef.current) {
        if (res.resource_id) setSelectedResourceId(res.resource_id);
        const blocksInfo =
          res.ingestion?.blocks_count != null ? ` (${res.ingestion.blocks_count} blocs)` : '';
        setUploadSuccess(
          `Cours « ${file.name} » importé et indexé${blocksInfo}. Vous pouvez poser vos questions dessus maintenant !`
        );
      }
    } catch (err: unknown) {
      if (isMountedRef.current) {
        setError(err instanceof Error ? err.message : "Erreur lors de l'import du cours.");
      }
    } finally {
      if (isMountedRef.current) {
        setUploadingFile(false);
      }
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
    setSheetNotice(null);
    setStreaming(true);

    const activeMode = overrideMode || mode;
    const effectiveAllowWebSearch = !supportOnly && allowWebSearch;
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

      if (effectiveAllowWebSearch) {
        const res = await apiFetch<TutorSendJsonResponse>(`/conversations/${cid}/messages`, {
          method: 'POST',
          token: session.access_token,
          orgId: session.user.active_org_id,
          body: JSON.stringify({
            content: clean,
            mode: activeMode,
            course_id: selectedCourseId || null,
            resource_ids: selectedResourceId ? [selectedResourceId] : null,
            support_only: supportOnly,
            allow_web_search: true,
          }),
        });
        const firstCitPage = res.citations?.find(
          (c) => typeof c.page_number === 'number' && c.page_number > 0
        )?.page_number;
        if (typeof firstCitPage === 'number') {
          setActivePdfPage(firstCitPage);
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempAssistantId
              ? {
                  ...m,
                  id: res.assistant_message_id || m.id,
                  content: res.answer || '',
                  mode_used: res.mode_used,
                  decision: res.decision,
                  evidence_score: res.evidence_score,
                  provider: res.provider,
                  is_simulated: res.is_simulated,
                  warnings: res.warnings || [],
                  citations: res.citations || [],
                  web_sources: res.web_sources || [],
                }
              : m
          )
        );
      } else {
        const streamPayload: Parameters<typeof streamTutorMessage>[1] & {
          allow_web_search: boolean;
        } = {
          content: clean,
          mode: activeMode,
          course_id: selectedCourseId || null,
          resource_ids: selectedResourceId ? [selectedResourceId] : null,
          support_only: supportOnly,
          allow_web_search: false,
        };
        let currentAssistantId = tempAssistantId;
        await streamTutorMessage(
          cid,
          streamPayload,
          session.access_token,
          {
            onMeta: (meta) => {
              const nextId = meta.assistant_message_id || currentAssistantId;
              const prevId = currentAssistantId;
              currentAssistantId = nextId;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === prevId || m.id === tempAssistantId
                    ? {
                        ...m,
                        id: nextId,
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
                prev.map((m, idx) =>
                  m.id === currentAssistantId || (m.role === 'assistant' && idx === prev.length - 1)
                    ? { ...m, content: m.content + chunk }
                    : m
                )
              );
            },
            onCitations: (payload) => {
              const extendedPayload = payload as typeof payload & {
                web_sources?: WebSourceItem[];
              };
              const firstCitPage = payload.citations?.find(
                (c) => typeof c.page_number === 'number' && c.page_number > 0
              )?.page_number;
              if (typeof firstCitPage === 'number') {
                setActivePdfPage(firstCitPage);
              }
              setMessages((prev) =>
                prev.map((m, idx) =>
                  m.id === currentAssistantId || (m.role === 'assistant' && idx === prev.length - 1)
                    ? {
                        ...m,
                        citations: payload.citations || [],
                        warnings: payload.warnings || [],
                        web_sources: extendedPayload.web_sources || m.web_sources,
                      }
                    : m
                )
              );
            },
            onRetract: (payload) => {
              const replacement =
                payload.replacement ||
                payload.content ||
                payload.text ||
                'Cette réponse a été retirée par le contrôle de sécurité pédagogique.';
              const reason =
                payload.reason ||
                'Réponse rétractée : une vérification de sécurité ou de fiabilité a remplacé ce contenu.';
              setMessages((prev) =>
                prev.map((m, idx) =>
                  m.id === currentAssistantId || (m.role === 'assistant' && idx === prev.length - 1)
                    ? {
                        ...m,
                        content: replacement,
                        citations: [],
                        web_sources: [],
                      }
                    : m
                )
              );
              setActiveCitation(null);
              setError(reason);
            },
            onError: (payload) => {
              const errMsg =
                payload.detail ||
                payload.message ||
                'Une erreur est survenue lors de la génération de la réponse.';
              setError(errMsg);
              setMessages((prev) =>
                prev.filter((m) => !(m.id === currentAssistantId && !m.content))
              );
              setStreaming(false);
            },
          },
          session.user.active_org_id
        );
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'appel au tuteur IA.");
      setMessages((prev) => prev.filter((m) => m.id !== tempAssistantId));
    } finally {
      setStreaming(false);
    }
  };

  const handleGenerateSheetFromReply = async (msg: TutorMessage, msgIdx: number) => {
    if (generatingSheetMsgId) return;
    const derivedTopic = deriveTopicForMessage(msgIdx, msg.content);
    setGeneratingSheetMsgId(msg.id);
    setError(null);
    setSheetNotice(null);
    try {
      const raw = await apiFetch<StudySheetItem | { sheet?: StudySheetItem; item?: StudySheetItem }>(
        '/study-sheets/generate',
        {
          method: 'POST',
          token: session.access_token,
          orgId: session.user.active_org_id,
          body: JSON.stringify({
            course_id: selectedCourseId || null,
            resource_id: selectedResourceId || null,
            sheet_kind: 'revision_sheet',
            topic: derivedTopic,
          }),
        }
      );
      const created =
        ('sheet' in raw && raw.sheet) ||
        ('item' in raw && raw.item) ||
        (raw as StudySheetItem);
      setSheetNotice(
        `Fiche de révision générée : « ${created.title || derivedTopic} ».`
      );
      onCreateSheetFromTutor?.(derivedTopic, selectedResourceId || undefined);
      if (onRefresh) await onRefresh();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de générer une fiche depuis cette réponse.'
      );
    } finally {
      setGeneratingSheetMsgId(null);
    }
  };

  const handleOpenLiveDiagram = (msg: TutorMessage, msgIdx: number) => {
    const derivedTopic = deriveTopicForMessage(msgIdx, msg.content);
    setWhiteboardTopic(derivedTopic);
    setWhiteboardOpen(true);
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
              <ToneTab
                key={m.id}
                variant="card"
                tone={m.tone}
                active={mode === m.id}
                aria-pressed={mode === m.id}
                description={m.desc}
                onClick={() => setMode(m.id)}
              >
                {m.label}
              </ToneTab>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <Select
              label="Cours actif"
              srOnlyLabel
              value={selectedCourseId}
              onChange={(e) => {
                userSelectedCourseRef.current = true;
                setSelectedCourseId(e.target.value);
              }}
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
              onChange={(e) => {
                userSelectedResourceRef.current = true;
                setSelectedResourceId(e.target.value);
              }}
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
              className="min-h-[44px] inline-flex items-center gap-1.5 font-medium text-[var(--wise-t1)] cursor-pointer"
            >
              <input
                id={supportOnlyId}
                type="checkbox"
                checked={supportOnly}
                onChange={(e) => {
                  const next = e.target.checked;
                  setSupportOnly(next);
                  if (next) setAllowWebSearch(false);
                }}
                className="h-4 w-4 rounded border-[var(--wise-b2)] accent-[var(--wise-accent)]"
              />
              Mode support uniquement
            </label>

            <label
              htmlFor={webComplementId}
              className={`min-h-[44px] inline-flex items-center gap-1.5 font-medium ${
                supportOnly
                  ? 'text-[var(--wise-t4)] cursor-not-allowed'
                  : 'text-[var(--wise-t1)] cursor-pointer'
              }`}
            >
              <input
                id={webComplementId}
                type="checkbox"
                checked={!supportOnly && allowWebSearch}
                disabled={supportOnly}
                onChange={(e) => setAllowWebSearch(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--wise-b2)] accent-[var(--wise-accent)]"
              />
              Complément Web sourcé
            </label>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                aria-label="Sélectionner un fichier de cours à importer"
                accept=".pdf,.docx,.pptx,.xlsx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp,.wav,.mp3,.ogg,.flac,.m4a,.mp4,.webm,.mkv,.mov"
                onChange={(e) => handleQuickUpload(e.target.files?.[0] || null)}
                className="hidden"
              />
              <Button
                type="button"
                size="sm"
                isLoading={uploadingFile}
                onClick={() => fileInputRef.current?.click()}
                title="Importer un document (jusqu'à 200 Mo : PDF, DOCX, PPTX, XLSX, TXT/MD/CSV, audio, vidéo, image)"
                className="min-h-[44px]"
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
                  className="min-h-[44px]"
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
                    setSheetNotice(null);
                  }}
                  title="Nouvelle conversation"
                  aria-label="Nouvelle conversation"
                  className="min-h-[44px] min-w-[44px]"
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

          {sheetNotice && (
            <Alert
              variant="success"
              icon={<BookText className="h-4 w-4" />}
              className="text-xs py-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{sheetNotice}</span>
                {onOpenStudySheets ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={onOpenStudySheets}
                    className="min-h-[44px]"
                  >
                    Voir mes fiches
                  </Button>
                ) : null}
              </div>
            </Alert>
          )}
        </div>

        {/* Messages Feed */}
        <ElasticScrollArea
          role="log"
          aria-live="polite"
          aria-atomic="false"
          aria-label="Fil de conversation du tuteur"
          className="flex-1 p-4 max-h-[460px]"
          innerClassName="space-y-4"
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
                    data-motion-freq="high"
                    disabled={streaming}
                    onClick={() => {
                      setInput(prompt);
                      void sendPrompt(prompt);
                    }}
                    className="min-h-[44px] rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] px-3 py-1.5 text-xs font-medium text-[var(--wise-t1)] hover:border-[var(--wise-accent)] hover:bg-[var(--wise-accent-subtle)] transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, msgIdx) => (
            <MaskReveal
              key={msg.id}
              delayMs={0}
              className={`rounded-[var(--wise-r-inner)] p-4 text-sm space-y-3 ${
                msg.role === 'user'
                  ? 'bg-[var(--wise-accent)] text-[var(--wise-on-accent)] ml-8'
                  : 'wise-elevation-card text-[var(--wise-t1)] mr-4 max-w-[65ch]'
              }`}
            >
              {msg.role === 'assistant' ? (
                <RichPedagogicalText content={msg.content || 'Génération en cours…'} />
              ) : (
                <div className="whitespace-pre-wrap leading-relaxed">{msg.content || 'Génération en cours…'}</div>
              )}

              {msg.role === 'assistant' && msg.is_simulated && msg.provider === 'mock-pedagogical-v2' && (
                <Badge variant="warning">
                  Fournisseur simulé ({msg.provider}) — ajoutez GEMINI_API_KEY ou OPENAI_API_KEY pour un LLM externe.
                </Badge>
              )}

              {msg.role === 'assistant' && msg.warnings && msg.warnings.length > 0 && (
                <Alert variant="warning" className="text-xs py-2">
                  <ul className="list-disc pl-4 m-0 space-y-0.5">
                    {msg.warnings.map((w, wIdx) => (
                      <li key={`warn-${wIdx}`}>{w}</li>
                    ))}
                  </ul>
                </Alert>
              )}

              {msg.role === 'assistant' && msg.citations.length > 0 && (
                <div className="border-t border-[var(--wise-b1)] pt-3 space-y-2">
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
                        className="min-h-[44px] text-left rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] hover:border-[var(--wise-accent)] p-2.5 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--wise-accent-text)]">
                          <span className="truncate">{cit.resource_title}</span>
                          <Badge variant="brand" className="shrink-0 text-[10px] px-1.5 py-0.5 tabular-nums">
                            v{cit.version_no} · p.{cit.page_number || 1}
                          </Badge>
                        </div>
                        <p className="text-xs text-[var(--wise-t3)] line-clamp-2 mt-1">« {cit.quote_text} »</p>
                        {cit.uncertain_ocr_warning && (
                          <p className="text-[10px] text-[var(--wise-warning)] mt-1">⚠ OCR à confirmer</p>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Visually distinct Web Complements Card (never confused with course SourceBlocks) */}
              {msg.role === 'assistant' && msg.web_sources && msg.web_sources.length > 0 && (
                <section
                  aria-label="Compléments Web distincts du support"
                  className="rounded-[var(--wise-r-control)] border border-dashed border-[var(--wise-b3)] bg-[var(--wise-s1)] p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[var(--wise-t1)] flex items-center gap-1.5">
                      <Globe className="h-3.5 w-3.5 text-[var(--wise-warning)]" aria-hidden="true" />
                      Compléments Web (distincts du support)
                    </p>
                    <Badge variant="warning">Source externe</Badge>
                  </div>
                  <div className="space-y-2">
                    {msg.web_sources.map((src, idx) => {
                      const safeUrl = toSafeExternalUrl(src.url);
                      return (
                        <div
                          key={`${src.url}-${idx}`}
                          className="rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s2)] p-2.5 text-xs space-y-1"
                        >
                          {safeUrl ? (
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-[var(--wise-accent-text)] hover:underline"
                            >
                              <span>{src.title}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                            </a>
                          ) : (
                            <p className="font-semibold text-[var(--wise-t1)]">{src.title}</p>
                          )}
                          <p className="text-[var(--wise-t2)]">{src.snippet}</p>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {msg.role === 'assistant' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    motionFreq="medium"
                    confirmed={copiedMessageId === msg.id}
                    onClick={() => void handleCopyMessage(msg.id, msg.content)}
                    aria-label="Copier la réponse"
                    className="min-h-[44px]"
                  >
                    <BlurIconSwap
                      activeKey={copiedMessageId === msg.id ? 'copied' : 'copy'}
                      items={{
                        copied: <Check className="h-3.5 w-3.5 text-[var(--wise-success)]" aria-hidden="true" />,
                        copy: <Copy className="h-3.5 w-3.5" aria-hidden="true" />,
                      }}
                    />
                    <span>{copiedMessageId === msg.id ? 'Copié' : 'Copier'}</span>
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
                    className="min-h-[44px]"
                  >
                    <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Pose-moi une question
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={generatingSheetMsgId === msg.id}
                    isLoading={generatingSheetMsgId === msg.id}
                    onClick={() => void handleGenerateSheetFromReply(msg, msgIdx)}
                    className="min-h-[44px]"
                  >
                    <BookText className="h-3.5 w-3.5" aria-hidden="true" />
                    Générer une fiche
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenLiveDiagram(msg, msgIdx)}
                    className="min-h-[44px]"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                    Ouvrir en Schéma Live
                  </Button>
                  {mode === 'socratic' && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => sendPrompt('Explique-moi directement ce passage.', 'explain')}
                      className="min-h-[44px]"
                    >
                      Passer en explication directe
                    </Button>
                  )}
                </div>
              )}
            </MaskReveal>
          ))}
        </ElasticScrollArea>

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
            void sendPrompt(input);
          }}
          className="wise-liquid-glass border-t border-[var(--wise-b2)] p-3 flex items-center gap-2"
        >
          <Button
            type="button"
            variant="outline"
            size="icon"
            motionFreq="high"
            disabled={uploadingFile}
            onClick={() => fileInputRef.current?.click()}
            title="Joindre / importer un support de cours (PDF, Word, Excel, PowerPoint, image, audio, vidéo)"
            aria-label="Importer un support de cours"
            className="min-h-[44px] min-w-[44px]"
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
            className="min-h-[48px] px-5"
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
              className="min-h-[44px] min-w-[44px]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>

        {!activeCitation ? (
          <p className="text-xs text-[var(--wise-t3)] leading-relaxed">
            Cliquez sur une citation dans le bloc <strong>« D&apos;après ton support »</strong> pour inspecter la version
            immuable exacte, le numéro de page, le score de confiance d&apos;extraction et l&apos;extrait du{' '}
            <code className="font-mono">SourceBlock</code>.
          </p>
        ) : (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl bg-[var(--wise-s2)] border border-[var(--wise-b2)] p-3 space-y-1">
              <p className="font-bold text-[var(--wise-t1)] text-sm">{activeCitation.resource_title}</p>
              <p className="text-[var(--wise-t3)]">
                Version immuable : <strong>v{activeCitation.version_no}</strong> · Page / diapositive :{' '}
                <strong>{activeCitation.page_number || 1}</strong>
              </p>
              <p className="text-[var(--wise-t3)] font-mono text-[11px] truncate">
                SourceBlock : {activeCitation.source_block_id}
              </p>
              <p className="text-[var(--wise-t3)]">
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
              className="w-full min-h-[44px] border-[var(--wise-danger)] text-[var(--wise-danger)]"
            >
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
              Cette citation est incorrecte
            </Button>

            {flagFeedback && (
              <p className="rounded-lg bg-[var(--wise-s2)] p-2.5 text-[var(--wise-t1)] border border-[var(--wise-b2)]">
                {flagFeedback}
              </p>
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
        session={session}
        courseId={activeCourseId}
        initialTopic={whiteboardTopic}
        onFlashcardsCreated={() => {
          if (onRefresh) void onRefresh();
        }}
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
