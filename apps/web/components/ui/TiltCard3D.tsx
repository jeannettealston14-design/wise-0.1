'use client';

import React, { useRef } from 'react';

export interface TiltCard3DProps extends React.HTMLAttributes<HTMLDivElement> {
  maxTiltDeg?: number;
  glare?: boolean;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function TiltCard3D({
  maxTiltDeg = 5,
  glare = true,
  className = '',
  children,
  onPointerMove,
  onPointerLeave,
  ...rest
}: TiltCard3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    onPointerMove?.(e);
    if (e.pointerType === 'touch' || prefersReducedMotion()) return;
    const node = hostRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;

    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const rx = ((0.5 - py) * 2 * maxTiltDeg).toFixed(2);
    const ry = ((px - 0.5) * 2 * maxTiltDeg).toFixed(2);

    node.style.setProperty('--tilt-rx', `${rx}deg`);
    node.style.setProperty('--tilt-ry', `${ry}deg`);
    node.style.setProperty('--tilt-ty', '-2px');
    node.style.setProperty('--spot-x', `${Math.round(e.clientX - rect.left)}px`);
    node.style.setProperty('--spot-y', `${Math.round(e.clientY - rect.top)}px`);
    node.style.setProperty('--spot-opacity', '1');
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    onPointerLeave?.(e);
    const node = hostRef.current;
    if (!node) return;
    node.style.setProperty('--tilt-rx', '0deg');
    node.style.setProperty('--tilt-ry', '0deg');
    node.style.setProperty('--tilt-ty', '0px');
    node.style.setProperty('--spot-opacity', '0');
  };

  return (
    <div
      ref={hostRef}
      data-tilt-3d="true"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`wise-tilt-3d relative overflow-hidden ${className}`}
      {...rest}
    >
      {glare ? <span aria-hidden="true" className="wise-3d-glare" /> : null}
      {children}
    </div>
  );
}
