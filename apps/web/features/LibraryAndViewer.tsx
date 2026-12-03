'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  FolderOpen,
  Layers,
  UploadCloud,
} from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  ScrollReveal,
  Select,
  SpotlightCard,
  ToneTab,
  getWiseToneByIndex,
  type WiseTone,
} from '@/components/ui';
import { apiDownloadBlob, apiFetch, type UserSession } from '@/lib/api';
import {
  SYNC_UPLOAD_THRESHOLD_BYTES,
  pollIngestionJobUntilSettled,
  validateUploadFileSize,
  type UploadResourceResponse,
} from '@/lib/upload';

export interface CourseItem {
  id: string;
  title: string;
}

export interface ResourceItem {
  id: string;
  title: string;
  resource_type: string;
  course_id?: string | null;
  version_no?: number;
  processing_status: string;
  extraction_confidence_avg?: number | null;
  current_version_id?: string | null;
}

const IMAGE_RESOURCE_TYPES = new Set(['png', 'jpg', 'jpeg', 'webp', 'image']);
const MEDIA_RESOURCE_TYPES = new Set(['wav', 'mp3', 'ogg', 'flac', 'm4a', 'mp4', 'webm', 'mkv', 'mov', 'audio', 'video']);
const OFFICE_RESOURCE_TYPES = new Set(['docx', 'pptx', 'xlsx', 'txt', 'md', 'csv']);

function getResourceTone(resourceType: string): WiseTone {
  const norm = resourceType.toLowerCase();
  if (norm === 'pdf') return 'rose';
  if (IMAGE_RESOURCE_TYPES.has(norm)) return 'yellow';
  if (MEDIA_RESOURCE_TYPES.has(norm)) return 'orange';
  if (OFFICE_RESOURCE_TYPES.has(norm)) return 'sky';
  return 'cream';
}

function matchesLibraryFolder(r: ResourceItem, folder: string): boolean {
  if (folder === 'all') return true;
  if (folder.startsWith('course:')) {
    return r.course_id === folder.slice('course:'.length);
  }
  const norm = r.resource_type.toLowerCase();
  if (folder === 'pdf') return norm === 'pdf';
  if (folder === 'image') return IMAGE_RESOURCE_TYPES.has(norm);
  if (folder === 'media') return MEDIA_RESOURCE_TYPES.has(norm);
  if (folder === 'office') return OFFICE_RESOURCE_TYPES.has(norm);
  return true;
}

interface ExtractionReport {
  version_no: number;
  extractor: string;
  pages?: unknown[];
  warnings?: Array<{ message: string }>;
}

interface SourceBlockItem {
  id: string;
  ordinal: number;
  block_type: string;
  page_number?: number | null;
  text_content?: string | null;
  extraction_confidence?: number | null;
  locator?: {
    sheet?: string;
    row?: number;
    timecode?: string;
    speaker_label?: string;
  };
}

interface LibraryProps {
  session: UserSession;
  courses: CourseItem[];
  resources: ResourceItem[];
  onRefresh: () => Promise<void>;
}

