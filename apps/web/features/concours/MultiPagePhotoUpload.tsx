'use client';

import React, { useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Card } from '@/components/ui';
import { API_BASE, type UserSession } from '@/lib/api';

export const MAX_COPY_PAGES = 8;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export interface UploadedCopyPage {
  pageIndex: number;
  name: string;
  sizeBytes: number;
}

export interface MultiPagePhotoUploadProps {
  session: UserSession;
  compositionId: string;
  onPageUploaded?: (page: UploadedCopyPage) => void;
}

export function MultiPagePhotoUpload({
  session,
  compositionId,
  onPageUploaded,
}: MultiPagePhotoUploadProps) {
  const [pages, setPages] = useState<UploadedCopyPage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || busy) return;
    setError(null);
    const incoming = Array.from(fileList);

    if (pages.length + incoming.length > MAX_COPY_PAGES) {
      setError(`Maximum ${MAX_COPY_PAGES} pages autorisées par copie manuscrite.`);
      return;
    }

    setBusy(true);
    try {
      let nextIndex = pages.length + 1;
      for (const file of incoming) {
        if (!ALLOWED_MIME_TYPES.has(file.type)) {
          throw new Error(`Format refusé pour « ${file.name} » : PNG, JPEG ou WebP requis.`);
        }
        if (file.size > MAX_IMAGE_BYTES) {
          throw new Error(`Fichier « ${file.name} » trop volumineux (> 8 Mo).`);
        }

        const form = new FormData();
        form.append('page_index', String(nextIndex));
        form.append('file', file);

        const resp = await fetch(`${API_BASE}/compositions/${compositionId}/pages`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.access_token}` },
          credentials: 'include',
          body: form,
        });
        if (!resp.ok) {
          throw new Error(`Échec upload page ${nextIndex} (HTTP ${resp.status}).`);
        }

        const entry: UploadedCopyPage = {
          pageIndex: nextIndex,
          name: file.name,
          sizeBytes: file.size,
        };
        setPages((prev) => [...prev, entry]);
        onPageUploaded?.(entry);
        nextIndex += 1;
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur lors du téléversement des pages.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ImagePlus className="h-4 w-4 text-brand-600 dark:text-sky-300" aria-hidden="true" />
          <h3 className="text-sm font-bold text-ink">Copie manuscrite multi-pages (max {MAX_COPY_PAGES} pages)</h3>
        </div>
        <Badge variant="neutral">
          {pages.length} / {MAX_COPY_PAGES} pages
        </Badge>
      </div>

      {error ? (
        <Alert variant="danger" className="text-xs">
          {error}
        </Alert>
      ) : null}

      <label className="block">
        <span className="sr-only">Sélectionner les photos de la copie (max 8 pages)</span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          disabled={busy || pages.length >= MAX_COPY_PAGES}
          onChange={(e) => {
            void handleFilesSelected(e.target.files);
            e.target.value = '';
          }}
          className="block w-full text-xs text-ink file:mr-3 file:min-h-[44px] file:rounded-lg file:border-0 file:bg-brand-600 file:px-4 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-brand-700"
        />
      </label>

      {pages.length > 0 ? (
        <ul className="space-y-1.5 list-none p-0 m-0">
          {pages.map((p) => (
            <li
              key={p.pageIndex}
              className="flex items-center justify-between rounded-lg border border-subtle bg-surface px-3 py-2 text-xs"
            >
              <span className="text-ink">
                Page {p.pageIndex} · {p.name}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Retirer la page ${p.pageIndex}`}
                onClick={() => setPages((prev) => prev.filter((item) => item.pageIndex !== p.pageIndex))}
                className="min-h-[44px] min-w-[44px]"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
