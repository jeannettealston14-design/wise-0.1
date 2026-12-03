'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Atom,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Layers,
  PlusCircle,
  Search,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Alert, Badge, BlurIconSwap, Button, Input, ToneTab } from '@/components/ui';
import { FloatingWindow } from '@/components/ui/FloatingWindow';
import type { FlashcardItem } from '@/features/study/FlashcardsFsrsView';
import { InteractiveStemLab } from '@/features/tutor/InteractiveStemLab';
import { apiFetch, type CitationItem, type UserSession } from '@/lib/api';

export type BoardDiagramKind =
  | 'timeline_cycle'
  | 'process_flow'
  | 'graph_curve'
  | 'vectors_motion'
  | 'concept_map';

export interface DiagramNodeSpec {
  id: string;
  label: string;
  detail?: string;
  description?: string;
  x?: number;
  y?: number;
}

export interface DiagramEdgeSpec {
  from?: string;
  to?: string;
  from_id?: string;
  to_id?: string;
  label?: string;
}

export interface SubjectDiagramSpec {
  subject: string;
  kind: BoardDiagramKind;
  title: string;
  caption: string;
  nodes: readonly string[];
  formulaText?: string;
}

export interface DiagramLayerSpec {
  id?: string;
  label?: string;
  title?: string;
  description?: string;
  node_ids?: string[];
}

export interface NormalizedDiagramLayerSpec {
  id: string;
  label: string;
  description?: string;
  node_ids: string[];
}

export interface DynamicDiagramPayload {
  kind?: string;
  title?: string;
  caption?: string;
  subject?: string;
  formula?: string;
  formula_text?: string;
  formulaText?: string;
  nodes?: Array<string | Partial<DiagramNodeSpec>>;
  steps?: string[];
  edges?: DiagramEdgeSpec[];
  layers?: DiagramLayerSpec[];
  citations?: CitationItem[];
  is_simulated?: boolean;
}

export interface OnlineDiagramItem {
  id?: string;
  title: string;
  image_url?: string;
  thumb_url?: string;
  thumbnail_url?: string;
  page_url?: string;
  source_url?: string;
  license?: string;
  license_name?: string;
  author?: string;
  attribution?: string;
  description?: string;
}

export interface LiveWhiteboardPanelProps {
  open: boolean;
  subject?: string;
  courseTitle?: string;
  session?: UserSession;
  courseId?: string;
  initialTopic?: string;
  onFlashcardsCreated?: (cards: FlashcardItem[]) => void;
  onClose: () => void;
}

