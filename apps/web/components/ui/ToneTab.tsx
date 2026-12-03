'use client';

import React from 'react';
import type { ButtonMotionFreq } from '@/components/ui/Button';

export type WiseTone = 'sky' | 'lime' | 'yellow' | 'orange' | 'rose' | 'violet' | 'cream' | 'mono';

export const WISE_TONE_SEQUENCE: readonly WiseTone[] = [
  'sky',
  'lime',
  'yellow',
  'orange',
  'rose',
  'violet',
  'cream',
  'mono',
] as const;

export function getWiseToneByIndex(index: number): WiseTone {
  return WISE_TONE_SEQUENCE[Math.abs(index) % WISE_TONE_SEQUENCE.length];
}

export type ToneTabVariant = 'sidebar' | 'pill' | 'dock' | 'card';

export interface ToneTabProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone: WiseTone;
  active?: boolean;
  variant?: ToneTabVariant;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  description?: string;
  motionFreq?: ButtonMotionFreq;
}

export const ToneTab = React.forwardRef<HTMLButtonElement, ToneTabProps>(function ToneTab(
  {
    tone,
    active = false,
    variant = 'pill',
    icon,
    badge,
    description,
    motionFreq = 'high',
    type = 'button',
    className = '',
    children,
    ...rest
  },
  ref
) {
  if (variant === 'dock') {
    return (
      <button
        ref={ref}
        type={type}
        data-wise-tone={tone}
        data-active={active ? 'true' : 'false'}
        data-motion-freq={motionFreq}
        className={`wise-tone-tab-dock relative flex-1 min-h-[56px] flex flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wise-accent-text)] rounded-[var(--wise-r-control)] ${
          active ? 'text-[var(--wise-t1)]' : 'text-[var(--wise-t3)] hover:text-[var(--wise-t1)]'
        } ${className}`}
        {...rest}
      >
        <span
          aria-hidden="true"
          className={`wise-tone-bar absolute top-0 left-1/2 -translate-x-1/2 h-1 w-11 rounded-b-full bg-[var(--tone-dot)] transition-all duration-200 ${
            active ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-50'
          }`}
        />
        {icon ? (
          <span
            className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-[var(--wise-r-pill)] transition-all duration-200 ${
              active
                ? 'bg-[var(--tone-bg)] text-[var(--tone-ink)] border border-[var(--tone-border)] shadow-[var(--wise-shadow-1)]'
                : 'text-current'
            }`}
          >
            {icon}
          </span>
        ) : null}
        <span className="truncate max-w-[68px]">{children}</span>
      </button>
    );
  }

  if (variant === 'sidebar') {
    return (
      <button
        ref={ref}
        type={type}
        data-wise-tone={tone}
        data-active={active ? 'true' : 'false'}
        data-motion-freq={motionFreq}
        className={`wise-tone-tab group relative overflow-hidden w-full min-h-[44px] flex items-center gap-2.5 rounded-[var(--wise-r-control)] px-2.5 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wise-accent-text)] ${className}`}
        {...rest}
      >
        <span
          aria-hidden="true"
          className={`w-1 self-stretch rounded-full bg-[var(--tone-dot)] transition-transform duration-200 ${
            active ? 'scale-y-100 opacity-100' : 'scale-y-0 opacity-0'
          }`}
        />
        {icon ? (
          <span className="wise-tone-icon h-7 w-7 rounded-[calc(var(--wise-r-control)-5px)] inline-flex items-center justify-center shrink-0">
            {icon}
          </span>
        ) : null}
        <span className="truncate flex-1 text-left">{children}</span>
        {badge}
      </button>
    );
  }

  if (variant === 'card') {
    return (
      <button
        ref={ref}
        type={type}
        data-wise-tone={tone}
        data-active={active ? 'true' : 'false'}
        data-motion-freq={motionFreq}
        className={`wise-tone-tab min-h-[44px] text-left rounded-[var(--wise-r-control)] p-3 space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wise-accent-text)] ${className}`}
        {...rest}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 min-w-0">
            {icon ? (
              <span className="wise-tone-icon h-6 w-6 rounded-[calc(var(--wise-r-control)-6px)] inline-flex items-center justify-center shrink-0">
                {icon}
              </span>
            ) : (
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full bg-[var(--tone-dot)] shrink-0"
              />
            )}
            <span className="wise-display-title text-xs font-bold truncate">{children}</span>
          </span>
          {badge}
        </div>
        {description ? <p className="text-[11px] opacity-85 leading-snug">{description}</p> : null}
      </button>
    );
  }

  return (
    <button
      ref={ref}
      type={type}
      data-wise-tone={tone}
      data-active={active ? 'true' : 'false'}
      data-motion-freq={motionFreq}
      className={`wise-tone-tab min-h-[44px] inline-flex items-center gap-2 rounded-[var(--wise-r-control)] px-3.5 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wise-accent-text)] ${className}`}
      {...rest}
    >
      {icon ? (
        <span className="wise-tone-icon h-5 w-5 rounded-[var(--wise-r-pill)] inline-flex items-center justify-center shrink-0">
          {icon}
        </span>
      ) : (
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[var(--tone-dot)] shrink-0" />
      )}
      <span>{children}</span>
      {badge}
    </button>
  );
});
