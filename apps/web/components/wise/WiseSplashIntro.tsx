'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { WiseOwlMascot, type OwlState } from '@/components/wise/WiseOwlMascot';

export interface WiseSplashIntroProps {
  forceShow?: boolean;
  durationMs?: number;
  onComplete?: () => void;
}

const SPLASH_SEEN_KEY = 'wise_splash_seen_v31';

const CHAIN_NODES = [
  {
    id: 'init',
    label: 'Initialisation',
    caption: "Préparation de l'espace de travail serein…",
  },
  {
    id: 'sources',
    label: 'Supports',
    caption: 'Ancrage sur vos cours versionnés et preuves…',
  },
  {
    id: 'mastery',
    label: 'Maîtrise',
    caption: 'Calibration cognitive FSRS-6 et suivi actif…',
  },
  {
    id: 'ready',
    label: 'Prêt',
    caption: 'Votre tuteur multimodal WISE est prêt.',
  },
] as const;

function shouldAutoSkipSplash(): boolean {
  if (typeof process !== 'undefined' && process.env.NODE_ENV === 'test') {
    return true;
  }
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  if (typeof navigator !== 'undefined' && navigator.webdriver === true) {
    return true;
  }
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return true;
    }
    if (window.sessionStorage.getItem(SPLASH_SEEN_KEY) === '1') {
      return true;
    }
  } catch {
    // Ignore storage or matchMedia access errors
  }
  return false;
}

function markSplashSeen(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SPLASH_SEEN_KEY, '1');
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