export function LibraryAndViewer({ session, courses, resources, onRefresh }: LibraryProps) {
  const isLearner = session.user.platform_role === 'learner';
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [courseId, setCourseId] = useState(isLearner ? '' : courses[0]?.id || '');
  const [isPrivate, setIsPrivate] = useState(isLearner);
  const [authorized, setAuthorized] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [selectedReport, setSelectedReport] = useState<ExtractionReport | null>(null);
  const [selectedBlocks, setSelectedBlocks] = useState<SourceBlockItem[]>([]);
  const [activeFolder, setActiveFolder] = useState<string>('all');

  const visibleResources = resources.filter((r) => matchesLibraryFolder(r, activeFolder));

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fileInputId = useId();
  const authCheckboxId = useId();
  const privateCheckboxId = useId();

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setError(null);
    setMessage(null);

    const sizeError = validateUploadFileSize(file);
    if (sizeError) {
      setError(sizeError);
      return;
    }

    const useSync = file.size <= SYNC_UPLOAD_THRESHOLD_BYTES;
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (title) fd.append('title', title);
      if (courseId) fd.append('course_id', courseId);
      fd.append('is_private', String(isPrivate));
      fd.append('authorized_declaration', String(authorized));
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
          setMessage(`Support reçu (${sizeMb} Mo) — indexation en arrière-plan en cours…`);
        }
        const pollRes = await pollIngestionJobUntilSettled(res.job_id, {
          token: session.access_token,
          orgId: session.user.active_org_id,
          isCancelled: () => !isMountedRef.current,
          onProgress: (pct) => {
            if (isMountedRef.current) {
              setMessage(`Support reçu (${sizeMb} Mo) — indexation en arrière-plan (${pct} %)…`);
            }
          },
        });
        if (pollRes.status === 'cancelled') return;
      }

      const personalNote = res.saved_to_personal_library
        ? ' Enregistré dans votre bibliothèque personnelle.'
        : '';
      const blocksLabel =
        res.ingestion?.blocks_count != null
          ? `, ${res.ingestion.blocks_count} SourceBlocks créés`
          : '';
      if (isMountedRef.current) {
        setMessage(`Support importé et indexé (v${res.version_no ?? 1}${blocksLabel}).${personalNote}`);
        setFile(null);
        setTitle('');
      }
      await onRefresh();
    } catch (err: unknown) {
      if (isMountedRef.current) {
        setError(err instanceof Error ? err.message : "Erreur lors de l'import.");
      }
    } finally {
      if (isMountedRef.current) {
        setUploading(false);
      }
    }
  };

  const inspectVersion = async (resourceId: string, versionId: string) => {
    setError(null);
    try {
      const [rep, blk] = await Promise.all([
        apiFetch<ExtractionReport>(`/resources/${resourceId}/versions/${versionId}/report`, {
          token: session.access_token,
          orgId: session.user.active_org_id,
        }),
        apiFetch<{ blocks?: SourceBlockItem[] }>(
          `/resources/${resourceId}/versions/${versionId}/blocks`,
          {
            token: session.access_token,
            orgId: session.user.active_org_id,
          }
        ),
      ]);
      setSelectedReport(rep);
      setSelectedBlocks(blk.blocks || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Impossible de charger le rapport d'extraction.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Upload Card */}
      <Card>
        <form onSubmit={handleUpload} className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="wise-display-title text-base font-bold text-[var(--wise-t1)] flex items-center gap-2">
                <UploadCloud className="h-5 w-5 text-[var(--wise-accent-text)]" aria-hidden="true" />
                Importer un support de cours multimodal
              </h2>
              <p className="text-xs text-[var(--wise-t3)] mt-0.5">
                Formats autorisés : PDF (≤ 1 000 p. / 200 Mo), Word DOCX, PowerPoint PPTX, Excel XLSX, TXT/Markdown/CSV (≤ 200 Mo), images PNG/JPEG/WebP (≤ 50 Mo), audio WAV/MP3/OGG/M4A (≤ 200 Mo) et vidéo MP4/WebM/MKV (≤ 200 Mo).
              </p>
            </div>
          </div>

          {error && (
            <Alert variant="danger" className="text-xs">
              {error}
            </Alert>
          )}
          {message && (
            <Alert variant="success" icon={<CheckCircle2 className="h-4 w-4" />} className="text-xs">
              {message}
            </Alert>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <Input
              label="Titre du support"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex. Chapitre 3 — Photosynthèse"
            />
            <Select
              label="Associer à un cours"
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
            >
              <option value="">Espace personnel</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
            <div>
              <label
                htmlFor={fileInputId}
                className="block text-xs font-semibold uppercase tracking-wide text-[var(--wise-t3)] mb-1"
              >
                Fichier à importer
              </label>
              <input
                id={fileInputId}
                type="file"
                accept=".pdf,.docx,.pptx,.xlsx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp,.wav,.mp3,.ogg,.flac,.m4a,.mp4,.webm,.mkv,.mov"
                required
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="w-full text-sm text-[var(--wise-t1)] file:mr-3 file:rounded-[var(--wise-r-control)] file:border file:border-[var(--wise-tile-sky-border)] file:bg-[var(--wise-tile-sky-bg)] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[var(--wise-tile-sky-ink)]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap gap-4 text-xs text-[var(--wise-t2)]">
              <label htmlFor={authCheckboxId} className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  id={authCheckboxId}
                  type="checkbox"
                  checked={authorized}
                  onChange={(e) => setAuthorized(e.target.checked)}
                />
                Je confirme être autorisé à importer ce support (§12.4)
              </label>
              <label htmlFor={privateCheckboxId} className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  id={privateCheckboxId}
                  type="checkbox"
                  checked={isPrivate}
                  onChange={(e) => setIsPrivate(e.target.checked)}
                />
                Support strictement privé
              </label>
            </div>
            <Button type="submit" isLoading={uploading} disabled={!file}>
              {uploading ? 'Analyse & indexation…' : 'Importer et indexer'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Dossiers & Catégories de supports (Palette 8 tons homogènes + Spotlight) */}
      <ScrollReveal delayMs={40}>
        <SpotlightCard className="wise-squircle">
          <Card variant="elevated" className="relative z-10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="wise-display-title text-sm font-bold text-[var(--wise-t1)] flex items-center gap-2">
              <FolderOpen className="h-4 w-4 text-[var(--wise-accent-text)]" aria-hidden="true" />
              Dossiers &amp; Classement visuel
            </h3>
            <span className="text-xs text-[var(--wise-t3)] tabular-nums">
              {visibleResources.length} / {resources.length} affiché(s)
            </span>
          </div>
          <div
            role="group"
            aria-label="Dossiers et catégories de supports"
            className="flex flex-wrap items-center gap-2"
          >
            {(
              [
                { id: 'all', label: 'Tous les dossiers', tone: 'cream' },
                { id: 'pdf', label: 'PDF', tone: 'rose' },
                { id: 'office', label: 'Bureautique', tone: 'sky' },
                { id: 'media', label: 'Audio & Vidéo', tone: 'orange' },
                { id: 'image', label: 'Images', tone: 'yellow' },
              ] as ReadonlyArray<{ id: string; label: string; tone: WiseTone }>
            ).map((folderTab) => {
              const isActive = activeFolder === folderTab.id;
              return (
                <ToneTab
                  key={folderTab.id}
                  variant="pill"
                  tone={folderTab.tone}
                  active={isActive}
                  aria-pressed={isActive}
                  onClick={() => setActiveFolder(folderTab.id)}
                >
                  {folderTab.label}
                </ToneTab>
              );
            })}
            {courses.map((c, idx) => {
              const folderKey = `course:${c.id}`;
              const isActive = activeFolder === folderKey;
              return (
                <ToneTab
                  key={folderKey}
                  variant="pill"
                  tone={getWiseToneByIndex(idx + 1)}
                  active={isActive}
                  aria-pressed={isActive}
                  icon={<FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => {
                    setActiveFolder(folderKey);
                    setCourseId(c.id);
                  }}
                >
                  {c.title}
                </ToneTab>
              );
            })}
          </div>
        </Card>
        </SpotlightCard>
      </ScrollReveal>

      {/* Resource Library */}
      <ScrollReveal delayMs={60} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="space-y-3">
          <h3 className="wise-display-title text-sm font-bold text-[var(--wise-t1)] flex items-center gap-2">
            <Layers className="h-4 w-4 text-[var(--wise-accent-text)]" aria-hidden="true" />
            Bibliothèque de supports ({visibleResources.length})
          </h3>
          {visibleResources.length === 0 ? (
            <p className="text-xs text-[var(--wise-t3)]">
              {resources.length === 0
                ? 'Aucun support importé pour le moment.'
                : 'Aucun support dans ce dossier. Sélectionnez « Tous les dossiers » pour tout afficher.'}
            </p>
          ) : (
            <div className="divide-y divide-[var(--wise-b1)]">
              {visibleResources.map((r) => (
                <div key={r.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-[var(--wise-t1)] truncate">{r.title}</p>
                    <p className="text-xs text-[var(--wise-t3)] flex flex-wrap items-center gap-1.5">
                      <span
                        data-wise-tone={getResourceTone(r.resource_type)}
                        className="inline-flex items-center rounded-[var(--wise-r-pill)] px-2 py-0.5 text-[10px] font-bold bg-[var(--tone-bg)] text-[var(--tone-ink)] border border-[var(--tone-border)]"
                      >
                        {r.resource_type.toUpperCase()}
                      </span>
                      <span>v{r.version_no || 1} · Statut :</span>
                      <span className="font-medium text-[var(--wise-success)]">
                        {r.processing_status}
                      </span>
                      {r.extraction_confidence_avg != null && (
                        <span>· Confiance moy. : {Math.round(r.extraction_confidence_avg * 100)} %</span>
                      )}
                    </p>
                  </div>
                  {r.current_version_id && (
                    <div className="shrink-0 flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          try {
                            const blob = await apiDownloadBlob(
                              `/resources/${r.id}/download`,
                              session.access_token,
                              session.user.active_org_id
                            );
                            const url = window.URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = r.title || 'support';
                            document.body.appendChild(a);
                            a.click();
                            a.remove();
                            window.URL.revokeObjectURL(url);
                          } catch (err: unknown) {
                            setError(
                              err instanceof Error ? err.message : 'Impossible de télécharger ce support.'
                            );
                          }
                        }}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Télécharger
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => inspectVersion(r.id, r.current_version_id as string)}
                      >
                        Aperçu &amp; Blocs
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Extraction Report & SourceBlocks Inspector */}
        <Card className="space-y-3">
          <h3 className="wise-display-title text-sm font-bold text-[var(--wise-t1)] flex items-center gap-2">
            <FileText className="h-4 w-4 text-[var(--wise-accent-text)]" aria-hidden="true" />
            Rapport d&apos;extraction &amp; SourceBlocks
          </h3>
          {!selectedReport ? (
            <p className="text-xs text-[var(--wise-t3)]">
              Sélectionnez un support pour contrôler les pages extraites, les alertes OCR et les blocs canoniques.
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b1)] bg-[var(--wise-s2)] p-3 flex flex-wrap gap-3 text-[var(--wise-t2)]">
                <span>
                  Version : <strong>v{selectedReport.version_no}</strong>
                </span>
                <span>
                  Extracteur : <code className="font-mono">{selectedReport.extractor}</code>
                </span>
                <span>
                  Pages : <strong>{selectedReport.pages?.length || 0}</strong>
                </span>
              </div>

              {selectedReport.warnings && selectedReport.warnings.length > 0 && (
                <Alert
                  variant="warning"
                  icon={<AlertTriangle className="h-4 w-4" />}
                  title="Alertes d'extraction"
                  className="text-xs"
                >
                  {selectedReport.warnings.map((w, idx) => (
                    <p key={idx}>• {w.message}</p>
                  ))}
                </Alert>
              )}

              <div className="max-h-72 overflow-y-auto wise-win11-scroll space-y-2">
                {selectedBlocks.map((b) => (
                  <div key={b.id} className="rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] p-2.5 space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-[var(--wise-t3)]">
                      <span>
                        #{b.ordinal} · <strong>{b.block_type}</strong> ·{' '}
                        {b.locator?.sheet
                          ? `Feuille ${b.locator.sheet} (L${b.locator.row})`
                          : b.locator?.timecode
                          ? `Minutage ${b.locator.timecode}${b.locator.speaker_label ? ` · ${b.locator.speaker_label}` : ''}`
                          : `p.${b.page_number || 1}`}
                      </span>
                      <Badge
                        variant={
                          b.extraction_confidence == null || b.extraction_confidence < 0.7
                            ? 'danger'
                            : b.extraction_confidence < 0.85
                            ? 'warning'
                            : 'success'
                        }
                      >
                        {b.extraction_confidence != null
                          ? `Confiance ${Math.round(b.extraction_confidence * 100)} %`
                          : 'Non évaluée'}
                      </Badge>
                    </div>
                    <p className="text-[var(--wise-t1)] line-clamp-3">{b.text_content || '[Bloc vide / texte incertain]'}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </ScrollReveal>
    </div>
  );
}
