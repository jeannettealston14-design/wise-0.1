'use client';

import React, { useId, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileText, Layers, UploadCloud } from 'lucide-react';
import { Alert, Badge, Button, Card, Input, Select } from '@/components/ui';
import { apiDownloadBlob, apiFetch, type UserSession } from '@/lib/api';

export interface CourseItem {
  id: string;
  title: string;
}

export interface ResourceItem {
  id: string;
  title: string;
  resource_type: string;
  version_no?: number;
  processing_status: string;
  extraction_confidence_avg?: number | null;
  current_version_id?: string | null;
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
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [courseId, setCourseId] = useState(courses[0]?.id || '');
  const [isPrivate, setIsPrivate] = useState(false);
  const [authorized, setAuthorized] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [selectedReport, setSelectedReport] = useState<ExtractionReport | null>(null);
  const [selectedBlocks, setSelectedBlocks] = useState<SourceBlockItem[]>([]);

  const fileInputId = useId();
  const authCheckboxId = useId();
  const privateCheckboxId = useId();

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setError(null);
    setMessage(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (title) fd.append('title', title);
      if (courseId) fd.append('course_id', courseId);
      fd.append('is_private', String(isPrivate));
      fd.append('authorized_declaration', String(authorized));
      fd.append('process_sync', 'true');
      fd.append('auto_publish', 'true');

      const res = await apiFetch<{ version_no: number; ingestion?: { blocks_count?: number } }>(
        '/resources/upload',
        {
          method: 'POST',
          token: session.access_token,
          orgId: session.user.active_org_id,
          body: fd,
        }
      );
      setMessage(
        `Support importé et indexé (v${res.version_no}, ${res.ingestion?.blocks_count || 0} SourceBlocks créés).`
      );
      setFile(null);
      setTitle('');
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'import.");
    } finally {
      setUploading(false);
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
              <h2 className="text-base font-bold text-ink flex items-center gap-2">
                <UploadCloud className="h-5 w-5 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
                Importer un support de cours multimodal
              </h2>
              <p className="text-xs text-muted mt-0.5">
                Formats autorisés : PDF (≤ 100 p. / 25 Mo), Word DOCX, PowerPoint PPTX, Excel XLSX (≤ 30 Mo), TXT/Markdown, images PNG/JPEG/WebP (≤ 10 Mo), audio WAV/MP3/OGG/M4A (≤ 50 Mo) et vidéo MP4/WebM/MKV (≤ 200 Mo).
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
                className="block text-xs font-semibold uppercase tracking-wide text-muted mb-1"
              >
                Fichier à importer
              </label>
              <input
                id={fileInputId}
                type="file"
                accept=".pdf,.docx,.pptx,.xlsx,.txt,.md,.png,.jpg,.jpeg,.webp,.wav,.mp3,.ogg,.flac,.m4a,.mp4,.webm,.mkv,.mov"
                required
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="w-full text-sm text-ink file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-brand-700 dark:file:bg-indigo-950/70 dark:file:text-indigo-200"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap gap-4 text-xs text-muted">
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

      {/* Resource Library */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="space-y-3">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <Layers className="h-4 w-4 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
            Bibliothèque de supports ({resources.length})
          </h3>
          {resources.length === 0 ? (
            <p className="text-xs text-muted">Aucun support importé pour le moment.</p>
          ) : (
            <div className="divide-y divide-subtle">
              {resources.map((r) => (
                <div key={r.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">{r.title}</p>
                    <p className="text-xs text-muted">
                      {r.resource_type.toUpperCase()} · v{r.version_no || 1} · Statut :{' '}
                      <span className="font-medium text-emerald-700 dark:text-emerald-300">
                        {r.processing_status}
                      </span>
                      {r.extraction_confidence_avg != null && (
                        <> · Confiance moy. : {Math.round(r.extraction_confidence_avg * 100)} %</>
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
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <FileText className="h-4 w-4 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
            Rapport d&apos;extraction &amp; SourceBlocks
          </h3>
          {!selectedReport ? (
            <p className="text-xs text-muted">
              Sélectionnez un support pour contrôler les pages extraites, les alertes OCR et les blocs canoniques.
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="rounded-xl bg-surface p-3 flex flex-wrap gap-3">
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

              <div className="max-h-72 overflow-y-auto space-y-2">
                {selectedBlocks.map((b) => (
                  <div key={b.id} className="rounded-lg border border-subtle p-2.5 space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-muted">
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
                    <p className="text-ink line-clamp-3">{b.text_content || '[Bloc vide / texte incertain]'}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