interface PositionedNode extends DiagramNodeSpec {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

const VALID_KINDS = new Set<BoardDiagramKind>([
  'timeline_cycle',
  'process_flow',
  'graph_curve',
  'vectors_motion',
  'concept_map',
]);

const ALLOWED_WIKIMEDIA_HOSTS = new Set([
  'upload.wikimedia.org',
  'commons.wikimedia.org',
]);

export function isSafeHttpUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' &&
      ALLOWED_WIKIMEDIA_HOSTS.has(parsed.hostname.toLowerCase())
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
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

function normalizeDynamicNodes(payload: DynamicDiagramPayload): DiagramNodeSpec[] {
  const rawList = Array.isArray(payload.nodes)
    ? payload.nodes
    : Array.isArray(payload.steps)
    ? payload.steps
    : [];

  return rawList.map((entry, idx) => {
    if (typeof entry === 'string') {
      return { id: `n-${idx + 1}`, label: entry };
    }
    return {
      id: entry.id || `n-${idx + 1}`,
      label: entry.label || `Étape ${idx + 1}`,
      detail: entry.detail || entry.description,
      description: entry.description || entry.detail,
      x: typeof entry.x === 'number' ? entry.x : undefined,
      y: typeof entry.y === 'number' ? entry.y : undefined,
    };
  });
}

function layoutDynamicNodes(nodes: DiagramNodeSpec[]): PositionedNode[] {
  if (nodes.length === 0) return [];
  const hasExplicitCoords = nodes.every(
    (n) => typeof n.x === 'number' && Number.isFinite(n.x) && typeof n.y === 'number' && Number.isFinite(n.y)
  );

  if (hasExplicitCoords) {
    const xs = nodes.map((n) => n.x as number);
    const ys = nodes.map((n) => n.y as number);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;
    return nodes.map((n) => ({
      ...n,
      cx: nodes.length === 1 ? 260 : 85 + (((n.x as number) - minX) / spanX) * 350,
      cy: maxY === minY ? 95 : 48 + (((n.y as number) - minY) / spanY) * 95,
      w: 130,
      h: 52,
    }));
  }

  const cols = nodes.length <= 3 ? nodes.length : Math.ceil(nodes.length / 2);
  const rows = Math.ceil(nodes.length / cols);
  const boxW = Math.max(104, Math.min(148, Math.floor(450 / cols)));
  const boxH = rows > 1 ? 52 : 70;

  return nodes.map((n, idx) => {
    const row = Math.floor(idx / cols);
    const col = idx % cols;
    const rowCount = row === rows - 1 ? nodes.length - row * cols : cols;
    const totalRowW = rowCount * boxW + (rowCount - 1) * 16;
    const startX = (520 - totalRowW) / 2;
    const cx = startX + col * (boxW + 16) + boxW / 2;
    const cy = rows === 1 ? 95 : 52 + row * 84;
    return { ...n, cx, cy, w: boxW, h: boxH };
  });
}

const ZOOM_STEPS = [100, 130, 160] as const;

function buildProgressiveLayers(
  nodes: ReadonlyArray<{ id: string }>,
  providedLayers?: DiagramLayerSpec[]
): NormalizedDiagramLayerSpec[] {
  if (Array.isArray(providedLayers) && providedLayers.length > 0) {
    return providedLayers.map((l, i) => ({
      id: l.id || `layer-${i + 1}`,
      label: l.label || l.title || `Couche ${i + 1}`,
      description: l.description,
      node_ids: Array.isArray(l.node_ids) ? l.node_ids : [],
    }));
  }
  const ids = nodes.map((n) => n.id);
  if (ids.length === 0) return [];
  const cut1 = Math.max(1, Math.ceil(ids.length / 3));
  const cut2 = Math.max(cut1 + (ids.length > 1 ? 1 : 0), Math.ceil((2 * ids.length) / 3));
  const l1 = ids.slice(0, cut1);
  const l2Raw = ids.slice(cut1, cut2);
  const l2 = l2Raw.length > 0 ? l2Raw : [ids[Math.min(1, ids.length - 1)]];
  const l3Raw = ids.slice(cut2);
  const l3 = l3Raw.length > 0 ? l3Raw : [ids[ids.length - 1]];

  return [
    {
      id: 'layer-1',
      label: "Couche 1 : Vue d'ensemble",
      description: 'Structure de départ et repères principaux du schéma.',
      node_ids: l1,
    },
    {
      id: 'layer-2',
      label: 'Couche 2 : Mécanisme',
      description: 'Étapes intermédiaires et relations actives.',
      node_ids: l2,
    },
    {
      id: 'layer-3',
      label: 'Couche 3 : Synthèse',
      description: 'Aboutissement, bilan ou grandeur résultante.',
      node_ids: l3,
    },
  ];
}

/**
 * Pure declarative React SVG Whiteboard + Dynamic Diagram Studio + Wikimedia Commons Online Search + STEM Lab.
 */
export function LiveWhiteboardPanel({
  open,
  subject = 'SVT',
  courseTitle = 'Cours actif',
  session,
  courseId,
  initialTopic = '',
  onFlashcardsCreated,
  onClose,
}: LiveWhiteboardPanelProps) {
  const [activeTab, setActiveTab] = useState<'dynamic' | 'online' | 'lab'>('dynamic');
  const [zoomIdx, setZoomIdx] = useState(0);
  const [customSeed, setCustomSeed] = useState(0);

  const [topicInput, setTopicInput] = useState(initialTopic);
  const [dynamicPayload, setDynamicPayload] = useState<DynamicDiagramPayload | null>(null);
  const [dynamicBusy, setDynamicBusy] = useState(false);
  const [dynamicError, setDynamicError] = useState<string | null>(null);

  const [activeLayerId, setActiveLayerId] = useState<string>('all');
  const [occlusionMode, setOcclusionMode] = useState(false);
  const [revealedNodeIds, setRevealedNodeIds] = useState<string[]>([]);
  const [fsrsBusy, setFsrsBusy] = useState(false);
  const [fsrsFeedback, setFsrsFeedback] = useState<string | null>(null);
  const [fsrsError, setFsrsError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState(initialTopic || '');
  const [onlineItems, setOnlineItems] = useState<OnlineDiagramItem[]>([]);
  const [onlineNotice, setOnlineNotice] = useState<string | null>(null);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [onlineSearched, setOnlineSearched] = useState(false);
  const [previewOnline, setPreviewOnline] = useState<OnlineDiagramItem | null>(null);

  const tabBaseId = useId();
  const arrowMarkerId = useId();
  const tabRefs = useRef<Partial<Record<'dynamic' | 'online' | 'lab', HTMLButtonElement | null>>>({});

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const order = ['dynamic', 'online', 'lab'] as const;
    const idx = order.indexOf(activeTab);
    let next: (typeof order)[number] | null = null;
    if (e.key === 'ArrowRight') next = order[(idx + 1) % order.length];
    else if (e.key === 'ArrowLeft') next = order[(idx - 1 + order.length) % order.length];
    else if (e.key === 'Home') next = order[0];
    else if (e.key === 'End') next = order[order.length - 1];
    if (next) {
      e.preventDefault();
      setActiveTab(next);
      tabRefs.current[next]?.focus();
    }
  };

  useEffect(() => {
    if (initialTopic) {
      setTopicInput(initialTopic);
      setSearchQuery(initialTopic);
      setActiveTab('dynamic');
    }
  }, [initialTopic]);

  const fallbackDiagram = useMemo(
    () => buildSubjectAdaptiveDiagram(subject, courseTitle),
    [courseTitle, subject]
  );

  const fallbackNodeSpecs = useMemo<DiagramNodeSpec[]>(
    () =>
      fallbackDiagram.nodes.map((label, idx) => ({
        id: `fb-${idx + 1}`,
        label,
      })),
    [fallbackDiagram.nodes]
  );

  const zoomPct = ZOOM_STEPS[zoomIdx];

  const cycleClickZoom = () => {
    setZoomIdx((prev) => (prev + 1) % ZOOM_STEPS.length);
  };

  const activeKind: BoardDiagramKind = useMemo(() => {
    if (dynamicPayload?.kind && VALID_KINDS.has(dynamicPayload.kind as BoardDiagramKind)) {
      return dynamicPayload.kind as BoardDiagramKind;
    }
    return fallbackDiagram.kind;
  }, [dynamicPayload, fallbackDiagram.kind]);

  const dynamicNodes = useMemo(
    () => (dynamicPayload ? layoutDynamicNodes(normalizeDynamicNodes(dynamicPayload)) : []),
    [dynamicPayload]
  );

  const isDynamicActive = Boolean(dynamicPayload && dynamicNodes.length > 0);
  const activeNodes: DiagramNodeSpec[] = isDynamicActive ? dynamicNodes : fallbackNodeSpecs;

  const layers = useMemo(
    () => buildProgressiveLayers(activeNodes, isDynamicActive ? dynamicPayload?.layers : undefined),
    [activeNodes, dynamicPayload?.layers, isDynamicActive]
  );

  const activeLayerSpec = useMemo(
    () => (activeLayerId === 'all' ? null : layers.find((l) => l.id === activeLayerId) || null),
    [activeLayerId, layers]
  );

  const activeLayerNodeSet = useMemo(() => {
    if (!activeLayerSpec) return null;
    return new Set(activeLayerSpec.node_ids);
  }, [activeLayerSpec]);

  const revealedSet = useMemo(() => new Set(revealedNodeIds), [revealedNodeIds]);
  const revealedCount = activeNodes.filter((n) => revealedSet.has(n.id)).length;

  useEffect(() => {
    setActiveLayerId('all');
    setRevealedNodeIds([]);
    setFsrsFeedback(null);
    setFsrsError(null);
  }, [dynamicPayload, subject, courseTitle]);

  const dynamicEdges = useMemo<DiagramEdgeSpec[]>(() => {
    if (!dynamicPayload) return [];
    if (Array.isArray(dynamicPayload.edges) && dynamicPayload.edges.length > 0) {
      return dynamicPayload.edges;
    }
    if (dynamicNodes.length > 1) {
      return dynamicNodes.slice(0, -1).map((n, idx) => ({
        from: n.id,
        to: dynamicNodes[idx + 1].id,
      }));
    }
    return [];
  }, [dynamicNodes, dynamicPayload]);

  const activeTitle = dynamicPayload?.title || fallbackDiagram.title;
  const activeCaption =
    dynamicPayload?.caption ||
    (dynamicPayload
      ? 'Schéma généré dynamiquement — clic pour zoomer.'
      : fallbackDiagram.caption);
  const activeFormula =
    dynamicPayload?.formulaText ||
    dynamicPayload?.formula_text ||
    dynamicPayload?.formula ||
    fallbackDiagram.formulaText;

  const revealNode = (nodeId: string) => {
    if (!occlusionMode) return;
    setRevealedNodeIds((prev) => (prev.includes(nodeId) ? prev : [...prev, nodeId]));
  };

  const toggleOcclusionMode = () => {
    setOcclusionMode((prev) => {
      const next = !prev;
      setRevealedNodeIds([]);
      return next;
    });
  };

  const handleConvertToFsrs = async () => {
    if (!session || !courseId || activeNodes.length === 0 || fsrsBusy) return;
    setFsrsBusy(true);
    setFsrsError(null);
    setFsrsFeedback(null);
    try {
      const created = await Promise.all(
        activeNodes.map((node, idx) => {
          const clozeFlow = activeNodes
            .map((other, otherIdx) => (otherIdx === idx ? '[ ? ]' : other.label))
            .join(' → ');
          const frontMd = `Schéma « ${activeTitle} » (${idx + 1}/${activeNodes.length}) : ${clozeFlow}`;
          const backMd = node.detail ? `${node.label} — ${node.detail}` : node.label;
          return apiFetch<FlashcardItem>('/flashcards', {
            method: 'POST',
            token: session.access_token,
            orgId: session.user.active_org_id,
            body: JSON.stringify({
              course_id: courseId,
              front_md: frontMd,
              back_md: backMd,
            }),
          });
        })
      );
      onFlashcardsCreated?.(created);
      setFsrsFeedback(`${created.length} carte(s) FSRS créée(s) depuis ce schéma.`);
    } catch (err: unknown) {
      setFsrsError(
        err instanceof Error ? err.message : 'Impossible de convertir le schéma en cartes FSRS.'
      );
    } finally {
      setFsrsBusy(false);
    }
  };

  const handleGenerateDiagram = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dynamicBusy) return;
    const effectiveTopic = topicInput.trim() || courseTitle || subject;
    if (!effectiveTopic) {
      setDynamicError('Indiquez un sujet pour générer un schéma.');
      return;
    }
    setDynamicBusy(true);
    setDynamicError(null);
    try {
      const generated = await apiFetch<DynamicDiagramPayload>('/diagrams/generate', {
        method: 'POST',
        token: session?.access_token,
        orgId: session?.user.active_org_id,
        body: JSON.stringify({
          topic: effectiveTopic,
          subject,
          course_id: courseId || null,
        }),
      });
      setDynamicPayload(generated);
      setCustomSeed((s) => s + 1);
    } catch (err: unknown) {
      setDynamicError(
        err instanceof Error ? err.message : 'Impossible de générer le schéma dynamique.'
      );
    } finally {
      setDynamicBusy(false);
    }
  };

  const handleSearchOnline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (onlineBusy) return;
    const q = searchQuery.trim() || topicInput.trim() || subject;
    if (!q) {
      setOnlineError('Saisissez un mot-clé pour rechercher un schéma en ligne.');
      return;
    }
    setOnlineBusy(true);
    setOnlineError(null);
    setOnlineNotice(null);
    setOnlineSearched(true);
    setPreviewOnline(null);
    try {
      const res = await apiFetch<
        | OnlineDiagramItem[]
        | {
            items?: OnlineDiagramItem[];
            results?: OnlineDiagramItem[];
            diagrams?: OnlineDiagramItem[];
            notice?: string;
          }
      >(
        `/diagrams/search-online?q=${encodeURIComponent(q)}&subject=${encodeURIComponent(subject)}`,
        {
          token: session?.access_token,
          orgId: session?.user.active_org_id,
        }
      );
      const list = Array.isArray(res)
        ? res
        : res.items || res.results || res.diagrams || [];
      setOnlineItems(list);
      if (!Array.isArray(res) && res.notice) {
        setOnlineNotice(res.notice);
      }
    } catch (err: unknown) {
      setOnlineError(
        err instanceof Error ? err.message : 'Impossible de rechercher des schémas en ligne.'
      );
    } finally {
      setOnlineBusy(false);
    }
  };

  const previewUrl = previewOnline
    ? isSafeHttpUrl(previewOnline.image_url || previewOnline.thumb_url || previewOnline.thumbnail_url)
    : null;

  return (
    <FloatingWindow
      open={open}
      onClose={onClose}
      title="Tableau & Schémas Live"
      subtitle={`Adapté à ta matière active (${dynamicPayload?.subject || fallbackDiagram.subject})`}
      badgeText={dynamicPayload?.subject || fallbackDiagram.subject}
      initialWidth={680}
      initialHeight={620}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Modes du tableau Live"
            className="inline-flex flex-wrap rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-1.5 gap-1.5"
          >
            <ToneTab
              ref={(el) => {
                tabRefs.current.dynamic = el;
              }}
              id={`${tabBaseId}-tab-dynamic`}
              variant="pill"
              tone="sky"
              active={activeTab === 'dynamic'}
              role="tab"
              tabIndex={activeTab === 'dynamic' ? 0 : -1}
              aria-selected={activeTab === 'dynamic'}
              aria-controls={`${tabBaseId}-panel-dynamic`}
              onClick={() => setActiveTab('dynamic')}
              onKeyDown={handleTabKeyDown}
            >
              Schéma dynamique
            </ToneTab>
            <ToneTab
              ref={(el) => {
                tabRefs.current.online = el;
              }}
              id={`${tabBaseId}-tab-online`}
              variant="pill"
              tone="orange"
              active={activeTab === 'online'}
              role="tab"
              tabIndex={activeTab === 'online' ? 0 : -1}
              aria-selected={activeTab === 'online'}
              aria-controls={`${tabBaseId}-panel-online`}
              onClick={() => setActiveTab('online')}
              onKeyDown={handleTabKeyDown}
            >
              Schémas en ligne
            </ToneTab>
            <ToneTab
              ref={(el) => {
                tabRefs.current.lab = el;
              }}
              id={`${tabBaseId}-tab-lab`}
              variant="pill"
              tone="violet"
              active={activeTab === 'lab'}
              icon={<Atom className="h-3.5 w-3.5" aria-hidden="true" />}
              role="tab"
              tabIndex={activeTab === 'lab' ? 0 : -1}
              aria-selected={activeTab === 'lab'}
              aria-controls={`${tabBaseId}-panel-lab`}
              onClick={() => setActiveTab('lab')}
              onKeyDown={handleTabKeyDown}
            >
              Labo STEM &amp; PhET
            </ToneTab>
          </div>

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
            <span
              className="text-xs font-mono font-semibold text-[var(--wise-t1)] px-1 tabular-nums"
              data-testid="board-zoom-badge"
            >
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
        </div>

        {/* Tab 1: Schéma dynamique */}
        <div
          id={`${tabBaseId}-panel-dynamic`}
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-tab-dynamic`}
          hidden={activeTab !== 'dynamic'}
          className="space-y-3"
        >
          <form onSubmit={(e) => void handleGenerateDiagram(e)} className="flex flex-wrap items-end gap-2">
            <Input
              label="Sujet du schéma dynamique"
              srOnlyLabel
              value={topicInput}
              onChange={(e) => setTopicInput(e.target.value)}
              placeholder={`Sujet à schématiser (${subject})…`}
              wrapperClassName="flex-1 min-w-[180px]"
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={dynamicBusy}
              isLoading={dynamicBusy}
              className="min-h-[44px]"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Générer un schéma
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setDynamicPayload(null);
                setDynamicError(null);
                setCustomSeed((s) => s + 1);
              }}
              className="min-h-[44px]"
            >
              Exemple adapté
            </Button>
          </form>

          {dynamicError ? (
            <Alert variant="danger" className="text-xs">
              {dynamicError}
            </Alert>
          ) : null}

          <div
            className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-4 space-y-3"
            data-diagram-kind={activeKind}
            data-diagram-dynamic={dynamicPayload ? 'true' : 'false'}
            data-seed={customSeed}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--wise-t1)]">{activeTitle}</h3>
              <div className="flex flex-wrap items-center gap-1.5">
                {dynamicPayload?.is_simulated ? (
                  <Badge variant="warning">Schéma simulé</Badge>
                ) : null}
                {occlusionMode ? (
                  <Badge variant="brand" aria-live="polite" className="tabular-nums">
                    {revealedCount} / {activeNodes.length} révélées
                  </Badge>
                ) : null}
              </div>
            </div>

            {/* Animagraffs Progressive Layers + RemNote Image Occlusion + FSRS Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Couches progressives du schéma"
              >
                <Layers className="h-3.5 w-3.5 text-[var(--wise-accent-text)] mr-0.5" aria-hidden="true" />
                <button
                  type="button"
                  aria-pressed={activeLayerId === 'all'}
                  onClick={() => setActiveLayerId('all')}
                  className={`min-h-[44px] rounded-[var(--wise-r-control)] border px-2.5 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none ${
                    activeLayerId === 'all'
                      ? 'border-[var(--wise-accent)] bg-[var(--wise-accent)] text-[var(--wise-on-accent)]'
                      : 'border-[var(--wise-b2)] bg-[var(--wise-s1)] text-[var(--wise-t2)] hover:text-[var(--wise-t1)]'
                  }`}
                >
                  Toutes
                </button>
                {layers.map((layer) => {
                  const isActiveLayer = activeLayerId === layer.id;
                  return (
                    <button
                      key={layer.id}
                      type="button"
                      aria-pressed={isActiveLayer}
                      onClick={() => setActiveLayerId(layer.id)}
                      className={`min-h-[44px] rounded-[var(--wise-r-control)] border px-2.5 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none ${
                        isActiveLayer
                          ? 'border-[var(--wise-accent)] bg-[var(--wise-accent)] text-[var(--wise-on-accent)]'
                          : 'border-[var(--wise-b2)] bg-[var(--wise-s1)] text-[var(--wise-t2)] hover:text-[var(--wise-t1)]'
                      }`}
                    >
                      {layer.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant={occlusionMode ? 'primary' : 'outline'}
                  size="sm"
                  motionFreq="high"
                  aria-pressed={occlusionMode}
                  onClick={toggleOcclusionMode}
                  className="min-h-[44px]"
                >
                  <BlurIconSwap
                    activeKey={occlusionMode ? 'off' : 'on'}
                    items={{
                      off: <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />,
                      on: <Eye className="h-3.5 w-3.5" aria-hidden="true" />,
                    }}
                  />
                  Masquer les légendes
                </Button>

                {occlusionMode ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setRevealedNodeIds(activeNodes.map((n) => n.id))}
                    className="min-h-[44px]"
                  >
                    Tout révéler
                  </Button>
                ) : null}

                {session && courseId && activeNodes.length > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={fsrsBusy}
                    isLoading={fsrsBusy}
                    onClick={() => void handleConvertToFsrs()}
                    className="min-h-[44px]"
                  >
                    <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Convertir en cartes FSRS
                  </Button>
                ) : null}
              </div>
            </div>

            {activeLayerSpec?.description ? (
              <p className="text-xs text-[var(--wise-t2)] rounded-[var(--wise-r-control)] bg-[var(--wise-s1)] px-3 py-2 border border-[var(--wise-b1)]">
                <strong>{activeLayerSpec.label} :</strong> {activeLayerSpec.description}
              </p>
            ) : null}

            {fsrsFeedback ? (
              <Alert variant="success" className="text-xs py-2">
                {fsrsFeedback}
              </Alert>
            ) : null}

            {fsrsError ? (
              <Alert variant="danger" className="text-xs py-2">
                {fsrsError}
              </Alert>
            ) : null}

            <div className="w-full overflow-auto rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] p-3 text-left text-[var(--wise-t1)]">
              <button
                type="button"
                onClick={cycleClickZoom}
                className="min-h-[44px] inline-flex items-center text-xs font-semibold text-[var(--wise-accent-text)] mb-2 tabular-nums hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--wise-accent-text)]"
              >
                Zoomer sur le schéma ({zoomPct}%)
              </button>

              {isDynamicActive ? (
                <svg
                  viewBox="0 0 520 190"
                  role={occlusionMode ? 'group' : 'img'}
                  aria-label={activeTitle}
                  style={{ transform: `scale(${zoomPct / 100})`, transformOrigin: 'top left' }}
                  className="w-full h-auto motion-reduce:transition-none"
                >
                  <defs>
                    <marker
                      id={arrowMarkerId}
                      viewBox="0 0 10 10"
                      refX="8"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--wise-accent)" />
                    </marker>
                  </defs>

                  {dynamicEdges.map((edge, idx) => {
                    const fromKey = edge.from_id || edge.from || '';
                    const toKey = edge.to_id || edge.to || '';
                    const src = dynamicNodes.find((n) => n.id === fromKey || n.label === fromKey);
                    const dst = dynamicNodes.find((n) => n.id === toKey || n.label === toKey);
                    if (!src || !dst) return null;
                    const midX = (src.cx + dst.cx) / 2;
                    const midY = (src.cy + dst.cy) / 2 - 6;
                    const edgeDimmed = activeLayerNodeSet
                      ? !activeLayerNodeSet.has(src.id) && !activeLayerNodeSet.has(dst.id)
                      : false;
                    return (
                      <g
                        key={`${fromKey}-${toKey}-${idx}`}
                        className={`${
                          edgeDimmed ? 'opacity-35' : 'opacity-100'
                        } transition-opacity motion-reduce:transition-none`}
                      >
                        <line
                          x1={src.cx}
                          y1={src.cy}
                          x2={dst.cx}
                          y2={dst.cy}
                          stroke="var(--wise-accent)"
                          strokeWidth="1.75"
                          markerEnd={`url(#${arrowMarkerId})`}
                          opacity="0.85"
                        />
                        {edge.label ? (
                          <text
                            x={midX}
                            y={midY}
                            textAnchor="middle"
                            fill="var(--wise-t2)"
                            fontSize="9.5"
                            fontWeight="600"
                          >
                            {edge.label}
                          </text>
                        ) : null}
                      </g>
                    );
                  })}

                  {dynamicNodes.map((node, idx) => {
                    const x = node.cx - node.w / 2;
                    const y = node.cy - node.h / 2;
                    const isTerminal = idx === dynamicNodes.length - 1;
                    const isDimmed = activeLayerNodeSet ? !activeLayerNodeSet.has(node.id) : false;
                    const isOccluded = occlusionMode && !revealedSet.has(node.id);
                    const displayLabel = isOccluded ? '[ ? · cliquer ]' : node.label;
                    const layerOpacityClass = isDimmed ? 'opacity-35' : 'opacity-100';

                    const nodeContent = (
                      <>
                        <rect
                          x={x}
                          y={y}
                          width={node.w}
                          height={node.h}
                          rx="10"
                          fill={isOccluded ? 'var(--wise-s3)' : 'var(--wise-s2)'}
                          stroke={
                            isOccluded
                              ? 'var(--wise-accent)'
                              : isTerminal
                              ? 'var(--wise-success)'
                              : 'var(--wise-cyan)'
                          }
                          strokeWidth="2"
                          strokeDasharray={isOccluded ? '4 2' : undefined}
                        />
                        <text
                          x={node.cx}
                          y={node.cy + 4}
                          textAnchor="middle"
                          fill={isOccluded ? 'var(--wise-accent-text)' : 'var(--wise-t1)'}
                          fontSize="10.5"
                          fontWeight="600"
                        >
                          {displayLabel}
                        </text>
                      </>
                    );

                    if (occlusionMode) {
                      return (
                        <g
                          key={node.id}
                          role="button"
                          tabIndex={0}
                          aria-label={
                            isOccluded
                              ? `Révéler la légende masquée ${idx + 1}`
                              : `Légende révélée : ${node.label}`
                          }
                          onClick={() => revealNode(node.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              revealNode(node.id);
                            }
                          }}
                          className={`${layerOpacityClass} cursor-pointer transition-opacity motion-reduce:transition-none`}
                        >
                          {nodeContent}
                        </g>
                      );
                    }

                    return (
                      <g
                        key={node.id}
                        className={`${layerOpacityClass} transition-opacity motion-reduce:transition-none`}
                      >
                        {nodeContent}
                      </g>
                    );
                  })}
                </svg>
              ) : (
                <svg
                  viewBox="0 0 520 150"
                  role={occlusionMode ? 'group' : 'img'}
                  aria-label={activeTitle}
                  style={{ transform: `scale(${zoomPct / 100})`, transformOrigin: 'top left' }}
                  className="w-full h-auto motion-reduce:transition-none"
                >
                  {fallbackDiagram.kind === 'graph_curve' ? (
                    <g>
                      <line x1="30" y1="125" x2="490" y2="125" stroke="currentColor" strokeWidth="1.5" opacity="0.5" />
                      <line x1="60" y1="15" x2="60" y2="135" stroke="currentColor" strokeWidth="1.5" opacity="0.5" />
                      <path
                        d="M 60 115 Q 190 15 320 75 T 470 25"
                        fill="none"
                        stroke="var(--wise-cyan)"
                        strokeWidth="3"
                      />
                      {fallbackNodeSpecs.map((node, idx) => {
                        const coords = [
                          { cx: 95, cy: 108, tx: 105, ty: 112 },
                          { cx: 195, cy: 52, tx: 206, ty: 48 },
                          { cx: 335, cy: 74, tx: 346, ty: 70 },
                        ][idx] || { cx: 195, cy: 52, tx: 206, ty: 48 };
                        const isDimmed = activeLayerNodeSet ? !activeLayerNodeSet.has(node.id) : false;
                        const isOccluded = occlusionMode && !revealedSet.has(node.id);
                        const displayLabel = isOccluded ? '[ ? · cliquer ]' : node.label;
                        const layerOpacityClass = isDimmed ? 'opacity-35' : 'opacity-100';

                        const inner = (
                          <>
                            <circle
                              cx={coords.cx}
                              cy={coords.cy}
                              r="5"
                              fill={idx === 1 ? 'var(--wise-success)' : 'var(--wise-accent)'}
                            />
                            <text
                              x={coords.tx}
                              y={coords.ty}
                              fill={isOccluded ? 'var(--wise-accent-text)' : 'currentColor'}
                              fontSize="11"
                              fontWeight={isOccluded ? '600' : '500'}
                            >
                              {displayLabel}
                            </text>
                          </>
                        );

                        if (occlusionMode) {
                          return (
                            <g
                              key={node.id}
                              role="button"
                              tabIndex={0}
                              aria-label={
                                isOccluded
                                  ? `Révéler la légende masquée ${idx + 1}`
                                  : `Légende révélée : ${node.label}`
                              }
                              onClick={() => revealNode(node.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  revealNode(node.id);
                                }
                              }}
                              className={`${layerOpacityClass} cursor-pointer transition-opacity motion-reduce:transition-none`}
                            >
                              {inner}
                            </g>
                          );
                        }

                        return (
                          <g
                            key={node.id}
                            className={`${layerOpacityClass} transition-opacity motion-reduce:transition-none`}
                          >
                            {inner}
                          </g>
                        );
                      })}
                    </g>
                  ) : (
                    fallbackNodeSpecs.map((node, idx) => {
                      const boxWidth = Math.floor(460 / fallbackNodeSpecs.length);
                      const x = 20 + idx * (boxWidth + 12);
                      const isDimmed = activeLayerNodeSet ? !activeLayerNodeSet.has(node.id) : false;
                      const isOccluded = occlusionMode && !revealedSet.has(node.id);
                      const displayLabel = isOccluded ? '[ ? · cliquer ]' : node.label;
                      const layerOpacityClass = isDimmed ? 'opacity-35' : 'opacity-100';

                      const inner = (
                        <>
                          <rect
                            x={x}
                            y="32"
                            width={boxWidth}
                            height="76"
                            rx="10"
                            fill={isOccluded ? 'var(--wise-s2)' : 'none'}
                            stroke={
                              isOccluded
                                ? 'var(--wise-accent)'
                                : idx === fallbackNodeSpecs.length - 1
                                ? 'var(--wise-success)'
                                : 'var(--wise-cyan)'
                            }
                            strokeWidth="2"
                            strokeDasharray={isOccluded ? '4 2' : undefined}
                          />
                          <text
                            x={x + 10}
                            y="74"
                            fill={isOccluded ? 'var(--wise-accent-text)' : 'currentColor'}
                            fontSize="11"
                            fontWeight="600"
                          >
                            {displayLabel}
                          </text>
                        </>
                      );

                      if (occlusionMode) {
                        return (
                          <g
                            key={node.id}
                            role="button"
                            tabIndex={0}
                            aria-label={
                              isOccluded
                                ? `Révéler la légende masquée ${idx + 1}`
                                : `Légende révélée : ${node.label}`
                            }
                            onClick={() => revealNode(node.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                revealNode(node.id);
                              }
                            }}
                            className={`${layerOpacityClass} cursor-pointer transition-opacity motion-reduce:transition-none`}
                          >
                            {inner}
                          </g>
                        );
                      }

                      return (
                        <g
                          key={node.id}
                          className={`${layerOpacityClass} transition-opacity motion-reduce:transition-none`}
                        >
                          {inner}
                        </g>
                      );
                    })
                  )}
                </svg>
              )}
            </div>

            <p className="text-xs text-[var(--wise-t3)]">{activeCaption}</p>
            {dynamicPayload && dynamicNodes.some((n) => Boolean(n.detail || n.description)) ? (
              <ul className="space-y-1 list-none p-0 m-0 text-xs text-[var(--wise-t2)]">
                {dynamicNodes.map((n) => {
                  if (!(n.detail || n.description)) return null;
                  const isOccluded = occlusionMode && !revealedSet.has(n.id);
                  return (
                    <li key={`${n.id}-detail`}>
                      <strong className="text-[var(--wise-t1)]">
                        {isOccluded ? '[ ? · masqué ]' : n.label} :
                      </strong>{' '}
                      {isOccluded ? 'Cliquez sur le nœud correspondant pour révéler.' : n.detail || n.description}
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {activeFormula ? (
              <p className="rounded-[var(--wise-r-control)] bg-[var(--wise-s1)] px-3 py-2 text-xs font-mono text-[var(--wise-accent-text)] border border-[var(--wise-b2)]">
                {activeFormula}
              </p>
            ) : null}
            {dynamicPayload?.citations && dynamicPayload.citations.length > 0 ? (
              <div className="rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s1)] p-2.5 space-y-1.5 text-xs">
                <p className="font-semibold text-[var(--wise-t2)]">
                  Sources du schéma ({dynamicPayload.citations.length})
                </p>
                <ul className="space-y-1 list-none p-0 m-0">
                  {dynamicPayload.citations.map((cit, cIdx) => (
                    <li
                      key={cit.source_block_id || `diag-cit-${cIdx}`}
                      className="text-[11px] text-[var(--wise-t3)]"
                    >
                      <span className="font-semibold text-[var(--wise-accent-text)]">
                        {cit.resource_title || 'Support de cours'}
                        {cit.page_number != null ? ` · p. ${cit.page_number}` : ''}
                      </span>
                      {cit.quote_text ? ` — « ${cit.quote_text} »` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>

        {/* Tab 2: Schémas en ligne (Wikimedia Commons) */}
        <div
          id={`${tabBaseId}-panel-online`}
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-tab-online`}
          hidden={activeTab !== 'online'}
          className="space-y-3"
        >
          <form onSubmit={(e) => void handleSearchOnline(e)} className="flex flex-wrap items-end gap-2">
            <Input
              label="Rechercher un schéma en ligne"
              srOnlyLabel
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Ex. mitose, appareil digestif, circuit (${subject})…`}
              wrapperClassName="flex-1 min-w-[200px]"
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={onlineBusy}
              isLoading={onlineBusy}
              className="min-h-[44px]"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              Chercher en ligne
            </Button>
          </form>

          {onlineError ? (
            <Alert variant="danger" className="text-xs">
              {onlineError}
            </Alert>
          ) : null}

          {previewOnline && previewUrl ? (
            <div className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[var(--wise-t1)]">{previewOnline.title}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPreviewOnline(null)}
                  className="min-h-[44px]"
                >
                  Fermer l&apos;aperçu
                </Button>
              </div>
              <button
                type="button"
                onClick={cycleClickZoom}
                aria-label={`Zoomer sur l'image ${previewOnline.title}`}
                className="w-full overflow-auto rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s1)] p-2 text-left"
              >
                <img
                  src={previewUrl}
                  alt={previewOnline.title}
                  referrerPolicy="no-referrer"
                  style={{ transform: `scale(${zoomPct / 100})`, transformOrigin: 'top left' }}
                  className="max-h-64 w-auto mx-auto rounded object-contain motion-reduce:transition-none"
                />
              </button>
              <p className="text-[11px] text-[var(--wise-t3)]">
                Licence : {previewOnline.license || previewOnline.license_name || 'Libre / Wikimedia Commons'}
                {previewOnline.author || previewOnline.attribution
                  ? ` · Auteur : ${previewOnline.author || previewOnline.attribution}`
                  : ''}
              </p>
            </div>
          ) : null}

          {!onlineSearched ? (
            <div className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b1)] bg-[var(--wise-s2)] p-4 text-xs text-[var(--wise-t3)] flex items-center gap-2.5">
              <Globe className="h-4 w-4 text-[var(--wise-accent-text)] shrink-0" aria-hidden="true" />
              <span>
                Recherchez des schémas libres sur Wikimedia Commons (avec licence, auteur et aperçu zoomable).
              </span>
            </div>
          ) : onlineItems.length === 0 && !onlineBusy ? (
            <p className="text-xs text-[var(--wise-t3)]">
              {onlineNotice || 'Aucun schéma en ligne trouvé pour cette requête. Essayez un terme plus général.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {onlineItems.map((item, idx) => {
                const thumbUrl = isSafeHttpUrl(item.thumb_url || item.thumbnail_url || item.image_url);
                const pageUrl = isSafeHttpUrl(item.page_url || item.source_url || item.image_url);
                const licenseLabel = item.license || item.license_name || 'Wikimedia Commons';
                const authorLabel = item.author || item.attribution;
                return (
                  <article
                    key={item.id || `${item.title}-${idx}`}
                    className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3 space-y-2 flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      {thumbUrl ? (
                        <button
                          type="button"
                          onClick={() => setPreviewOnline(item)}
                          aria-label={`Aperçu zoomable : ${item.title}`}
                          className="w-full overflow-hidden rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s1)] p-1.5 min-h-[44px]"
                        >
                          <img
                            src={thumbUrl}
                            alt={item.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="h-28 w-full object-contain"
                          />
                        </button>
                      ) : (
                        <div className="h-28 rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s1)] flex items-center justify-center text-[var(--wise-t3)]">
                          <ImageIcon className="h-6 w-6" aria-hidden="true" />
                        </div>
                      )}

                      <h3 className="text-xs font-bold text-[var(--wise-t1)] line-clamp-2">
                        {item.title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="success">{licenseLabel}</Badge>
                        {authorLabel ? (
                          <span className="text-[11px] text-[var(--wise-t3)] truncate">
                            {authorLabel}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {thumbUrl ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setPreviewOnline(item)}
                          className="min-h-[44px]"
                        >
                          <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                          Aperçu
                        </Button>
                      ) : null}
                      {pageUrl ? (
                        <a
                          href={pageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[44px] inline-flex items-center gap-1 rounded-[var(--wise-r-control)] px-2.5 text-xs font-semibold text-[var(--wise-accent-text)] hover:underline"
                        >
                          Source
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Tab 3: Labo STEM & PhET */}
        <div
          id={`${tabBaseId}-panel-lab`}
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-tab-lab`}
          hidden={activeTab !== 'lab'}
          className="space-y-3"
        >
          <InteractiveStemLab session={session} initialSubject={subject} />
        </div>
      </div>
    </FloatingWindow>
  );
}
