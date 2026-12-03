'use client';

import React, { useRef } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { AnimatedCounter } from '@/components/ui/AnimatedCounter';
import type { WiseTone } from '@/components/ui/ToneTab';

export interface BentoTileProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone: WiseTone;
  title: string;
  subtitle?: string;
  eyebrow?: string;
  metric?: string | number;
  icon?: React.ReactNode;
  sparkle?: boolean;
  showArrow?: boolean;
  tilt3d?: boolean;
  glare?: boolean;
  size?: 'compact' | 'featured';
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function BentoTile({
  tone,
  title,
  subtitle,
  eyebrow,
  metric,
  icon,
  sparkle = false,
  showArrow = true,
  tilt3d = true,
  glare = true,
  size = 'compact',
  type = 'button',
  className = '',
  onPointerMove,
  onPointerLeave,
  ...rest
}: BentoTileProps) {
  const hostRef = useRef<HTMLButtonElement | null>(null);
  const isFeatured = size === 'featured';

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    onPointerMove?.(e);
    if (!tilt3d || e.pointerType === 'touch' || prefersReducedMotion()) return;
    const node = hostRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;

    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const maxTilt = 5;
    const rx = ((0.5 - py) * 2 * maxTilt).toFixed(2);
    const ry = ((px - 0.5) * 2 * maxTilt).toFixed(2);

    node.style.setProperty('--tilt-rx', `${rx}deg`);
    node.style.setProperty('--tilt-ry', `${ry}deg`);
    node.style.setProperty('--tilt-ty', '-2px');
    node.style.setProperty('--spot-x', `${Math.round(e.clientX - rect.left)}px`);
    node.style.setProperty('--spot-y', `${Math.round(e.clientY - rect.top)}px`);
    node.style.setProperty('--spot-opacity', '1');
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLButtonElement>) => {
    onPointerLeave?.(e);
    const node = hostRef.current;
    if (!node) return;
    node.style.setProperty('--tilt-rx', '0deg');
    node.style.setProperty('--tilt-ry', '0deg');
    node.style.setProperty('--tilt-ty', '0px');
    node.style.setProperty('--spot-opacity', '0');
  };

  return (
    <button
      ref={hostRef}
      type={type}
      data-bento-tone={tone}
      data-tilt-3d={tilt3d ? 'true' : 'false'}
      data-motion-freq="medium"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`wise-bento-card wise-squircle ${tilt3d ? 'wise-tilt-3d' : ''} text-left w-full flex flex-col justify-between gap-3 ${
        isFeatured ? 'p-5 min-h-[144px]' : 'p-4 min-h-[126px]'
      } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wise-accent-text)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--wise-s0)] ${className}`}
      {...rest}
    >
      {tilt3d && glare ? <span aria-hidden="true" className="wise-3d-glare" /> : null}
      {sparkle ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-2 right-3 opacity-20"
        >
          <svg width="36" height="36" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 0l1.9 6.1L16 8l-6.1 1.9L8 16l-1.9-6.1L0 8l6.1-1.9z" />
          </svg>
        </span>
      ) : null}

      <div className="relative z-10 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          {icon ? (
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-[calc(var(--wise-r-control)-3px)] bg-[color-mix(in_oklch,currentColor_12%,transparent)] border border-[color-mix(in_oklch,currentColor_20%,transparent)] shrink-0">
              {icon}
            </span>
          ) : null}
          {eyebrow ? (
            <span className="wise-eyebrow opacity-80 truncate">{eyebrow}</span>
          ) : null}
        </div>
        {showArrow ? (
          <span
            aria-hidden="true"
            className="wise-bento-action h-8 w-8 rounded-full inline-flex items-center justify-center shrink-0"
          >
            <ArrowUpRight className="h-4 w-4 transition-transform duration-200" aria-hidden="true" />
          </span>
        ) : null}
      </div>

      <div className="relative z-10 space-y-1">
        {metric !== undefined ? (
          <p className="text-3xl sm:text-4xl font-extrabold tabular-nums tracking-tight leading-none">
            {typeof metric === 'number' ? <AnimatedCounter value={metric} /> : metric}
          </p>
        ) : null}
        <p className={`wise-display-title font-bold leading-snug ${isFeatured ? 'text-lg sm:text-xl' : 'text-base'}`}>
          {title}
        </p>
        {subtitle ? (
          <p className="text-xs opacity-85 leading-snug max-w-[36ch]">
            {subtitle}
          </p>
        ) : null}
      </div>
    </button>
  );
}
