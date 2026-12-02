'use client';

import React, { useMemo, useState } from 'react';
import { Sparkles, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '@/components/ui';
import { FloatingWindow } from '@/components/ui/FloatingWindow';

export type BoardDiagramKind =
  | 'timeline_cycle'
  | 'process_flow'
  | 'graph_curve'
  | 'vectors_motion'
  | 'concept_map';

export interface SubjectDiagramSpec {
  subject: string;
  kind: BoardDiagramKind;
  title: string;
  caption: string;
  nodes: readonly string[];
  formulaText?: string;
}

export interface LiveWhiteboardPanelProps {
  open: boolean;
  subject?: string;
  courseTitle?: string;
  onClose: () => void;
}

export function buildSubjectAdaptiveDiagram(subject: string, courseTitle?: string): SubjectDiagramSpec {
  const norm = `${subject || ''} ${courseTitle || ''}`.toLowerCase();
  if (/svt|bio|biologie|cellule|génétique|meiose|méiose|anatomie/.test(norm)) {
    return {
      subject: subject || 'SVT',
      kind: 'timeline_cycle',
      title: 'Cycle de la Méiose (Division réductionnelle & équationnelle)',
      caption: 'Schéma séquentiel SVT — clic pour zoomer.',
      nodes: ['1. Prophase I (Chiasma)', '2. Métaphase I', '3. Anaphase I (2n → n)', '4. 4 Cellules haploïdes (n)'],
      formulaText: '2n chromosomes → 4 cellules à n chromatides',
    };
  }
  if (/chim|titrage|acide|stoechi|mol/.test(norm)) {
    return {
      subject: subject || 'Chimie',
      kind: 'process_flow',
      title: 'Protocole de Titrage & Équivalence chimique',
      caption: 'Enchaînement stœchiométrique — clic pour zoomer.',
      nodes: ['1. État initial', '2. Ajout titrant', '3. Équivalence E'],
      formulaText: 'nA / a = nB / b  ⇒  CA·VA = CB·VB,E',
    };
  }
  if (/math|analyse|algèbre|fonction|dérivée|géométrie/.test(norm)) {
    return {
      subject: subject || 'Mathématiques',
      kind: 'graph_curve',
      title: 'Variations de fonction & Tangente au point critique',
      caption: 'Courbe analytique f(x) — clic pour zoomer.',
      nodes: ['Domaine Df', 'Dérivée f′(x) = 0', 'Extremum local'],
      formulaText: 'y = f′(x₀)(x - x₀) + f(x₀)',
    };
  }
  if (/phys|méca|force|newton|optique|élec|cinématique/.test(norm)) {
    return {
      subject: subject || 'Physique',
      kind: 'vectors_motion',
      title: 'Bilan des forces & Relation fondamentale de la dynamique',
      caption: 'Repère vectoriel dynamique — clic pour zoomer.',
      nodes: ['Poids P = m·g', 'Réaction R', 'Résultante ΣF = m·a'],
      formulaText: 'ΣF = m · a',
    };
  }
  return {
    subject: subject || 'Général',
    kind: 'concept_map',
    title: `Carte conceptuelle — ${courseTitle || subject || 'Notions clés'}`,
    caption: 'Synthèse structurée multi-matières — clic pour zoomer.',
    nodes: ['Idée centrale', 'Preuve du cours', 'Application guidée'],
  };
}

const ZOOM_STEPS = [100, 130, 160] as const;

/**
 * Pure declarative React SVG Whiteboard (zero innerHTML, zero physics bias).
 */
export function LiveWhiteboardPanel({
  open,
  subject = 'SVT',
  courseTitle = 'Cours actif',
  onClose,
}: LiveWhiteboardPanelProps) {
  const [zoomIdx, setZoomIdx] = useState(0);
  const [customSeed, setCustomSeed] = useState(0);

  const diagram = useMemo(
    () => buildSubjectAdaptiveDiagram(subject, courseTitle),
    [courseTitle, subject]
  );
  const zoomPct = ZOOM_STEPS[zoomIdx];

  const cycleClickZoom = () => {
    setZoomIdx((prev) => (prev + 1) % ZOOM_STEPS.length);
  };

  return (
    <FloatingWindow
      open={open}
      onClose={onClose}
      title="Tableau & Schémas Live"
      subtitle={`Adapté à ta matière active (${diagram.subject})`}
      badgeText={diagram.subject}
      initialWidth={580}
      initialHeight={540}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Réduire le zoom du schéma"
              onClick={() => setZoomIdx((i) => Math.max(0, i - 1))}
              className="min-h-[44px] min-w-[44px]"
            >
              <ZoomOut className="h-4 w-4" aria-hidden="true" />
            </Button>
            <span className="text-xs font-mono font-semibold text-ink px-1" data-testid="board-zoom-badge">
              {zoomPct}%
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Agrandir le zoom du schéma"
              onClick={() => setZoomIdx((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))}
              className="min-h-[44px] min-w-[44px]"
            >
              <ZoomIn className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setCustomSeed((s) => s + 1)}
            className="min-h-[44px]"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Exemple adapté
          </Button>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4 space-y-3" data-diagram-kind={diagram.kind} data-seed={customSeed}>
          <h3 className="text-sm font-bold text-ink">{diagram.title}</h3>

          <button
            type="button"
            onClick={cycleClickZoom}
            className="w-full overflow-auto rounded-lg border border-subtle bg-elevated p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
          >
            <span className="block text-xs font-semibold text-brand-700 dark:text-sky-300 mb-2">
              Zoomer sur le schéma ({zoomPct}%)
            </span>
            <svg
              viewBox="0 0 520 150"
              aria-hidden="true"
              style={{ transform: `scale(${zoomPct / 100})`, transformOrigin: 'top left' }}
              className="w-full h-auto motion-reduce:transition-none"
            >
              {diagram.kind === 'graph_curve' ? (
                <g>
                  <line x1="30" y1="125" x2="490" y2="125" stroke="currentColor" strokeWidth="1.5" opacity="0.5" />
                  <line x1="60" y1="15" x2="60" y2="135" stroke="currentColor" strokeWidth="1.5" opacity="0.5" />
                  <path
                    d="M 60 115 Q 190 15 320 75 T 470 25"
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="3"
                  />
                  <circle cx="195" cy="52" r="5" fill="#10b981" />
                  <text x="206" y="48" fill="currentColor" fontSize="11">
                    {diagram.nodes[1]}
                  </text>
                </g>
              ) : (
                diagram.nodes.map((label, idx) => {
                  const boxWidth = Math.floor(460 / diagram.nodes.length);
                  const x = 20 + idx * (boxWidth + 12);
                  return (
                    <g key={label}>
                      <rect
                        x={x}
                        y="32"
                        width={boxWidth}
                        height="76"
                        rx="10"
                        fill="none"
                        stroke={idx === diagram.nodes.length - 1 ? '#10b981' : '#38bdf8'}
                        strokeWidth="2"
                      />
                      <text x={x + 10} y="74" fill="currentColor" fontSize="11" fontWeight="600">
                        {label}
                      </text>
                    </g>
                  );
                })
              )}
            </svg>
          </button>

          <p className="text-xs text-muted">{diagram.caption}</p>
          {diagram.formulaText ? (
            <p className="rounded-lg bg-elevated px-3 py-2 text-xs font-mono text-brand-700 dark:text-sky-300 border border-subtle">
              {diagram.formulaText}
            </p>
          ) : null}
        </div>
      </div>
    </FloatingWindow>
  );
}
