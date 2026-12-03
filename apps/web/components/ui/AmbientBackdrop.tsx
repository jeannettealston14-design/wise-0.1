'use client';

import React from 'react';

export interface AmbientBackdropProps {
  variant?: 'aurora' | 'dot-grid' | 'combined';
  className?: string;
}

export function AmbientBackdrop({
  variant = 'combined',
  className = '',
}: AmbientBackdropProps) {
  const showGrid = variant === 'dot-grid' || variant === 'combined';
  const showAurora = variant === 'aurora' || variant === 'combined';

  return (
    <div
      aria-hidden="true"
      data-ambient-backdrop={variant}
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
    >
      {showGrid ? <div className="wise-ambient-grid absolute inset-0 opacity-85" /> : null}
      {showAurora ? <div className="wise-ambient-aurora absolute -inset-16 opacity-90" /> : null}
    </div>
  );
}
