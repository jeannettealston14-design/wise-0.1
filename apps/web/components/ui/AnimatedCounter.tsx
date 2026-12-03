'use client';

import React, { useEffect, useState } from 'react';

export interface AnimatedCounterProps {
  value: number;
  durationMs?: number;
  className?: string;
}

function shouldSkipCountAnimation(): boolean {
  if (typeof process !== 'undefined' && process.env.NODE_ENV === 'test') {
    return true;
  }
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
    return true;
  }
  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return true;
  }
  return false;
}

export function AnimatedCounter({
  value,
  durationMs = 520,
  className = '',
}: AnimatedCounterProps) {
  const [displayValue, setDisplayValue] = useState<number>(() => value);

  useEffect(() => {
    if (!Number.isFinite(value) || shouldSkipCountAnimation()) {
      setDisplayValue(value);
      return;
    }

    let rafId = 0;
    const startValue = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / Math.max(120, durationMs));
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(startValue + (value - startValue) * eased));
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, durationMs]);

  return (
    <span data-animated-counter="true" className={`tabular-nums ${className}`}>
      {displayValue}
    </span>
  );
}
