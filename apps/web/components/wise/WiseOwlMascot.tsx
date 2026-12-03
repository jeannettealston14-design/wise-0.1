'use client';

import React, { useEffect, useId, useState } from 'react';

export type OwlState =
  | 'idle'
  | 'reading_pdf'
  | 'thinking'
  | 'explaining'
  | 'guiding'
  | 'listening'
  | 'celebrating'
  | 'hint';

export const OWL_STATE_LABELS: Record<OwlState, string> = {
  idle: 'Repos',
  reading_pdf: 'Lecture PDF',
  thinking: 'Réflexion',
  explaining: 'Explication',
  guiding: 'Guidage',
  listening: 'Écoute',
  celebrating: 'Bravo',
  hint: 'Indice',
};

export interface WiseOwlMascotProps {
  state?: OwlState;
  size?: number;
  voiceAmplitude?: number;
  interactive?: boolean;
  decorative?: boolean;
  className?: string;
}

export function WiseOwlMascot({
  state = 'idle',
  size = 56,
  voiceAmplitude = 0.65,
  interactive = true,
  decorative = true,
  className = '',
}: WiseOwlMascotProps) {
  const uid = useId().replace(/:/g, '');
  const [pupilOffset, setPupilOffset] = useState({ x: 0, y: 0 });
  const clampedAmp = Math.max(0.2, Math.min(1, voiceAmplitude));

  useEffect(() => {
    if (!interactive || typeof window === 'undefined') return;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setPupilOffset({ x: 0, y: 0 });
      return;
    }

    const handleMove = (e: PointerEvent) => {
      const nx = Math.max(-1, Math.min(1, (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1));
      setPupilOffset({ x: Number((nx * 3).toFixed(2)), y: Number((ny * 2.5).toFixed(2)) });
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    return () => window.removeEventListener('pointermove', handleMove);
  }, [interactive]);

  const tiltDeg = state === 'hint' ? -8 : state === 'reading_pdf' ? 5 : 0;
  const barH = Math.round(8 + clampedAmp * 16);

  return (
    <span
      data-owl-state={state}
      style={{ ['--voice-amp' as string]: clampedAmp }}
      className={`inline-flex items-center justify-center shrink-0 select-none ${
        state === 'idle' ? 'wise-owl-breathe' : ''
      } ${className}`}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 120 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden={decorative ? true : undefined}
        role={decorative ? undefined : 'img'}
        aria-label={decorative ? undefined : `Hibou WISE — ${OWL_STATE_LABELS[state]}`}
      >
        <defs>
          <radialGradient id={`wise-aura-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#1E7CF2" stopOpacity="0.28" />
            <stop offset="70%" stopColor="#38BDF8" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#081028" stopOpacity="0" />
          </radialGradient>
        </defs>

        <g id="layer-aura">
          <circle
            cx="60"
            cy="60"
            r="52"
            fill={`url(#wise-aura-${uid})`}
            opacity={state === 'idle' ? 0.55 : 0.9}
          />
          {state === 'hint' && (
            <ellipse cx="60" cy="104" rx="28" ry="6" fill="#F5A623" opacity="0.28" />
          )}
        </g>

        <g
          transform={`rotate(${tiltDeg} 60 60) translate(0 ${state === 'celebrating' ? -4 : 0})`}
        >
          <g id="layer-wing-l" transform={state === 'guiding' ? 'rotate(-16 32 68)' : undefined}>
            <path d="M31 54c-10 8-13 22-8 34 6-3 11-10 13-18l-5-16z" fill="#0E5CD6" />
          </g>

          <g id="layer-wing-r" transform={state === 'guiding' ? 'rotate(-24 88 62)' : undefined}>
            <path d="M89 54c10 8 13 22 8 34-6-3-11-10-13-18l5-16z" fill="#0E5CD6" />
          </g>

          <g id="layer-body">
            <path
              d="M36 37l-6-11 14 6c5-2 10-3 16-3s11 1 16 3l14-6-6 11c6 7 10 17 10 28 0 21-17 36-38 36S26 86 26 65c0-11 4-21 10-28z"
              fill="#1E7CF2"
            />
            <ellipse cx="60" cy="79" rx="18" ry="15" fill="#0F1A38" opacity="0.32" />
          </g>

          <g id="layer-eye-rings">
            <circle cx="46" cy="57" r="12" fill="#081028" stroke="#F5A623" strokeWidth="3" />
            <circle cx="74" cy="57" r="12" fill="#081028" stroke="#F5A623" strokeWidth="3" />
          </g>

          <g id="layer-pupils">
            {state === 'celebrating' ? (
              <>
                <path
                  d="M40 58c2-4 10-4 12 0"
                  stroke="#F4F7FC"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
                <path
                  d="M68 58c2-4 10-4 12 0"
                  stroke="#F4F7FC"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
              </>
            ) : (
              <g transform={`translate(${pupilOffset.x} ${pupilOffset.y})`}>
                <circle cx="46" cy="57" r="4.5" fill="#F4F7FC" />
                <circle cx="74" cy="57" r="4.5" fill="#F4F7FC" />
                <circle cx="47.5" cy="55.5" r="1.4" fill="#38BDF8" />
                <circle cx="75.5" cy="55.5" r="1.4" fill="#38BDF8" />
              </g>
            )}
          </g>

          <g id="layer-beak">
            <polygon points="60,64 55,72 65,72" fill="#F5A623" />
          </g>
        </g>

        <g id="layer-fx">
          {state === 'thinking' && (
            <circle
              cx="60"
              cy="60"
              r="50"
              stroke="#38BDF8"
              strokeWidth="2.2"
              strokeDasharray="18 14"
              strokeLinecap="round"
              className="wise-owl-orbit"
            />
          )}
          {state === 'reading_pdf' && (
            <line
              x1="28"
              y1="95"
              x2="92"
              y2="95"
              stroke="#38BDF8"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}
          {state === 'explaining' && (
            <g fill="#38BDF8">
              <rect x="8" y={60 - barH / 2} width="4" height={barH} rx="2" />
              <rect x="108" y={60 - barH / 2} width="4" height={barH} rx="2" />
            </g>
          )}
          {state === 'listening' && (
            <g stroke="#38BDF8" strokeWidth="1.6" opacity="0.75">
              <circle cx="60" cy="60" r="46" />
              <circle cx="60" cy="60" r="54" opacity="0.45" />
            </g>
          )}
          {state === 'guiding' && (
            <path d="M103 28l2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5z" fill="#F5A623" />
          )}
        </g>
      </svg>
    </span>
  );
}
