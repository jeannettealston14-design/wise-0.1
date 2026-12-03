'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Atom,
  BookOpen,
  CheckCircle2,
  Compass,
  ExternalLink,
  FlaskConical,
  HelpCircle,
  MonitorPlay,
  RefreshCw,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { Alert, Badge, Button, Input, ToneTab, type WiseTone } from '@/components/ui';
import { apiFetch, type UserSession } from '@/lib/api';

export type StemLabKind = 'titration' | 'ohm' | 'ballistics' | 'parabola' | 'phet';

export interface InteractiveStemLabProps {
  session?: UserSession;
  initialSubject?: string;
}

export interface PhetSimulationItem {
  id?: string;
  slug?: string;
  title?: string;
  title_fr?: string;
  name?: string;
  subject?: string;
  matiere?: string;
  level?: string;
  niveau?: string;
  education_level?: string;
  description?: string;
  description_fr?: string;
  url?: string;
  page_url?: string;
  sim_url?: string;
  phet_url?: string;
  embed_url?: string;
  license?: string;
  attribution?: string;
}

interface PhetCatalogResponse {
  items?: PhetSimulationItem[];
  simulations?: PhetSimulationItem[];
  results?: PhetSimulationItem[];
  catalog?: PhetSimulationItem[];
  notice?: string;
  license_notice?: string;
  license?: string;
  commercial_note?: string;
}

interface PredictOption {
  id: string;
  label: string;
  isCorrect: boolean;
  feedback: string;
}

interface PredictChallengeProps {
  question: string;
  options: PredictOption[];
  selectedId: string | null;
  onSelect: (optionId: string) => void;
  onReset: () => void;
}

const GRAVITY = 9.81;
const TITRATION_CB = 0.1;

function pickInitialLab(initialSubject?: string): StemLabKind {
  const norm = (initialSubject || '').toLowerCase();
  if (/chim|titrage|acide|ph|mol/.test(norm)) return 'titration';
  if (/math|analyse|alg|parabole|dériv|fonction/.test(norm)) return 'parabola';
  if (/balistique|méca|cinématique|trajectoire/.test(norm)) return 'ballistics';
  if (/phys|élec|ohm|circuit/.test(norm)) return 'ohm';
  return 'titration';
}

function toSafeHttpsUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function isSafePhetEmbedUrl(raw?: string | null): string | null {
  const safe = toSafeHttpsUrl(raw);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    if (
      parsed.hostname === 'phet.colorado.edu' &&
      parsed.pathname.startsWith('/sims/html/')
    ) {
      return safe;
    }
    return null;
  } catch {
    return null;
  }
}

export function computeStrongAcidBasePh(
  ca: number,
  va: number,
  vb: number,
  cb: number = TITRATION_CB
): number {
  const totalVolume = Math.max(0.001, va + vb);
  const netAcidConc = (ca * va - cb * vb) / totalVolume;
  const kw = 1e-14;
  const hPlus = (netAcidConc + Math.sqrt(netAcidConc * netAcidConc + 4 * kw)) / 2;
  const ph = -Math.log10(Math.max(1e-14, hPlus));
  return Math.max(0, Math.min(14, ph));
}

