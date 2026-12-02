'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Maximize2, Minimize2, Minus, Move, X } from 'lucide-react';

export type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const ALL_DIRECTIONS: readonly ResizeDirection[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

const RESIZER_CLASSES: Record<ResizeDirection, string> = {
  n: 'top-0 left-3 right-3 h-1.5 cursor-ns-resize',
  s: 'bottom-0 left-3 right-3 h-1.5 cursor-ns-resize',
  e: 'top-3 bottom-3 right-0 w-1.5 cursor-ew-resize',
  w: 'top-3 bottom-3 left-0 w-1.5 cursor-ew-resize',
  ne: 'top-0 right-0 h-3 w-3 cursor-nesw-resize',
  nw: 'top-0 left-0 h-3 w-3 cursor-nwse-resize',
  se: 'bottom-0 right-0 h-3 w-3 cursor-nwse-resize',
  sw: 'bottom-0 left-0 h-3 w-3 cursor-nesw-resize',
};

export interface FloatingWindowProps {
  open: boolean;
  title: string;
  subtitle?: string;
  badgeText?: string;
  onClose: () => void;
  roleType?: 'dialog' | 'region';
  initialWidth?: number;
  initialHeight?: number;
  minWidth?: number;
  minHeight?: number;
  children: React.ReactNode;
}

export function FloatingWindow({
  open,
  title,
  subtitle,
  badgeText,
  onClose,
  roleType = 'dialog',
  initialWidth = 560,
  initialHeight = 520,
  minWidth = 320,
  minHeight = 260,
  children,
}: FloatingWindowProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [pos, setPos] = useState({ x: 32, y: 72 });
  const [size, setSize] = useState({ width: initialWidth, height: initialHeight });
  const [minimized, setMinimized] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  const clampRect = useCallback(
    (nextX: number, nextY: number, nextW: number, nextH: number) => {
      const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 800;
      const clampedW = Math.max(minWidth, Math.min(vw - 16, nextW));
      const clampedH = Math.max(minHeight, Math.min(vh - 16, nextH));
      const clampedX = Math.max(8, Math.min(vw - clampedW - 8, nextX));
      const clampedY = Math.max(8, Math.min(vh - Math.min(clampedH, 120) - 8, nextY));
      return { x: clampedX, y: clampedY, width: clampedW, height: clampedH };
    },
    [minHeight, minWidth]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncMobile = () => {
      setIsMobile(window.innerWidth > 0 && window.innerWidth < 640);
    };
    syncMobile();
    window.addEventListener('resize', syncMobile);
    return () => window.removeEventListener('resize', syncMobile);
  }, []);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('keydown', handleEsc);
      previousFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  const startDragMove = (e: React.PointerEvent<HTMLElement>) => {
    if (isMobile || expanded || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origPos = { ...pos };
    const origSize = { ...size };

    const onMove = (ev: PointerEvent) => {
      const next = clampRect(
        origPos.x + (ev.clientX - startX),
        origPos.y + (ev.clientY - startY),
        origSize.width,
        origSize.height
      );
      setPos({ x: next.x, y: next.y });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startBorderResize = (dir: ResizeDirection, e: React.PointerEvent<HTMLDivElement>) => {
    if (isMobile || minimized || expanded || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origPos = { ...pos };
    const origSize = { ...size };

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      let nextX = origPos.x;
      let nextY = origPos.y;
      let nextW = origSize.width;
      let nextH = origSize.height;

      if (dir.includes('e')) nextW = origSize.width + dx;
      if (dir.includes('s')) nextH = origSize.height + dy;
      if (dir.includes('w')) {
        const candidateW = Math.max(minWidth, origSize.width - dx);
        nextX = origPos.x + (origSize.width - candidateW);
        nextW = candidateW;
      }
      if (dir.includes('n')) {
        const candidateH = Math.max(minHeight, origSize.height - dy);
        nextY = origPos.y + (origSize.height - candidateH);
        nextH = candidateH;
      }
      const next = clampRect(nextX, nextY, nextW, nextH);
      setPos({ x: next.x, y: next.y });
      setSize({ width: next.width, height: next.height });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleKeyboardAdjust = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (isMobile || expanded) return;
    const step = 24;
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
    const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
    if (e.shiftKey) {
      const next = clampRect(pos.x, pos.y, size.width + dx, size.height + dy);
      setSize({ width: next.width, height: next.height });
    } else {
      const next = clampRect(pos.x + dx, pos.y + dy, size.width, size.height);
      setPos({ x: next.x, y: next.y });
    }
  };

  const fullScreenMode = isMobile || expanded;
  const computedStyle: React.CSSProperties = fullScreenMode
    ? { left: 8, top: 8, width: 'calc(100vw - 16px)', height: minimized ? 'auto' : 'calc(100vh - 16px)' }
    : {
        left: pos.x,
        top: pos.y,
        width: minimized ? 300 : size.width,
        height: minimized ? 'auto' : size.height,
      };

  return (
    <div
      ref={panelRef}
      role={roleType}
      aria-modal={roleType === 'dialog' ? 'false' : undefined}
      aria-labelledby={titleId}
      tabIndex={-1}
      data-mobile-fullscreen={isMobile ? 'true' : 'false'}
      data-minimized={minimized ? 'true' : 'false'}
      data-expanded={expanded ? 'true' : 'false'}
      style={computedStyle}
      className="fixed z-40 flex flex-col overflow-hidden rounded-2xl border border-slate-500/60 bg-elevated text-ink shadow-2xl motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
    >
      {!fullScreenMode && !minimized
        ? ALL_DIRECTIONS.map((dir) => (
            <div
              key={dir}
              data-resize-dir={dir}
              aria-hidden="true"
              onPointerDown={(ev) => startBorderResize(dir, ev)}
              className={`fw-resizer fw-r-${dir} absolute z-10 select-none ${RESIZER_CLASSES[dir]}`}
            />
          ))
        : null}

      <div
        onPointerDown={startDragMove}
        className="flex items-center justify-between gap-2 border-b border-subtle bg-surface px-3 py-2 cursor-move select-none"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 id={titleId} className="truncate text-sm font-bold text-ink">
              {title}
            </h2>
            {badgeText ? (
              <span className="inline-flex items-center rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700 dark:bg-sky-950/80 dark:text-sky-200">
                {badgeText}
              </span>
            ) : null}
          </div>
          {subtitle ? <p className="truncate text-xs text-muted">{subtitle}</p> : null}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!isMobile ? (
            <button
              type="button"
              onKeyDown={handleKeyboardAdjust}
              aria-label="Déplacer ou redimensionner la fenêtre au clavier (flèches déplacer, Maj+flèches redimensionner)"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-ink hover:bg-slate-200/70 dark:hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
            >
              <Move className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setMinimized((v) => !v)}
            aria-label={minimized ? 'Restaurer la fenêtre' : 'Réduire la fenêtre'}
            aria-pressed={minimized}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-ink hover:bg-slate-200/70 dark:hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          {!isMobile ? (
            <button
              type="button"
              onClick={() => {
                setMinimized(false);
                setExpanded((v) => !v);
              }}
              aria-label={expanded ? 'Quitter le plein écran' : 'Agrandir la fenêtre'}
              aria-pressed={expanded}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-ink hover:bg-slate-200/70 dark:hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
            >
              {expanded ? (
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onCloseRef.current()}
            aria-label="Fermer la fenêtre flottante"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg bg-red-600 text-white hover:bg-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-400"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {!minimized ? <div className="flex-1 overflow-y-auto p-4">{children}</div> : null}
    </div>
  );
}
