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
  const bounceY = state === 'celebrating' ? -4.5 : 0;
  const barTall = Math.round(10 + clampedAmp * 18);
  const barMid = Math.round(7 + clampedAmp * 12);
  const barLow = Math.round(5 + clampedAmp * 8);

  const leftWingTransform =
    state === 'guiding'
      ? 'rotate(6 33 64)'
      : state === 'explaining'
      ? 'rotate(14 33 60)'
      : state === 'celebrating'
      ? 'rotate(22 33 58)'
      : state === 'reading_pdf'
      ? 'rotate(-6 33 64)'
      : undefined;

  const rightWingTransform =
    state === 'guiding'
      ? 'rotate(-30 87 60) translate(2 -3)'
      : state === 'explaining'
      ? 'rotate(-14 87 60)'
      : state === 'celebrating'
      ? 'rotate(-22 87 58)'
      : state === 'reading_pdf'
      ? 'rotate(6 87 64)'
      : undefined;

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
          <radialGradient id={`wise-owl-aura-${uid}`} cx="50%" cy="48%" r="50%">
            <stop offset="0%" stopColor="var(--wise-cobalt)" stopOpacity="0.28" />
            <stop offset="68%" stopColor="var(--wise-cyan)" stopOpacity="0.1" />
            <stop offset="100%" stopColor="var(--wise-owl-night)" stopOpacity="0" />
          </radialGradient>

          <radialGradient id={`wise-owl-ground-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--wise-owl-night)" stopOpacity="0.46" />
            <stop offset="65%" stopColor="var(--wise-owl-night)" stopOpacity="0.18" />
            <stop offset="100%" stopColor="var(--wise-owl-night)" stopOpacity="0" />
          </radialGradient>

          <radialGradient id={`wise-owl-body-${uid}`} cx="42%" cy="28%" r="68%">
            <stop offset="0%" stopColor="var(--wise-cobalt-highlight)" />
            <stop offset="34%" stopColor="var(--wise-cobalt)" />
            <stop offset="72%" stopColor="var(--wise-cobalt-mid)" />
            <stop offset="100%" stopColor="var(--wise-cobalt-shadow)" />
          </radialGradient>

          <linearGradient id={`wise-owl-wing-l-${uid}`} x1="20%" y1="15%" x2="88%" y2="90%">
            <stop offset="0%" stopColor="var(--wise-cobalt-mid)" />
            <stop offset="55%" stopColor="var(--wise-cobalt-shadow)" />
            <stop offset="100%" stopColor="var(--wise-cobalt-deep)" />
          </linearGradient>

          <linearGradient id={`wise-owl-wing-r-${uid}`} x1="80%" y1="15%" x2="12%" y2="90%">
            <stop offset="0%" stopColor="var(--wise-cobalt-mid)" />
            <stop offset="55%" stopColor="var(--wise-cobalt-shadow)" />
            <stop offset="100%" stopColor="var(--wise-cobalt-deep)" />
          </linearGradient>

          <radialGradient id={`wise-owl-belly-${uid}`} cx="50%" cy="35%" r="65%">
            <stop offset="0%" stopColor="var(--wise-cobalt-highlight)" stopOpacity="0.32" />
            <stop offset="60%" stopColor="var(--wise-owl-belly)" stopOpacity="0.46" />
            <stop offset="100%" stopColor="var(--wise-cobalt-shadow)" stopOpacity="0.58" />
          </radialGradient>

          <radialGradient id={`wise-owl-shine-${uid}`} cx="50%" cy="40%" r="55%">
            <stop offset="0%" stopColor="var(--wise-owl-shine)" stopOpacity="0.34" />
            <stop offset="60%" stopColor="var(--wise-owl-shine)" stopOpacity="0.1" />
            <stop offset="100%" stopColor="var(--wise-owl-shine)" stopOpacity="0" />
          </radialGradient>

          <linearGradient id={`wise-owl-gold-${uid}`} x1="18%" y1="10%" x2="82%" y2="92%">
            <stop offset="0%" stopColor="var(--wise-amber-highlight)" />
            <stop offset="52%" stopColor="var(--wise-amber)" />
            <stop offset="100%" stopColor="var(--wise-amber-deep)" />
          </linearGradient>

          <radialGradient id={`wise-owl-eye-${uid}`} cx="44%" cy="38%" r="62%">
            <stop offset="0%" stopColor="var(--wise-owl-eye-bg)" />
            <stop offset="76%" stopColor="var(--wise-owl-night)" />
            <stop offset="100%" stopColor="var(--wise-owl-night)" />
          </radialGradient>

          <linearGradient id={`wise-owl-beak-top-${uid}`} x1="25%" y1="0%" x2="75%" y2="100%">
            <stop offset="0%" stopColor="var(--wise-amber-highlight)" />
            <stop offset="100%" stopColor="var(--wise-amber)" />
          </linearGradient>

          <linearGradient id={`wise-owl-beam-${uid}`} x1="50%" y1="0%" x2="50%" y2="100%">
            <stop offset="0%" stopColor="var(--wise-cyan)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--wise-cyan)" stopOpacity="0.03" />
          </linearGradient>

          <clipPath id={`wise-owl-eye-clip-l-${uid}`}>
            <circle cx="45.5" cy="55" r="10.2" />
          </clipPath>
          <clipPath id={`wise-owl-eye-clip-r-${uid}`}>
            <circle cx="74.5" cy="55" r="10.2" />
          </clipPath>
        </defs>

        <g id="layer-aura">
          <circle
            cx="60"
            cy="58"
            r="53"
            fill={`url(#wise-owl-aura-${uid})`}
            opacity={state === 'idle' ? 0.58 : state === 'listening' ? 0.96 : 0.88}
          />
          <ellipse
            cx="60"
            cy="108.5"
            rx={state === 'celebrating' ? 21 : 26}
            ry={state === 'celebrating' ? 4.2 : 5.4}
            fill={`url(#wise-owl-ground-${uid})`}
          />
          {state === 'hint' && (
            <ellipse
              cx="60"
              cy="108"
              rx="31"
              ry="6.5"
              fill="var(--wise-amber)"
              opacity="0.26"
            />
          )}
        </g>

        <g transform={`rotate(${tiltDeg} 60 60) translate(0 ${bounceY})`}>
          {/* 2 petites pattes dorées arrondies à 3 orteils en relief */}
          <g id={`wise-owl-feet-${uid}`}>
            <g>
              <ellipse
                cx="42.5"
                cy="101.5"
                rx="2.9"
                ry="4.2"
                transform="rotate(-14 42.5 101.5)"
                fill={`url(#wise-owl-gold-${uid})`}
              />
              <ellipse cx="47" cy="102.4" rx="3.1" ry="4.6" fill={`url(#wise-owl-gold-${uid})`} />
              <ellipse
                cx="51.5"
                cy="101.5"
                rx="2.9"
                ry="4.2"
                transform="rotate(14 51.5 101.5)"
                fill={`url(#wise-owl-gold-${uid})`}
              />
              <ellipse cx="46.4" cy="100.3" rx="1.2" ry="0.7" fill="var(--wise-owl-shine)" opacity="0.45" />
            </g>
            <g>
              <ellipse
                cx="68.5"
                cy="101.5"
                rx="2.9"
                ry="4.2"
                transform="rotate(-14 68.5 101.5)"
                fill={`url(#wise-owl-gold-${uid})`}
              />
              <ellipse cx="73" cy="102.4" rx="3.1" ry="4.6" fill={`url(#wise-owl-gold-${uid})`} />
              <ellipse
                cx="77.5"
                cy="101.5"
                rx="2.9"
                ry="4.2"
                transform="rotate(14 77.5 101.5)"
                fill={`url(#wise-owl-gold-${uid})`}
              />
              <ellipse cx="72.4" cy="100.3" rx="1.2" ry="0.7" fill="var(--wise-owl-shine)" opacity="0.45" />
            </g>
          </g>

          <g id="layer-wing-l" transform={leftWingTransform}>
            <path
              d="M31 53C20 60 17 77 24 89c5-1 9-8 11-17l-4-19z"
              fill={`url(#wise-owl-wing-l-${uid})`}
            />
            <path
              d="M27.5 64c-3.5 6-3.5 13-1 18.5"
              stroke="var(--wise-cobalt-highlight)"
              strokeOpacity="0.38"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </g>

          <g id="layer-wing-r" transform={rightWingTransform}>
            <path
              d="M89 53c11 7 14 24 7 36-5-1-9-8-11-17l4-19z"
              fill={`url(#wise-owl-wing-r-${uid})`}
            />
            <path
              d="M92.5 64c3.5 6 3.5 13 1 18.5"
              stroke="var(--wise-cobalt-highlight)"
              strokeOpacity="0.38"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </g>

          <g id="layer-body">
            <path
              d="M35 36C30 28 27 21 31 19c4-1 10 5 15 9 4.5-1.5 9.2-2 14-2s9.5.5 14 2c5-4 11-10 15-9 4 2 1 9-4 17 7 7 11 18 11 30 0 21-16 34-36 34S24 87 24 66c0-12 4-23 11-30z"
              fill={`url(#wise-owl-body-${uid})`}
              stroke="var(--wise-cobalt)"
              strokeWidth="0.75"
              strokeOpacity="0.55"
            />
            {/* Reflet spéculaire frontal et courbes d'oreilles */}
            <path
              d="M32 22c3 2.5 6.5 6 9.5 9"
              stroke="var(--wise-cobalt-highlight)"
              strokeOpacity="0.55"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            <path
              d="M88 22c-3 2.5-6.5 6-9.5 9"
              stroke="var(--wise-cobalt-highlight)"
              strokeOpacity="0.45"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            <ellipse cx="60" cy="35" rx="17" ry="6.5" fill={`url(#wise-owl-shine-${uid})`} />

            {/* Ventre dodu et chevrons de plumage subtils */}
            <ellipse cx="60" cy="82" rx="19.5" ry="14" fill={`url(#wise-owl-belly-${uid})`} />
            <g
              stroke="var(--wise-cobalt-highlight)"
              strokeOpacity="0.36"
              strokeWidth="1.45"
              strokeLinecap="round"
            >
              <path d="M50 78.5q4 3 8 0" />
              <path d="M62 78.5q4 3 8 0" />
              <path d="M56 85.5q4 3 8 0" />
            </g>
          </g>

          <g id="layer-eye-rings">
            <circle cx="45.5" cy="55" r="13.5" fill={`url(#wise-owl-gold-${uid})`} />
            <circle cx="74.5" cy="55" r="13.5" fill={`url(#wise-owl-gold-${uid})`} />
            <circle
              cx="45.5"
              cy="55"
              r="11.1"
              stroke="var(--wise-amber-deep)"
              strokeWidth="1"
            />
            <circle
              cx="74.5"
              cy="55"
              r="11.1"
              stroke="var(--wise-amber-deep)"
              strokeWidth="1"
            />
            <circle cx="45.5" cy="55" r="10.4" fill={`url(#wise-owl-eye-${uid})`} />
            <circle cx="74.5" cy="55" r="10.4" fill={`url(#wise-owl-eye-${uid})`} />
            <path
              d="M36 47.5c2.8-3.6 7.4-5.2 12-4.6"
              stroke="var(--wise-amber-highlight)"
              strokeOpacity="0.72"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
            <path
              d="M65 47.5c2.8-3.6 7.4-5.2 12-4.6"
              stroke="var(--wise-amber-highlight)"
              strokeOpacity="0.72"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </g>

          <g id="layer-pupils">
            {state === 'celebrating' ? (
              <>
                <path
                  d="M39.5 56c2.5-4.6 9.5-4.6 12 0"
                  stroke="var(--wise-owl-shine)"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
                <path
                  d="M68.5 56c2.5-4.6 9.5-4.6 12 0"
                  stroke="var(--wise-owl-shine)"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
              </>
            ) : (
              <>
                <g clipPath={`url(#wise-owl-eye-clip-l-${uid})`}>
                  <g transform={`translate(${pupilOffset.x} ${pupilOffset.y})`}>
                    <circle cx="45.5" cy="55" r="7.8" fill="var(--wise-cobalt)" fillOpacity="0.45" />
                    <circle
                      cx="45.5"
                      cy="55"
                      r="7.4"
                      stroke="var(--wise-cyan)"
                      strokeOpacity="0.34"
                      strokeWidth="0.9"
                    />
                    <circle cx="45.5" cy="55" r="4.8" fill="var(--wise-owl-night)" />
                    <path
                      d="M42.2 57.6c1.5 1.8 4.4 2.1 6.3 1"
                      stroke="var(--wise-owl-pupil)"
                      strokeOpacity="0.34"
                      strokeWidth="1"
                      strokeLinecap="round"
                    />
                    <circle cx="47.8" cy="52.4" r="2.05" fill="var(--wise-owl-shine)" />
                    <circle cx="43.3" cy="57.3" r="1.0" fill="var(--wise-owl-shine)" opacity="0.9" />
                  </g>
                </g>
                <g clipPath={`url(#wise-owl-eye-clip-r-${uid})`}>
                  <g transform={`translate(${pupilOffset.x} ${pupilOffset.y})`}>
                    <circle cx="74.5" cy="55" r="7.8" fill="var(--wise-cobalt)" fillOpacity="0.45" />
                    <circle
                      cx="74.5"
                      cy="55"
                      r="7.4"
                      stroke="var(--wise-cyan)"
                      strokeOpacity="0.34"
                      strokeWidth="0.9"
                    />
                    <circle cx="74.5" cy="55" r="4.8" fill="var(--wise-owl-night)" />
                    <path
                      d="M71.2 57.6c1.5 1.8 4.4 2.1 6.3 1"
                      stroke="var(--wise-owl-pupil)"
                      strokeOpacity="0.34"
                      strokeWidth="1"
                      strokeLinecap="round"
                    />
                    <circle cx="76.8" cy="52.4" r="2.05" fill="var(--wise-owl-shine)" />
                    <circle cx="72.3" cy="57.3" r="1.0" fill="var(--wise-owl-shine)" opacity="0.9" />
                  </g>
                </g>
              </>
            )}
          </g>

          <g id="layer-beak">
            <polygon points="60,61.2 65.5,66.6 60,69 54.5,66.6" fill={`url(#wise-owl-beak-top-${uid})`} />
            <polygon points="54.5,66.6 60,69 60,73.8" fill="var(--wise-amber)" />
            <polygon points="65.5,66.6 60,69 60,73.8" fill="var(--wise-amber-deep)" />
            <path
              d="M57 65.4L60 62.6L63 65.4"
              stroke="var(--wise-owl-shine)"
              strokeOpacity="0.52"
              strokeWidth="0.85"
              strokeLinecap="round"
            />
          </g>
        </g>

        <g id="layer-fx">
          {state === 'reading_pdf' && (
            <g>
              <polygon points="44,68 76,68 92,99 28,99" fill={`url(#wise-owl-beam-${uid})`} />
              <line
                x1="28"
                y1="99"
                x2="92"
                y2="99"
                stroke="var(--wise-cyan)"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <line
                x1="38"
                y1="99"
                x2="82"
                y2="99"
                stroke="var(--wise-owl-shine)"
                strokeOpacity="0.65"
                strokeWidth="1"
                strokeLinecap="round"
              />
            </g>
          )}

          {state === 'thinking' && (
            <g transform="translate(60 58) rotate(-18) scale(1 0.36) translate(-60 -58)">
              <g
                className="wise-owl-orbit"
                style={{ transformOrigin: '60px 58px', transformBox: 'view-box' }}
              >
                <circle
                  cx="60"
                  cy="58"
                  r="52"
                  stroke="var(--wise-cyan)"
                  strokeWidth="2.6"
                  strokeDasharray="24 14 8 14"
                  strokeLinecap="round"
                />
                <circle cx="112" cy="58" r="4.5" fill="var(--wise-owl-shine)" />
                <circle cx="8" cy="58" r="3.4" fill="var(--wise-amber-highlight)" />
              </g>
            </g>
          )}

          {state === 'explaining' && (
            <g>
              <rect x="4" y={60 - barLow / 2} width="3.2" height={barLow} rx="1.6" fill="var(--wise-amber)" />
              <rect x="9" y={60 - barTall / 2} width="3.5" height={barTall} rx="1.75" fill="var(--wise-cyan)" />
              <rect
                x="14.2"
                y={60 - barMid / 2}
                width="3.2"
                height={barMid}
                rx="1.6"
                fill="var(--wise-cobalt-highlight)"
              />
              <rect
                x="102.6"
                y={60 - barMid / 2}
                width="3.2"
                height={barMid}
                rx="1.6"
                fill="var(--wise-cobalt-highlight)"
              />
              <rect x="107.5" y={60 - barTall / 2} width="3.5" height={barTall} rx="1.75" fill="var(--wise-cyan)" />
              <rect x="112.8" y={60 - barLow / 2} width="3.2" height={barLow} rx="1.6" fill="var(--wise-amber)" />
            </g>
          )}

          {state === 'listening' && (
            <g stroke="var(--wise-cyan)" strokeLinecap="round">
              <circle cx="60" cy="58" r="45" strokeWidth="1.8" strokeOpacity="0.8" />
              <circle cx="60" cy="58" r="52.5" strokeWidth="1.4" strokeOpacity="0.48" strokeDasharray="10 6" />
              <circle cx="60" cy="58" r="57.5" strokeWidth="1.1" strokeOpacity="0.24" />
            </g>
          )}

          {state === 'guiding' && (
            <g>
              <path
                d="M102 22l2.4 5.6 5.6 2.4-5.6 2.4-2.4 5.6-2.4-5.6-5.6-2.4 5.6-2.4z"
                fill="var(--wise-amber-highlight)"
              />
              <path
                d="M90 14l1.2 2.8 2.8 1.2-2.8 1.2-1.2 2.8-1.2-2.8-2.8-1.2 2.8-1.2z"
                fill="var(--wise-cyan)"
              />
            </g>
          )}

          {state === 'celebrating' && (
            <g>
              <path
                d="M20 20l1.9 4.6 4.6 1.9-4.6 1.9-1.9 4.6-1.9-4.6-4.6-1.9 4.6-1.9z"
                fill="var(--wise-amber-highlight)"
              />
              <path
                d="M101 18l2.1 5 5 2.1-5 2.1-2.1 5-2.1-5-5-2.1 5-2.1z"
                fill="var(--wise-cyan)"
              />
              <path
                d="M15 74l1.5 3.6 3.6 1.5-3.6 1.5-1.5 3.6-1.5-3.6-3.6-1.5 3.6-1.5z"
                fill="var(--wise-cyan)"
              />
              <path
                d="M105 73l1.7 4 4 1.7-4 1.7-1.7 4-1.7-4-4-1.7 4-1.7z"
                fill="var(--wise-amber-highlight)"
              />
            </g>
          )}

          {state === 'hint' && (
            <path
              d="M21 25l1.6 3.8 3.8 1.6-3.8 1.6-1.6 3.8-1.6-3.8-3.8-1.6 3.8-1.6z"
              fill="var(--wise-amber-highlight)"
              opacity="0.92"
            />
          )}
        </g>
      </svg>
    </span>
  );
}