function PredictChallengeCard({
  question,
  options,
  selectedId,
  onSelect,
  onReset,
}: PredictChallengeProps) {
  const chosen = options.find((o) => o.id === selectedId) || null;

  return (
    <section
      aria-label="Défi Prédire avant manipulation"
      className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3.5 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-[var(--wise-accent-text)]" aria-hidden="true" />
          <Badge variant="brand">Défi Prédire · Testing Effect</Badge>
        </div>
        {chosen ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onReset}
            className="min-h-[44px]"
          >
            Nouvel essai
          </Button>
        ) : null}
      </div>

      <p className="text-xs font-semibold text-[var(--wise-t1)]">{question}</p>

      <div className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const isSelected = selectedId === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelect(opt.id)}
              className={`min-h-[44px] rounded-[var(--wise-r-control)] border px-3 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none ${
                isSelected
                  ? opt.isCorrect
                    ? 'border-[var(--wise-success)] bg-[var(--wise-s1)] text-[var(--wise-success)]'
                    : 'border-[var(--wise-warning)] bg-[var(--wise-s1)] text-[var(--wise-warning)]'
                  : 'border-[var(--wise-b2)] bg-[var(--wise-s1)] text-[var(--wise-t1)] hover:border-[var(--wise-accent)]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {chosen ? (
        <Alert
          variant={chosen.isCorrect ? 'success' : 'warning'}
          icon={chosen.isCorrect ? <CheckCircle2 className="h-4 w-4" /> : undefined}
          className="text-xs py-2"
        >
          {chosen.feedback}
        </Alert>
      ) : (
        <p className="text-[11px] text-[var(--wise-t3)]">
          Formule une hypothèse avant d&apos;ajuster les curseurs pour ancrer la loi physique ou mathématique.
        </p>
      )}
    </section>
  );
}

const LAB_BUTTONS: ReadonlyArray<{
  id: StemLabKind;
  label: string;
  shortLabel: string;
  tone: WiseTone;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'titration', label: 'Chimie : Titrage pH', shortLabel: 'Titrage pH', tone: 'rose', icon: FlaskConical },
  { id: 'ohm', label: "Physique : Loi d'Ohm", shortLabel: "Loi d'Ohm", tone: 'yellow', icon: Zap },
  { id: 'ballistics', label: 'Physique : Balistique', shortLabel: 'Balistique', tone: 'orange', icon: Compass },
  { id: 'parabola', label: 'Maths : Parabole & Dérivée', shortLabel: 'Parabole', tone: 'lime', icon: TrendingUp },
  { id: 'phet', label: 'Simulations PhET (FR)', shortLabel: 'PhET (FR)', tone: 'violet', icon: Atom },
];

export function InteractiveStemLab({ session, initialSubject = '' }: InteractiveStemLabProps) {
  const [activeLab, setActiveLab] = useState<StemLabKind>(() => pickInitialLab(initialSubject));
  const [predictions, setPredictions] = useState<Record<string, string | null>>({});

  // 1. Titration state
  const [ca, setCa] = useState(0.1);
  const [va, setVa] = useState(20);
  const [vb, setVb] = useState(10);

  // 2. Ohm state
  const [voltage, setVoltage] = useState(12);
  const [resistance, setResistance] = useState(40);

  // 3. Ballistics state
  const [v0, setV0] = useState(24);
  const [angleDeg, setAngleDeg] = useState(45);

  // 4. Parabola state
  const [coefA, setCoefA] = useState(1);
  const [coefB, setCoefB] = useState(-2);
  const [coefC, setCoefC] = useState(-3);

  // 5. PhET catalog state
  const [phetSubject, setPhetSubject] = useState(initialSubject);
  const [phetItems, setPhetItems] = useState<PhetSimulationItem[]>([]);
  const [phetBusy, setPhetBusy] = useState(false);
  const [phetError, setPhetError] = useState<string | null>(null);
  const [phetLoaded, setPhetLoaded] = useState(false);
  const [phetNotice, setPhetNotice] = useState<string | null>(null);
  const [activeEmbedKey, setActiveEmbedKey] = useState<string | null>(null);

  const baseId = useId();
  const parabolaClipId = useId();
  const tabRefs = useRef<Partial<Record<StemLabKind, HTMLButtonElement | null>>>({});
  const phetEmbedEnabled = process.env.NEXT_PUBLIC_ENABLE_PHET_EMBED === 'true';

  useEffect(() => {
    setActiveLab(pickInitialLab(initialSubject));
    setPhetSubject(initialSubject);
    setPhetLoaded(false);
    setActiveEmbedKey(null);
  }, [initialSubject]);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const order = LAB_BUTTONS.map((l) => l.id);
    const idx = order.indexOf(activeLab);
    let next: StemLabKind | null = null;
    if (e.key === 'ArrowRight') next = order[(idx + 1) % order.length];
    else if (e.key === 'ArrowLeft') next = order[(idx - 1 + order.length) % order.length];
    else if (e.key === 'Home') next = order[0];
    else if (e.key === 'End') next = order[order.length - 1];
    if (next) {
      e.preventDefault();
      setActiveLab(next);
      tabRefs.current[next]?.focus();
    }
  };

  const setLabPrediction = (lab: StemLabKind, optionId: string | null) => {
    setPredictions((prev) => ({ ...prev, [lab]: optionId }));
  };

  // --- Lab 1 calculations ---
  const veq = (ca * va) / TITRATION_CB;
  const maxVb = Math.max(40, Math.ceil((veq * 1.5) / 5) * 5);
  useEffect(() => {
    if (vb > maxVb) {
      setVb(maxVb);
    }
  }, [maxVb, vb]);
  const clampedVb = Math.min(vb, maxVb);
  const currentPh = computeStrongAcidBasePh(ca, va, clampedVb, TITRATION_CB);

  const titrationPath = useMemo(() => {
    const x0 = 48;
    const x1 = 492;
    const y0 = 18;
    const y1 = 188;
    const mapX = (vol: number) => x0 + (vol / maxVb) * (x1 - x0);
    const mapY = (phVal: number) => y1 - (phVal / 14) * (y1 - y0);

    const sampleVols = new Set<number>();
    const step = maxVb / 80;
    for (let i = 0; i <= 80; i += 1) {
      sampleVols.add(Number((i * step).toFixed(2)));
    }
    for (const delta of [-0.25, -0.05, 0, 0.05, 0.25]) {
      const candidate = veq + delta;
      if (candidate >= 0 && candidate <= maxVb) {
        sampleVols.add(Number(candidate.toFixed(3)));
      }
    }
    const sortedVols = Array.from(sampleVols).sort((a, b) => a - b);
    return sortedVols
      .map((vol, idx) => {
        const phVal = computeStrongAcidBasePh(ca, va, vol, TITRATION_CB);
        const cmd = idx === 0 ? 'M' : 'L';
        return `${cmd} ${mapX(vol).toFixed(1)} ${mapY(phVal).toFixed(1)}`;
      })
      .join(' ');
  }, [ca, maxVb, va, veq]);

  // --- Lab 2 calculations ---
  const currentAmp = voltage / resistance;
  const powerWatt = voltage * currentAmp;

  // --- Lab 3 calculations ---
  const rad = (angleDeg * Math.PI) / 180;
  const vx = v0 * Math.cos(rad);
  const vy = v0 * Math.sin(rad);
  const flightTime = (2 * vy) / GRAVITY;
  const hMax = (vy * vy) / (2 * GRAVITY);
  const ballisticRange = (v0 * v0 * Math.sin(2 * rad)) / GRAVITY;

  const ballisticPath = useMemo(() => {
    const x0 = 46;
    const x1 = 492;
    const y0 = 20;
    const y1 = 188;
    const worldMaxX = 170;
    const worldMaxY = 85;
    const mapX = (xMeters: number) => x0 + (Math.min(worldMaxX, xMeters) / worldMaxX) * (x1 - x0);
    const mapY = (yMeters: number) => y1 - (Math.max(0, Math.min(worldMaxY, yMeters)) / worldMaxY) * (y1 - y0);

    const steps = 44;
    const pts: string[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const t = (i / steps) * flightTime;
      const x = vx * t;
      const y = Math.max(0, vy * t - 0.5 * GRAVITY * t * t);
      pts.push(`${i === 0 ? 'M' : 'L'} ${mapX(x).toFixed(1)} ${mapY(y).toFixed(1)}`);
    }
    return pts.join(' ');
  }, [flightTime, vx, vy]);

  // --- Lab 4 calculations ---
  const delta = coefB * coefB - 4 * coefA * coefC;
  const vertexX = -coefB / (2 * coefA);
  const vertexY = coefA * vertexX * vertexX + coefB * vertexX + coefC;
  const realRoots = useMemo(() => {
    if (delta > 1e-9) {
      const sqrtD = Math.sqrt(delta);
      const r1 = (-coefB - sqrtD) / (2 * coefA);
      const r2 = (-coefB + sqrtD) / (2 * coefA);
      return [Math.min(r1, r2), Math.max(r1, r2)];
    }
    if (Math.abs(delta) <= 1e-9) {
      return [vertexX];
    }
    return [] as number[];
  }, [coefA, coefB, delta, vertexX]);

  const { parabolaPath, derivativePath } = useMemo(() => {
    const x0 = 42;
    const x1 = 496;
    const y0 = 16;
    const y1 = 192;
    const mapX = (xVal: number) => x0 + ((xVal + 6) / 12) * (x1 - x0);
    const mapY = (yVal: number) => y1 - ((yVal + 12) / 24) * (y1 - y0);

    const pPoints: string[] = [];
    const steps = 72;
    for (let i = 0; i <= steps; i += 1) {
      const xVal = -6 + (i / steps) * 12;
      const yVal = coefA * xVal * xVal + coefB * xVal + coefC;
      pPoints.push(`${i === 0 ? 'M' : 'L'} ${mapX(xVal).toFixed(1)} ${mapY(yVal).toFixed(1)}`);
    }

    const dLeft = 2 * coefA * -6 + coefB;
    const dRight = 2 * coefA * 6 + coefB;
    const dPath = `M ${mapX(-6).toFixed(1)} ${mapY(dLeft).toFixed(1)} L ${mapX(6).toFixed(1)} ${mapY(dRight).toFixed(1)}`;

    return { parabolaPath: pPoints.join(' '), derivativePath: dPath };
  }, [coefA, coefB, coefC]);

  // --- Lab 5: PhET fetch ---
  const loadPhetCatalog = useCallback(
    async (subjectQuery: string) => {
      if (!session) {
        setPhetError('Connectez-vous avec une session active pour charger le catalogue PhET (FR).');
        setPhetLoaded(true);
        return;
      }
      setPhetBusy(true);
      setPhetError(null);
      setActiveEmbedKey(null);
      try {
        const res = await apiFetch<PhetSimulationItem[] | PhetCatalogResponse>(
          `/diagrams/phet-catalog?subject=${encodeURIComponent(subjectQuery.trim())}`,
          {
            token: session.access_token,
            orgId: session.user.active_org_id,
          }
        );
        const list = Array.isArray(res)
          ? res
          : res.items || res.simulations || res.results || res.catalog || [];
        setPhetItems(list);
        if (!Array.isArray(res)) {
          const combinedNotice = [res.license_notice || res.notice, res.commercial_note]
            .filter(Boolean)
            .join(' — ');
          setPhetNotice(combinedNotice || null);
        } else {
          setPhetNotice(null);
        }
        setPhetLoaded(true);
      } catch (err: unknown) {
        setPhetError(
          err instanceof Error
            ? err.message
            : 'Catalogue PhET momentanément indisponible (mode hors-ligne).'
        );
        setPhetItems([]);
        setPhetLoaded(true);
      } finally {
        setPhetBusy(false);
      }
    },
    [session]
  );

  useEffect(() => {
    if (activeLab === 'phet' && session && !phetLoaded && !phetBusy) {
      void loadPhetCatalog(phetSubject);
    }
  }, [activeLab, loadPhetCatalog, phetBusy, phetLoaded, phetSubject, session]);

  return (
    <div className="space-y-4" data-testid="interactive-stem-lab">
      {/* Lab selector */}
      <div
        role="tablist"
        aria-label="Sélecteur de mini-laboratoires STEM et PhET"
        className="flex flex-wrap gap-1.5 rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-1.5"
      >
        {LAB_BUTTONS.map((lab) => {
          const Icon = lab.icon;
          const isSelected = activeLab === lab.id;
          return (
            <ToneTab
              key={lab.id}
              ref={(el) => {
                tabRefs.current[lab.id] = el;
              }}
              id={`${baseId}-tab-${lab.id}`}
              variant="pill"
              tone={lab.tone}
              active={isSelected}
              icon={<Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              role="tab"
              tabIndex={isSelected ? 0 : -1}
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel-${lab.id}`}
              onClick={() => setActiveLab(lab.id)}
              onKeyDown={handleTabKeyDown}
              className="motion-reduce:transition-none"
            >
              {lab.label}
            </ToneTab>
          );
        })}
      </div>

      {/* 1. CHIMIE — TITRAGE pH */}
      <div
        id={`${baseId}-panel-titration`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-titration`}
        hidden={activeLab !== 'titration'}
        className="space-y-3"
      >
        <PredictChallengeCard
          question={`Prédiction : pour ce titrage acide fort / base forte (Ca=${ca.toFixed(2)} mol/L, Va=${va} mL, Cb=0,10 mol/L), quel est le pH à l'équivalence (Veq = ${veq.toFixed(1)} mL) ?`}
          selectedId={predictions.titration ?? null}
          onSelect={(optId) => setLabPrediction('titration', optId)}
          onReset={() => setLabPrediction('titration', null)}
          options={[
            {
              id: 'ph7',
              label: 'pH = 7,0 (neutre)',
              isCorrect: true,
              feedback: `Exact ! Entre un acide fort et une base forte, les ions spectateurs ne s'hydrolysent pas : à Vb = Veq = ${veq.toFixed(1)} mL, pH = 7,00 à 25 °C.`,
            },
            {
              id: 'ph1',
              label: 'pH = 1,0 (acide)',
              isCorrect: false,
              feedback: "À l'équivalence, tout l'acide initial a réagi avec la base versée : il n'y a plus d'excès de H₃O⁺.",
            },
            {
              id: 'ph12',
              label: 'pH = 12,5 (basique)',
              isCorrect: false,
              feedback: "Un pH basique correspond à un excès de base forte (Vb > Veq) ou au titrage d'un acide faible.",
            },
          ]}
        />

        <div className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-[var(--wise-t1)]">
              Courbe pH(Vb) — Titrage acide fort / base forte (Cb = 0,10 mol/L)
            </h4>
            <div className="flex flex-wrap gap-1.5 text-xs tabular-nums">
              <Badge variant="brand">Veq = {veq.toFixed(1)} mL</Badge>
              <Badge variant="success">pH = {currentPh.toFixed(2)}</Badge>
            </div>
          </div>

          <svg
            viewBox="0 0 520 220"
            role="img"
            aria-label={`Courbe de titrage pH en fonction du volume versé Vb, Veq = ${veq.toFixed(1)} millilitres, pH actuel = ${currentPh.toFixed(2)}`}
            className="w-full h-auto text-[var(--wise-t1)]"
          >
            {/* Indicator colored band pH 6.0 - 7.6 */}
            <rect
              x="48"
              y={188 - (7.6 / 14) * 170}
              width="444"
              height={((7.6 - 6.0) / 14) * 170}
              fill="var(--wise-warning)"
              fillOpacity="0.18"
            />
            <text x="54" y={188 - (7.6 / 14) * 170 + 11} fill="var(--wise-warning)" fontSize="9.5" fontWeight="600">
              Zone indicateur BBT (pH 6,0–7,6)
            </text>

            {/* Axes & grid */}
            <line x1="48" y1="18" x2="48" y2="188" stroke="currentColor" strokeWidth="1.5" opacity="0.6" />
            <line x1="48" y1="188" x2="492" y2="188" stroke="currentColor" strokeWidth="1.5" opacity="0.6" />
            <line
              x1="48"
              y1={188 - (7 / 14) * 170}
              x2="492"
              y2={188 - (7 / 14) * 170}
              stroke="var(--wise-b2)"
              strokeDasharray="4 4"
              strokeWidth="1"
            />
            {[0, 7, 14].map((phTick) => (
              <text
                key={phTick}
                x="40"
                y={188 - (phTick / 14) * 170 + 4}
                textAnchor="end"
                fill="var(--wise-t3)"
                fontSize="10"
              >
                {phTick}
              </text>
            ))}
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const vTick = Math.round(frac * maxVb);
              return (
                <text
                  key={vTick}
                  x={48 + (vTick / maxVb) * 444}
                  y="204"
                  textAnchor="middle"
                  fill="var(--wise-t3)"
                  fontSize="10"
                >
                  {vTick} mL
                </text>
              );
            })}

            {/* Equivalence line */}
            {veq >= 0 && veq <= maxVb ? (
              <g>
                <line
                  x1={48 + (veq / maxVb) * 444}
                  y1="18"
                  x2={48 + (veq / maxVb) * 444}
                  y2="188"
                  stroke="var(--wise-success)"
                  strokeDasharray="5 3"
                  strokeWidth="1.5"
                />
                <circle
                  cx={48 + (veq / maxVb) * 444}
                  cy={188 - (7 / 14) * 170}
                  r="4.5"
                  fill="var(--wise-success)"
                />
              </g>
            ) : null}

            {/* pH curve */}
            <path d={titrationPath} fill="none" stroke="var(--wise-accent)" strokeWidth="2.75" />

            {/* Current measurement marker */}
            <circle
              cx={48 + (clampedVb / maxVb) * 444}
              cy={188 - (currentPh / 14) * 170}
              r="6"
              fill="var(--wise-accent)"
              stroke="var(--wise-s1)"
              strokeWidth="2"
            />
          </svg>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label htmlFor={`${baseId}-ca`} className="flex justify-between font-semibold text-[var(--wise-t2)]">
                <span>Concentration Ca</span>
                <span className="font-mono tabular-nums">{ca.toFixed(2)} mol/L</span>
              </label>
              <input
                id={`${baseId}-ca`}
                type="range"
                min="0.05"
                max="0.20"
                step="0.01"
                value={ca}
                onChange={(e) => setCa(Number(e.target.value))}
                className="min-h-[44px] w-full accent-[var(--wise-accent)]"
              />
            </div>

            <div>
              <label htmlFor={`${baseId}-va`} className="flex justify-between font-semibold text-[var(--wise-t2)]">
                <span>Volume initial Va</span>
                <span className="font-mono tabular-nums">{va} mL</span>
              </label>
              <input
                id={`${baseId}-va`}
                type="range"
                min="10"
                max="30"
                step="1"
                value={va}
                onChange={(e) => setVa(Number(e.target.value))}
                className="min-h-[44px] w-full accent-[var(--wise-accent)]"
              />
            </div>

            <div>
              <label htmlFor={`${baseId}-vb`} className="flex justify-between font-semibold text-[var(--wise-t2)]">
                <span>Base versée Vb</span>
                <span className="font-mono tabular-nums">{clampedVb.toFixed(1)} mL</span>
              </label>
              <input
                id={`${baseId}-vb`}
                type="range"
                min="0"
                max={maxVb}
                step="0.5"
                value={clampedVb}
                onChange={(e) => setVb(Number(e.target.value))}
                className="min-h-[44px] w-full accent-[var(--wise-accent)]"
              />
            </div>
          </div>

          <p className="text-xs font-mono text-[var(--wise-t2)] rounded-[var(--wise-r-control)] bg-[var(--wise-s2)] px-3 py-2 border border-[var(--wise-b1)] tabular-nums">
            Veq = (Ca · Va) / Cb = {veq.toFixed(1)} mL ·{' '}
            {Math.abs(clampedVb - veq) <= 0.1
              ? 'Équivalence atteinte (n_acide = n_base)'
              : clampedVb < veq
              ? 'Avant équivalence (excès H₃O⁺)'
              : 'Après équivalence (excès HO⁻)'}
          </p>
        </div>
      </div>

      {/* 2. PHYSIQUE — LOI D'OHM & CIRCUIT DC */}
      <div
        id={`${baseId}-panel-ohm`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-ohm`}
        hidden={activeLab !== 'ohm'}
        className="space-y-3"
      >
        <PredictChallengeCard
          question={`Prédiction : à tension U = ${voltage.toFixed(1)} V constante, si on double la résistance R (${resistance} Ω → ${resistance * 2} Ω), comment varie l'intensité I ?`}
          selectedId={predictions.ohm ?? null}
          onSelect={(optId) => setLabPrediction('ohm', optId)}
          onReset={() => setLabPrediction('ohm', null)}
          options={[
            {
              id: 'half',
              label: 'Elle est divisée par 2 (I / 2)',
              isCorrect: true,
              feedback: "Exact ! D'après U = R · I, l'intensité I = U / R est inversement proportionnelle à R.",
            },
            {
              id: 'double',
              label: 'Elle double (2 · I)',
              isCorrect: false,
              feedback: 'Attention : une résistance plus grande freine davantage le passage du courant.',
            },
            {
              id: 'same',
              label: 'Elle reste identique',
              isCorrect: false,
              feedback: 'Non, I dépend directement du rapport U / R : seul U reste constant ici.',
            },
          ]}
        />

        <div className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-[var(--wise-t1)]">
              Circuit DC Générateur — Dipôle ohmique R (Loi d&apos;Ohm)
            </h4>
            <div className="flex flex-wrap gap-1.5 text-xs tabular-nums">
              <Badge variant="brand">I = {currentAmp.toFixed(2)} A</Badge>
              <Badge variant="warning">P = {powerWatt.toFixed(2)} W</Badge>
            </div>
          </div>

          <svg
            viewBox="0 0 520 210"
            role="img"
            aria-label={`Circuit électrique DC avec dipôle ohmique : tension ${voltage.toFixed(1)} volts, résistance ${resistance} ohms, intensité ${currentAmp.toFixed(2)} ampères, puissance Joule ${powerWatt.toFixed(2)} watts`}
            className="w-full h-auto text-[var(--wise-t1)]"
          >
            {/* Closed loop wires reacting to I */}
            <rect
              x="92"
              y="44"
              width="336"
              height="122"
              rx="10"
              fill="none"
              stroke="var(--wise-t2)"
              strokeWidth={Math.min(4.5, 1.5 + currentAmp * 1.2)}
            />

            {/* Battery on left branch */}
            <rect x="74" y="84" width="36" height="44" fill="var(--wise-s1)" />
            <line x1="78" y1="98" x2="106" y2="98" stroke="var(--wise-accent)" strokeWidth="3.5" />
            <line x1="84" y1="114" x2="100" y2="114" stroke="var(--wise-t1)" strokeWidth="2.5" />
            <text x="64" y="96" textAnchor="end" fill="var(--wise-accent-text)" fontSize="11" fontWeight="700">
              +
            </text>
            <text x="64" y="118" textAnchor="end" fill="var(--wise-t3)" fontSize="11" fontWeight="700">
              −
            </text>
            <text x="20" y="109" fill="var(--wise-t1)" fontSize="11" fontWeight="600">
              U = {voltage.toFixed(1)} V
            </text>

            {/* Ohmic resistor R on top branch with Joule thermal halo */}
            <rect
              x="198"
              y="24"
              width="124"
              height="40"
              rx="10"
              fill="var(--wise-warning)"
              fillOpacity={Math.min(0.4, 0.08 + powerWatt / 120)}
            />
            <rect x="205" y="30" width="110" height="28" rx="6" fill="var(--wise-s2)" stroke="var(--wise-accent)" strokeWidth="2" />
            <text x="260" y="48" textAnchor="middle" fill="var(--wise-t1)" fontSize="11" fontWeight="700">
              R = {resistance} Ω
            </text>
            <text x="260" y="16" textAnchor="middle" fill="var(--wise-warning)" fontSize="10" fontWeight="600">
              P_Joule = R·I² = {powerWatt.toFixed(1)} W
            </text>

            {/* Ideal Voltmeter V in parallel / right branch readout */}
            <circle cx="428" cy="105" r="17" fill="var(--wise-s1)" stroke="var(--wise-accent)" strokeWidth="2.2" />
            <text x="428" y="109" textAnchor="middle" fill="var(--wise-accent-text)" fontSize="12" fontWeight="700">
              I
            </text>
            <text x="454" y="102" fill="var(--wise-t1)" fontSize="11" fontWeight="600">
              Dipôle R
            </text>
            <text x="454" y="117" fill="var(--wise-t3)" fontSize="10">
              U = R·I
            </text>

            {/* Ammeter & current arrow on bottom branch */}
            <circle cx="260" cy="166" r="17" fill="var(--wise-s1)" stroke="var(--wise-success)" strokeWidth="2.2" />
            <text x="260" y="170" textAnchor="middle" fill="var(--wise-success)" fontSize="12" fontWeight="700">
              A
            </text>
            <text x="260" y="198" textAnchor="middle" fill="var(--wise-t1)" fontSize="11" fontWeight="600">
              I = {currentAmp.toFixed(2)} A ({Math.round(currentAmp * 1000)} mA)
            </text>
          </svg>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label htmlFor={`${baseId}-u`} className="flex justify-between font-semibold text-[var(--wise-t2)]">
                <span>Tension U</span>
                <span className="font-mono tabular-nums">{voltage.toFixed(1)} V</span>
              </label>
              <input
                id={`${baseId}-u`}
                type="range"
                min="1"
                max="24"
                step="0.5"
                value={voltage}
                onChange={(e) => setVoltage(Number(e.target.value))}
                className="min-h-[44px] w-full accent-[var(--wise-accent)]"
              />
            </div>

            <div>
              <label htmlFor={`${baseId}-r`} className="flex justify-between font-semibold text-[var(--wise-t2)]">
                <span>Résistance R</span>
                <span className="font-mono tabular-nums">{resistance} Ω</span>
              </label>
              <input
                id={`${baseId}-r`}
                type="range"
                min="5"
                max="200"
                step="5"
                value={resistance}
                onChange={(e) => setResistance(Number(e.target.value))}
                className="min-h-[44px] w-full accent-[var(--wise-accent)]"
              />
            </div>
          </div>

          <p className="text-xs font-mono text-[var(--wise-t2)] rounded-[var(--wise-r-control)] bg-[var(--wise-s2)] px-3 py-2 border border-[var(--wise-b1)] tabular-nums">
            U = R · I ⇒ I = {voltage.toFixed(1)} / {resistance} = {currentAmp.toFixed(3)} A · P_Joule = U · I = R · I² ={' '}
            {powerWatt.toFixed(2)} W
          </p>
        </div>
      </div>

      {/* 3. PHYSIQUE — BALISTIQUE */}
      <div
        id={`${baseId}-panel-ballistics`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-ballistics`}
        hidden={activeLab !== 'ballistics'}
        className="space-y-3"
      >
        <PredictChallengeCard
          question={`Prédiction : sans frottement de l'air (g = 9,81 m/s²), quel angle θ maximise la portée horizontale R pour v₀ = ${v0} m/s ?`}
          selectedId={predictions.ballistics ?? null}
          onSelect={(optId) => setLabPrediction('ballistics', optId)}
          onReset={() => setLabPrediction('ballistics', null)}
          options={[
            {
              id: '45',
              label: 'θ = 45°',
              isCorrect: true,
              feedback: 'Exact ! R = v₀² · sin(2θ) / g atteint son maximum lorsque sin(2θ) = 1, soit 2θ = 90° ⇒ θ = 45°.',
            },
            {
              id: '30',
              label: 'θ = 30°',
              isCorrect: false,
              feedback: 'À 30°, le projectile va plus vite horizontalement mais retombe trop vite (même portée qu’à 60°).',
            },
            {
              id: '75',
              label: 'θ = 75°',
              isCorrect: false,
              feedback: 'Un tir très incliné augmente la flèche h_max mais réduit fortement la composante horizontale vx.',
            },
          ]}
        />

        <div className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-[var(--wise-t1)]">
              Trajectoire parabolique y(x) — Champ de pesanteur g = 9,81 m/s²
            </h4>
            <div className="flex flex-wrap gap-1.5 text-xs tabular-nums">
              <Badge variant="brand">Portée R = {ballisticRange.toFixed(1)} m</Badge>
              <Badge variant="success">Flèche h_max = {hMax.toFixed(1)} m</Badge>
              <Badge variant="neutral">T = {flightTime.toFixed(2)} s</Badge>
            </div>
          </div>

          <svg
            viewBox="0 0 520 220"
            role="img"
            aria-label={`Trajectoire balistique : portée ${ballisticRange.toFixed(1)} mètres, hauteur maximale ${hMax.toFixed(1)} mètres, temps de vol ${flightTime.toFixed(2)} secondes`}
            className="w-full h-auto text-[var(--wise-t1)]"
          >
            {/* Axes */}
            <line x1="46" y1="20" x2="46" y2="188" stroke="currentColor" strokeWidth="1.5" opacity="0.6" />
            <line x1="46" y1="188" x2="492" y2="188" stroke="currentColor" strokeWidth="1.5" opacity="0.6" />
            {[0, 40, 80, 120, 160].map((xM) => (
              <text
                key={xM}
                x={46 + (xM / 170) * 446}
                y="204"
                textAnchor="middle"
                fill="var(--wise-t3)"
                fontSize="10"
              >
                {xM} m
              </text>
            ))}
            {[0, 20, 40, 60, 80].map((yM) => (
              <text
                key={yM}
                x="40"
                y={188 - (yM / 85) * 168 + 4}
                textAnchor="end"
                fill="var(--wise-t3)"
                fontSize="10"
              >
                {yM}
              </text>
            ))}

            {/* Trajectory parabola */}
            <path d={ballisticPath} fill="none" stroke="var(--wise-accent)" strokeWidth="3" />

            {/* Apex vertical line + dot */}
            {ballisticRange / 2 <= 170 && hMax <= 85 ? (
              <g>
                <line
                  x1={46 + ((ballisticRange / 2) / 170) * 446}
                  y1={188 - (hMax / 85) * 168}
                  x2={46 + ((ballisticRange / 2) / 170) * 446}
                  y2="188"
                  stroke="var(--wise-success)"
                  strokeDasharray="4 4"
                  strokeWidth="1.5"
                />
                <circle
                  cx={46 + ((ballisticRange / 2) / 170) * 446}
                  cy={188 - (hMax / 85) * 168}
                  r="5"
                  fill="var(--wise-success)"
                />
              </g>
            ) : null}

            {/* Landing point */}
            {ballisticRange <= 170 ? (
              <circle cx={46 + (ballisticRange / 170) * 446} cy="188" r="5" fill="var(--wise-warning)" />
            ) : null}
          </svg>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label htmlFor={`${baseId}-v0`} className="flex justify-between font-semibold text-[var(--wise-t2)]">
                <span>Vitesse initiale v₀</span>
                <span className="font-mono tabular-nums">{v0} m/s</span>
              </label>
              <input
                id={`${baseId}-v0`}
                type="range"
                min="5"
                max="40"
                step="1"
                value={v0}
                onChange={(e) => setV0(Number(e.target.value))}
                className="min-h-[44px] w-full accent-[var(--wise-accent)]"
              />
            </div>

            <div>
              <label htmlFor={`${baseId}-theta`} className="flex justify-between font-semibold text-[var(--wise-t2)]">
                <span>Angle de tir θ</span>
                <span className="font-mono tabular-nums">{angleDeg}°</span>
              </label>
              <input
                id={`${baseId}-theta`}
                type="range"
                min="15"
                max="75"
                step="1"
                value={angleDeg}
                onChange={(e) => setAngleDeg(Number(e.target.value))}
                className="min-h-[44px] w-full accent-[var(--wise-accent)]"
              />
            </div>
          </div>

          <p className="text-xs font-mono text-[var(--wise-t2)] rounded-[var(--wise-r-control)] bg-[var(--wise-s2)] px-3 py-2 border border-[var(--wise-b1)] tabular-nums">
            Portée R = {ballisticRange.toFixed(2)} m · Flèche h_max = {hMax.toFixed(2)} m · Temps de vol T ={' '}
            {flightTime.toFixed(2)} s
          </p>
        </div>
      </div>

      {/* 4. MATHS — PARABOLE & DÉRIVÉE */}
      <div
        id={`${baseId}-panel-parabola`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-parabola`}
        hidden={activeLab !== 'parabola'}
        className="space-y-3"
      >
        <PredictChallengeCard
          question="Prédiction : lorsque le discriminant Δ = b² − 4ac est strictement positif (Δ > 0), combien de racines réelles possède f(x) = ax² + bx + c ?"
          selectedId={predictions.parabola ?? null}
          onSelect={(optId) => setLabPrediction('parabola', optId)}
          onReset={() => setLabPrediction('parabola', null)}
          options={[
            {
              id: 'two',
              label: '2 racines réelles distinctes',
              isCorrect: true,
              feedback: 'Exact ! La parabole coupe l’axe des abscisses en x₁ et x₂ = (−b ± √Δ) / (2a).',
            },
            {
              id: 'one',
              label: '1 racine double',
              isCorrect: false,
              feedback: 'Une racine double correspond au cas Δ = 0 (sommet tangent à l’axe des abscisses).',
            },
            {
              id: 'zero',
              label: 'Aucune racine réelle',
              isCorrect: false,
              feedback: 'C’est le cas Δ < 0 où la parabole reste strictement au-dessus ou en dessous de l’axe des x.',
            },
          ]}
        />

        <div className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-[var(--wise-t1)]">
              Fonction f(x) = {coefA}x² {coefB >= 0 ? `+ ${coefB}` : `− ${Math.abs(coefB)}`}x{' '}
              {coefC >= 0 ? `+ ${coefC}` : `− ${Math.abs(coefC)}`} &amp; dérivée f&apos;(x) = {2 * coefA}x{' '}
              {coefB >= 0 ? `+ ${coefB}` : `− ${Math.abs(coefB)}`}
            </h4>
            <div className="flex flex-wrap gap-1.5 text-xs tabular-nums">
              <Badge variant="brand">Δ = {delta.toFixed(2)}</Badge>
              <Badge variant="success">
                Sommet ({vertexX.toFixed(2)} ; {vertexY.toFixed(2)})
              </Badge>
            </div>
          </div>

          <svg
            viewBox="0 0 520 220"
            role="img"
            aria-label={`Graphe de la parabole et de sa dérivée. Discriminant Delta égal à ${delta.toFixed(2)}`}
            className="w-full h-auto text-[var(--wise-t1)]"
          >
            <defs>
              <clipPath id={parabolaClipId}>
                <rect x="42" y="16" width="454" height="176" />
              </clipPath>
            </defs>

            {/* Axes x=0 and y=0 */}
            <line x1="42" y1="104" x2="496" y2="104" stroke="currentColor" strokeWidth="1.25" opacity="0.55" />
            <line x1="269" y1="16" x2="269" y2="192" stroke="currentColor" strokeWidth="1.25" opacity="0.55" />

            <g clipPath={`url(#${parabolaClipId})`}>
              {/* Derivative f'(x) */}
              <path
                d={derivativePath}
                fill="none"
                stroke="var(--wise-warning)"
                strokeWidth="2"
                strokeDasharray="6 4"
              />
              {/* Parabola f(x) */}
              <path d={parabolaPath} fill="none" stroke="var(--wise-accent)" strokeWidth="2.75" />

              {/* Vertex dot */}
              <circle
                cx={42 + ((vertexX + 6) / 12) * 454}
                cy={192 - ((vertexY + 12) / 24) * 176}
                r="5"
                fill="var(--wise-success)"
              />

              {/* Real roots */}
              {realRoots.map((rootVal, idx) => (
                <circle
                  key={`root-${idx}`}
                  cx={42 + ((rootVal + 6) / 12) * 454}
                  cy="104"
                  r="4.5"
                  fill="var(--wise-danger)"
                />
              ))}
            </g>

            <text x="48" y="206" fill="var(--wise-accent-text)" fontSize="10" fontWeight="600">
              ― f(x) parabole
            </text>
            <text x="160" y="206" fill="var(--wise-warning)" fontSize="10" fontWeight="600">
              --- f&apos;(x) dérivée
            </text>
            <text x="275" y="206" fill="var(--wise-success)" fontSize="10" fontWeight="600">
              ● Sommet (f&apos;=0)
            </text>
            <text x="392" y="206" fill="var(--wise-danger)" fontSize="10" fontWeight="600">
              ● Racines
            </text>
          </svg>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label htmlFor={`${baseId}-pa`} className="flex justify-between font-semibold text-[var(--wise-t2)]">
                <span>Coefficient a (non nul)</span>
                <span className="font-mono tabular-nums">{coefA}</span>
              </label>
              <input
                id={`${baseId}-pa`}
                type="range"
                min="-3"
                max="3"
                step="0.5"
                value={coefA}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setCoefA(val === 0 ? (coefA < 0 ? 0.5 : -0.5) : val);
                }}
                className="min-h-[44px] w-full accent-[var(--wise-accent)]"
              />
            </div>

            <div>
              <label htmlFor={`${baseId}-pb`} className="flex justify-between font-semibold text-[var(--wise-t2)]">
                <span>Coefficient b</span>
                <span className="font-mono tabular-nums">{coefB}</span>
              </label>
              <input
                id={`${baseId}-pb`}
                type="range"
                min="-6"
                max="6"
                step="0.5"
                value={coefB}
                onChange={(e) => setCoefB(Number(e.target.value))}
                className="min-h-[44px] w-full accent-[var(--wise-accent)]"
              />
            </div>

            <div>
              <label htmlFor={`${baseId}-pc`} className="flex justify-between font-semibold text-[var(--wise-t2)]">
                <span>Coefficient c</span>
                <span className="font-mono tabular-nums">{coefC}</span>
              </label>
              <input
                id={`${baseId}-pc`}
                type="range"
                min="-6"
                max="6"
                step="0.5"
                value={coefC}
                onChange={(e) => setCoefC(Number(e.target.value))}
                className="min-h-[44px] w-full accent-[var(--wise-accent)]"
              />
            </div>
          </div>

          <p className="text-xs font-mono text-[var(--wise-t2)] rounded-[var(--wise-r-control)] bg-[var(--wise-s2)] px-3 py-2 border border-[var(--wise-b1)] tabular-nums">
            Δ = {delta.toFixed(2)} ·{' '}
            {realRoots.length === 2
              ? `2 racines réelles : x₁ = ${realRoots[0].toFixed(2)} ; x₂ = ${realRoots[1].toFixed(2)}`
              : realRoots.length === 1
              ? `1 racine double : x₀ = ${realRoots[0].toFixed(2)}`
              : 'Aucune racine réelle (Δ < 0)'}
          </p>
        </div>
      </div>

      {/* 5. SIMULATIONS PHET (FR) */}
      <div
        id={`${baseId}-panel-phet`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-phet`}
        hidden={activeLab !== 'phet'}
        className="space-y-3"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadPhetCatalog(phetSubject);
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <Input
            label="Matière pour le catalogue PhET"
            value={phetSubject}
            onChange={(e) => setPhetSubject(e.target.value)}
            placeholder="Ex. Physique, Chimie, Maths…"
            wrapperClassName="flex-1 min-w-[180px]"
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={phetBusy}
            isLoading={phetBusy}
            className="min-h-[44px]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Charger PhET (FR)
          </Button>
        </form>

        <Alert variant="info" icon={<BookOpen className="h-4 w-4" />} className="text-xs">
          <p className="font-semibold">
            Licence CC BY-NC 4.0 — PhET Interactive Simulations, University of Colorado Boulder
          </p>
          <p className="mt-1 text-[var(--wise-t2)]">
            Usage strictement non commercial (CC BY-NC 4.0) : toute exploitation commerciale nécessite une licence
            distincte auprès de l&apos;University of Colorado Boulder.
          </p>
        </Alert>

        {!session ? (
          <Alert variant="warning" className="text-xs">
            Aucune session active : connectez-vous pour charger le catalogue PhET FR depuis le serveur, ou utilisez les
            4 mini-laboratoires STEM natifs hors-ligne ci-dessus.
          </Alert>
        ) : null}

        {phetError ? (
          <Alert variant="danger" className="text-xs">
            {phetError}
          </Alert>
        ) : null}

        {phetNotice ? <p className="text-xs text-[var(--wise-t3)]">{phetNotice}</p> : null}

        {phetLoaded && !phetError && phetItems.length === 0 && session ? (
          <p className="text-xs text-[var(--wise-t3)]">
            Aucune simulation PhET trouvée pour ce filtre. Essayez « Physique », « Chimie » ou laissez vide.
          </p>
        ) : null}

        <div className="grid grid-cols-1 gap-3">
          {phetItems.map((item, idx) => {
            const simKey = item.id || item.slug || `${item.title || item.title_fr || 'phet'}-${idx}`;
            const title = item.title || item.title_fr || item.name || `Simulation PhET ${idx + 1}`;
            const subj = item.subject || item.matiere || 'Sciences';
            const level = item.level || item.niveau || item.education_level || 'Lycée';
            const desc = item.description || item.description_fr || '';
            const safeExternalUrl = toSafeHttpsUrl(
              item.page_url || item.url || item.sim_url || item.phet_url || item.embed_url
            );
            const safeEmbedUrl = isSafePhetEmbedUrl(
              item.embed_url || item.url || item.sim_url || item.phet_url
            );
            const isEmbeddedOpen = activeEmbedKey === simKey && phetEmbedEnabled && safeEmbedUrl;

            return (
              <article
                key={simKey}
                className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-[var(--wise-t1)]">{title}</h4>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="brand">{subj}</Badge>
                    <Badge variant="neutral">{level}</Badge>
                  </div>
                </div>

                {desc ? <p className="text-xs text-[var(--wise-t2)] leading-relaxed">{desc}</p> : null}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {safeExternalUrl ? (
                    <a
                      href={safeExternalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center gap-1.5 rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] px-3 py-2 text-xs font-semibold text-[var(--wise-accent-text)] hover:border-[var(--wise-accent)]"
                    >
                      <span>Ouvrir sur PhET</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ) : null}

                  {phetEmbedEnabled && safeEmbedUrl ? (
                    <Button
                      type="button"
                      variant={isEmbeddedOpen ? 'secondary' : 'outline'}
                      size="sm"
                      onClick={() => setActiveEmbedKey(isEmbeddedOpen ? null : simKey)}
                      className="min-h-[44px]"
                    >
                      <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
                      {isEmbeddedOpen ? 'Fermer le cadre interactif' : 'Charger dans le cadre interactif'}
                    </Button>
                  ) : (
                    <span className="text-[11px] text-[var(--wise-t3)]">
                      Mode ouverture externe sécurisée (cadre interactif intégré réservé au mode non-commercial activé).
                    </span>
                  )}
                </div>

                {isEmbeddedOpen && safeEmbedUrl ? (
                  <iframe
                    src={safeEmbedUrl}
                    title={`Simulation interactive PhET — ${title}`}
                    sandbox="allow-scripts allow-same-origin"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full h-[380px] rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)]"
                  />
                ) : null}
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