export function WiseSplashIntro({
  forceShow = false,
  durationMs = 4000,
  onComplete,
}: WiseSplashIntroProps) {
  const [visible, setVisible] = useState<boolean>(Boolean(forceShow));
  const [activeStep, setActiveStep] = useState<number>(0);
  const [veilActive, setVeilActive] = useState<boolean>(false);

  const skipButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const previousFocusRef = useRef<HTMLElement | null>(null);
  const completedRef = useRef<boolean>(false);

  const finish = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    markSplashSeen();
    setVisible(false);
    setVeilActive(false);

    const prev = previousFocusRef.current;
    if (prev && typeof prev.focus === 'function' && prev.isConnected) {
      prev.focus();
    }
    onCompleteRef.current?.();
  }, []);

  useEffect(() => {
    if (!forceShow && shouldAutoSkipSplash()) {
      setVisible(false);
      return;
    }

    completedRef.current = false;
    setActiveStep(0);
    setVeilActive(false);
    setVisible(true);

    if (!forceShow) {
      markSplashSeen();
    }

    if (typeof document !== 'undefined') {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }

    const total = Math.max(400, durationMs);
    const t1 = window.setTimeout(() => setActiveStep(1), Math.round(total * 0.2));
    const t2 = window.setTimeout(() => setActiveStep(2), Math.round(total * 0.44));
    const t3 = window.setTimeout(() => setActiveStep(3), Math.round(total * 0.68));
    const tVeil = window.setTimeout(() => setVeilActive(true), Math.round(total * 0.8));
    const tEnd = window.setTimeout(() => finish(), total);

    const focusTimer = window.setTimeout(() => {
      skipButtonRef.current?.focus();
    }, 0);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(tVeil);
      window.clearTimeout(tEnd);
      window.clearTimeout(focusTimer);
    };
  }, [forceShow, durationMs, finish]);

  useEffect(() => {
    if (!visible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [visible, finish]);

  if (!visible) return null;

  const owlState: OwlState =
    activeStep === 0 ? 'idle' : activeStep < 3 ? 'explaining' : 'celebrating';
  const currentNode = CHAIN_NODES[Math.min(activeStep, CHAIN_NODES.length - 1)];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Introduction WISE"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[var(--wise-s0)] px-4 py-6"
    >
      {/* Atmosphère cobalt calme en arrière-plan */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 wise-aura-top opacity-95"
      />

      {/* Carte centrale Glassmorphism 2.0 (unique surface floutée du viewport) */}
      <div className="relative w-full max-w-lg wise-liquid-glass wise-squircle p-6 sm:p-8 text-center space-y-6 wise-fade-slide">
        {/* Micro-étincelles Sparkly minimalistes (4 étoiles CSS 4 pointes sobres) */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-5 left-6 text-[var(--wise-amber-highlight)] opacity-80 transition-transform duration-500"
          style={{ transform: `scale(${activeStep >= 1 ? 1 : 0.7})` }}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 0l1.9 6.1L16 8l-6.1 1.9L8 16l-1.9-6.1L0 8l6.1-1.9z" />
          </svg>
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-7 right-7 text-[var(--wise-cyan)] opacity-75 transition-transform duration-500"
          style={{ transform: `scale(${activeStep >= 2 ? 1.08 : 0.72})` }}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 0l1.9 6.1L16 8l-6.1 1.9L8 16l-1.9-6.1L0 8l6.1-1.9z" />
          </svg>
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-16 left-8 text-[var(--wise-cyan)] opacity-65 transition-transform duration-500"
          style={{ transform: `scale(${activeStep >= 3 ? 1 : 0.65})` }}
        >
          <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 0l1.9 6.1L16 8l-6.1 1.9L8 16l-1.9-6.1L0 8l6.1-1.9z" />
          </svg>
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-20 right-9 text-[var(--wise-amber)] opacity-75 transition-transform duration-500"
          style={{ transform: `scale(${activeStep >= 3 ? 1.15 : 0.7})` }}
        >
          <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 0l1.9 6.1L16 8l-6.1 1.9L8 16l-1.9-6.1L0 8l6.1-1.9z" />
          </svg>
        </span>

        {/* Chouette 3D centrale */}
        <div className="flex flex-col items-center space-y-3">
          <div className="inline-flex items-center justify-center rounded-full border border-[var(--wise-b2)] bg-[var(--wise-s1)] p-3 shadow-[var(--wise-shadow-2)]">
            <WiseOwlMascot
              state={owlState}
              size={92}
              voiceAmplitude={activeStep === 2 ? 0.88 : 0.6}
              interactive={false}
            />
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--wise-accent-text)]">
            WISE · Agent Pédagogique Multimodal
          </p>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--wise-t1)]">
            Apprendre avec preuves et clarté
          </h2>
          <p
            aria-live="polite"
            className="text-xs sm:text-sm text-[var(--wise-t2)] min-h-[2.5rem] max-w-[40ch] mx-auto"
          >
            {currentNode.caption}
          </p>
        </div>

        {/* Séquence enchaînée ChainX (4 nœuds + traits scaleX GPU) */}
        <nav aria-label="Étapes de démarrage WISE" className="pt-1">
          <ol className="flex items-center justify-between gap-1 sm:gap-2">
            {CHAIN_NODES.map((node, idx) => {
              const reached = activeStep >= idx;
              const current = activeStep === idx;
              return (
                <React.Fragment key={node.id}>
                  <li className="flex flex-col items-center gap-1.5 shrink-0">
                    <span
                      aria-current={current ? 'step' : undefined}
                      className={`h-7 w-7 sm:h-8 sm:w-8 rounded-full border text-[11px] font-bold tabular-nums inline-flex items-center justify-center transition-all duration-300 ${
                        reached
                          ? 'border-[var(--wise-accent)] bg-[var(--wise-accent)] text-[var(--wise-on-accent)] shadow-[var(--wise-shadow-1)] scale-100'
                          : 'border-[var(--wise-b2)] bg-[var(--wise-s2)] text-[var(--wise-t3)] scale-95'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span
                      className={`text-[10px] sm:text-xs font-semibold whitespace-nowrap transition-colors duration-300 ${
                        reached ? 'text-[var(--wise-t1)]' : 'text-[var(--wise-t3)]'
                      }`}
                    >
                      {node.label}
                    </span>
                  </li>
                  {idx < CHAIN_NODES.length - 1 && (
                    <li aria-hidden="true" className="flex-1 self-start mt-3.5 px-0.5">
                      <div className="h-[2px] w-full rounded-full bg-[var(--wise-b2)] overflow-hidden">
                        <div
                          className="h-full w-full origin-left rounded-full bg-[var(--wise-accent)] transition-transform duration-500 ease-out"
                          style={{ transform: `scaleX(${activeStep > idx ? 1 : 0})` }}
                        />
                      </div>
                    </li>
                  )}
                </React.Fragment>
              );
            })}
          </ol>
        </nav>

        {/* Bouton accessible Passer l'intro */}
        <div className="pt-2 flex justify-center">
          <button
            ref={skipButtonRef}
            type="button"
            onClick={finish}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] px-4 py-2 text-xs font-semibold text-[var(--wise-t1)] hover:border-[var(--wise-accent)] hover:bg-[var(--wise-s2)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wise-accent-text)]"
          >
            <span>Passer l&apos;intro</span>
            <ArrowRight className="h-3.5 w-3.5 text-[var(--wise-accent-text)]" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Voile atmosphérique coloré en fondu (3 200 -> 4 000 ms) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 bg-[var(--wise-s0)] transition-opacity duration-700 ease-out ${
          veilActive ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          backgroundImage:
            'radial-gradient(ellipse 85% 65% at 50% 45%, var(--wise-accent-subtle), transparent 75%)',
        }}
      />
    </div>
  );
}
