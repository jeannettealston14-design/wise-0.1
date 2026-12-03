'use client';

import React from 'react';

export interface MaskRevealProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'article';
  delayMs?: number;
  children: React.ReactNode;
}

export function MaskReveal({
  as: Component = 'div',
  delayMs,
  className = '',
  style,
  children,
  ...rest
}: MaskRevealProps) {
  const mergedStyle: React.CSSProperties | undefined =
    delayMs !== undefined ? { animationDelay: `${delayMs}ms`, ...style } : style;

  return (
    <Component
      data-mask-reveal="true"
      style={mergedStyle}
      className={`wise-mask-reveal ${className}`}
      {...rest}
    >
      {children}
    </Component>
  );
}
