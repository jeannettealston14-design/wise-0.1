'use client';

import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, FileText, ZoomIn, ZoomOut } from 'lucide-react';
import { Button, Input } from '@/components/ui';

export interface PdfStudyViewerProps {
  documentTitle: string;
  totalPages: number;
  activePage: number;
  pageExcerpt?: string;
  onPageChange: (page: number) => void;
}

export function PdfStudyViewer({
  documentTitle,
  totalPages,
  activePage,
  pageExcerpt,
  onPageChange,
}: PdfStudyViewerProps) {
  const safeTotal = Math.max(1, totalPages);
  const clampedPage = Math.max(1, Math.min(safeTotal, activePage));
  const [zoomPct, setZoomPct] = useState(100);
  const [pageInput, setPageInput] = useState(String(clampedPage));

  const goTo = (target: number) => {
    const next = Math.max(1, Math.min(safeTotal, target));
    setPageInput(String(next));
    onPageChange(next);
  };

  return (
    <section
      aria-label={`Lecteur PDF ${documentTitle}`}
      className="flex flex-col rounded-2xl border border-subtle bg-elevated overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle bg-surface px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="h-4 w-4 text-brand-600 dark:text-sky-300 shrink-0" aria-hidden="true" />
          <span className="truncate text-sm font-semibold text-ink">{documentTitle}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Page précédente"
            disabled={clampedPage <= 1}
            onClick={() => goTo(clampedPage - 1)}
            className="min-h-[44px] min-w-[44px]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <span className="text-xs font-semibold text-ink px-2" aria-live="polite">
            Page {clampedPage} / {safeTotal}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Page suivante"
            disabled={clampedPage >= safeTotal}
            onClick={() => goTo(clampedPage + 1)}
            className="min-h-[44px] min-w-[44px]"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Number.parseInt(pageInput, 10);
              if (Number.isFinite(parsed)) goTo(parsed);
            }}
            className="flex items-center gap-1"
          >
            <Input
              aria-label="Aller à la page numéro"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              className="w-16 text-center"
            />
            <Button type="submit" variant="secondary" size="sm" className="min-h-[44px]">
              Aller
            </Button>
          </form>

          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Réduire le zoom PDF"
            onClick={() => setZoomPct((z) => Math.max(75, z - 15))}
            className="min-h-[44px] min-w-[44px]"
          >
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          </Button>
          <span className="text-xs font-mono text-muted px-1">{zoomPct}%</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Agrandir le zoom PDF"
            onClick={() => setZoomPct((z) => Math.min(200, z + 15))}
            className="min-h-[44px] min-w-[44px]"
          >
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div
        data-active-page={clampedPage}
        style={{ fontSize: `${Math.round((zoomPct / 100) * 14)}px` }}
        className="min-h-[260px] p-5 bg-surface/50 text-ink overflow-auto"
      >
        <p className="text-xs font-semibold uppercase tracking-wide text-muted mb-2">
          Support synchronisé · Page {clampedPage}
        </p>
        <p className="leading-relaxed">
          {pageExcerpt || `Contenu indexé du document « ${documentTitle} » — page ${clampedPage}.`}
        </p>
      </div>
    </section>
  );
}
