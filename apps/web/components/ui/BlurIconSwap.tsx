'use client';

import React from 'react';

export interface BlurIconSwapProps {
  activeKey: string;
  items: Record<string, React.ReactNode>;
  className?: string;
}

export function BlurIconSwap({ activeKey, items, className = '' }: BlurIconSwapProps) {
  return (
    <span className={`inline-grid place-items-center ${className}`}>
      {Object.entries(items).map(([key, node]) => {
        const isActive = key === activeKey;
        return (
          <span
            key={key}
            data-active={isActive ? 'true' : 'false'}
            aria-hidden={!isActive || undefined}
            className={`[grid-area:1/1] inline-flex items-center justify-center transition-all duration-200 ease-[var(--wise-ease-spring)] motion-reduce:transition-none motion-reduce:blur-0 ${
              isActive
                ? 'opacity-100 scale-100 blur-0'
                : 'opacity-0 scale-[0.82] blur-[3px] pointer-events-none'
            }`}
          >
            {node}
          </span>
        );
      })}
    </span>
  );
}
