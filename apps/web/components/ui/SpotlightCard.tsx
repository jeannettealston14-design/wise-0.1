'use client';

import React, { useRef } from 'react';

export interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  as?: 'div' | 'section' | 'article';
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function SpotlightCard({
  as = 'div',
  className = '',
  children,
  onPointerMove,
  onPointerLeave,
  ...rest
}: SpotlightCardProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    onPointerMove?.(e);
    if (e.pointerType === 'touch' || prefersReducedMotion()) return;
    const node = hostRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    const x = Math.round(e.clientX - rect.left);
    const y = Math.round(e.clientY - rect.top);
    node.style.setProperty('--spot-x', `${x}px`);
    node.style.setProperty('--spot-y', `${y}px`);
    node.style.setProperty('--spot-opacity', '1');
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    onPointerLeave?.(e);
    const node = hostRef.current;
    if (!node) return;
    node.style.setProperty('--spot-opacity', '0');
  };

  const Tag = as;
  return (
    <Tag
      ref={hostRef}
      data-spotlight-card="true"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`wise-spotlight-card ${className}`}
      {...rest}
    >
      {children}
    </Tag>
  );
}
