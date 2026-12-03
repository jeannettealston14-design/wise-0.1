'use client';

import React from 'react';

export interface MorphExpandProps {
  expanded: boolean;
  trigger: React.ReactNode;
  children: React.ReactNode;
  variant?: 'elevated' | 'glass';
  className?: string;
  id?: string;
}

export function MorphExpand({
  expanded,
  trigger,
  children,
  variant = 'elevated',
  className = '',
  id,
}: MorphExpandProps) {
  const surfaceClasses =
    variant === 'glass'
      ? `wise-liquid-glass rounded-[var(--wise-r-outer)] transition-[box-shadow,border-color,background-color] duration-200 ease-[var(--wise-ease-spring)] motion-reduce:transition-none ${
          expanded
            ? 'border-[var(--wise-b3)] shadow-[var(--wise-shadow-3)]'
            : 'border-[var(--wise-b2)] shadow-[var(--wise-shadow-1)]'
        }`
      : `wise-veluno-surface rounded-[var(--wise-r-outer)] transition-[box-shadow,border-color,background-color] duration-200 ease-[var(--wise-ease-spring)] motion-reduce:transition-none ${
          expanded
            ? 'bg-[var(--wise-s1)] dark:bg-[var(--wise-s2)] border-[var(--wise-b3)] shadow-[var(--wise-elev-hover-shadow)]'
            : 'bg-[var(--wise-s1)] border-[var(--wise-b2)] shadow-[var(--wise-shadow-1)]'
        }`;

  return (
    <div id={id} data-expanded={expanded} className={`${surfaceClasses} ${className}`}>
      <div className="min-w-0">{trigger}</div>
      <div
        aria-hidden={!expanded}
        className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-[var(--wise-ease-spring)] motion-reduce:transition-none ${
          expanded
            ? 'grid-rows-[1fr] opacity-100 visible'
            : 'grid-rows-[0fr] opacity-0 invisible pointer-events-none'
        }`}
      >
        <div className="min-h-0 overflow-hidden">{children}</div>
      </div>
    </div>
  );
}
