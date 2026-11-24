'use client';

import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, FileText, Layers, UploadCloud } from 'lucide-react';
import { apiFetch, type UserSession } from '@/lib/api';

interface LibraryProps {
  session: UserSession;
  courses: any[];
  resources: any[];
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

  const [selectedReport, setSelectedReport] = useState<any | null>(null);
  const [selectedBlocks, setSelectedBlocks] = useState<any[]>([]);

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

      const res = await apiFetch<any>('/resources/upload', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: fd,
      });
      setMessage(
        `Support importé et indexé (v${res.version_no}, ${res.ingestion?.blocks_count || 0} SourceBlocks créés).`
      );
      setFile(null);
      setTitle('');
      await onRefresh();
    } catch (err: any) {
      setError(err.message || "Erreur lors de l'import.");
    } finally {
      setUploading(false);
    }
  };

  const inspectVersion = async (resourceId: string, versionId: string) => {
    setError(null);
    try {
      const [rep, blk] = await Promise.all([
        apiFetch<any>(`/resources/${resourceId}/versions/${versionId}/report`, {
          token: session.access_token,
          orgId: session.user.active_org_id,
        }),
        apiFetch<any>(`/resources/${resourceId}/versions/${versionId}/blocks`, {
          token: session.access_token,
          orgId: session.user.active_org_id,
        }),
      ]);
      setSelectedReport(rep);
      setSelectedBlocks(blk.blocks || []);
    } catch (err: any) {
      setError(err.message || "Impossible de charger le rapport d'extraction.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Upload Card */}
      <form
        onSubmit={handleUpload}
        className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-ink flex items-center gap-2">
              <UploadCloud className="h-5 w-5 text-brand-600" />
              Importer un support de cours multimodal
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Formats autorisés : PDF (≤ 100 p. / 25 Mo), Word DOCX, PowerPoint PPTX, Excel XLSX (≤ 30 Mo), TXT/Markdown, images PNG/JPEG/WebP (≤ 10 Mo), audio WAV/MP3/OGG/M4A (≤ 50 Mo) et vidéo MP4/WebM/MKV (≤ 200 Mo).
            </p>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>
        )}
        {message && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Titre du cours (ex. Chapitre 3 — Photosynthèse)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            aria-label="Associer à un cours"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">Espace personnel</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <input
            type="file"
            accept=".pdf,.docx,.pptx,.xlsx,.txt,.md,.png,.jpg,.jpeg,.webp,.wav,.mp3,.ogg,.flac,.m4a,.mp4,.webm,.mkv,.mov"
            required
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-brand-700"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap gap-4 text-xs text-slate-600">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={authorized}
                onChange={(e) => setAuthorized(e.target.checked)}
              />
              Je confirme être autorisé à importer ce support (§12.4)
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
              />
              Support strictement privé
            </label>
          </div>
          <button
            type="submit"
            disabled={uploading || !file}
            className="rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50"
          >
            {uploading ? 'Analyse & indexation…' : 'Importer et indexer'}
          </button>
        </div>
      </form>

      {/* Resource Library */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <Layers className="h-4 w-4 text-brand-600" />
            Bibliothèque de supports ({resources.length})
          </h3>
          {resources.length === 0 ? (
            <p className="text-xs text-slate-500">Aucun support importé pour le moment.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {resources.map((r) => (
                <div key={r.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">{r.title}</p>
                    <p className="text-xs text-slate-500">
                      {r.resource_type.toUpperCase()} · v{r.version_no || 1} · Statut :{' '}
                      <span className="font-medium text-emerald-700">{r.processing_status}</span>
                      {r.extraction_confidence_avg != null && (
                        <> · Confiance moy. : {Math.round(r.extraction_confidence_avg * 100)} %</>
                      )}
                    </p>
                  </div>
                  {r.current_version_id && (
                    <button
                      type="button"
                      onClick={() => inspectVersion(r.id, r.current_version_id)}
                      className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50"
                    >
                      Aperçu & Blocs
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Extraction Report & SourceBlocks Inspector */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <FileText className="h-4 w-4 text-brand-600" />
            Rapport d&apos;extraction & SourceBlocks
          </h3>
          {!selectedReport ? (
            <p className="text-xs text-slate-500">
              Sélectionnez un support pour contrôler les pages extraites, les alertes OCR et les blocs canoniques.
            </p>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="rounded-xl bg-slate-50 p-3 flex flex-wrap gap-3">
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

              {selectedReport.warnings?.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-1 text-amber-900">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4" /> Alertes d&apos;extraction
                  </p>
                  {selectedReport.warnings.map((w: any, idx: number) => (
                    <p key={idx}>• {w.message}</p>
                  ))}
                </div>
              )}

              <div className="max-h-72 overflow-y-auto space-y-2">
                {selectedBlocks.map((b) => (
                  <div key={b.id} className="rounded-lg border border-slate-200 p-2.5 space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>
                        #{b.ordinal} · <strong>{b.block_type}</strong> ·{' '}
                        {b.locator?.sheet
                          ? `Feuille ${b.locator.sheet} (L${b.locator.row})`
                          : b.locator?.timecode
                          ? `Minutage ${b.locator.timecode}${b.locator.speaker_label ? ` · ${b.locator.speaker_label}` : ''}`
                          : `p.${b.page_number || 1}`}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-medium ${
                          b.extraction_confidence == null || b.extraction_confidence < 0.7
                            ? 'bg-red-50 text-red-700'
                            : b.extraction_confidence < 0.85
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {b.extraction_confidence != null
                          ? `Confiance ${Math.round(b.extraction_confidence * 100)} %`
                          : 'Non évaluée'}
                      </span>
                    </div>
                    <p className="text-slate-800 line-clamp-3">{b.text_content || '[Bloc vide / texte incertain]'}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
