'use client';

import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'article' | 'aside';
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const PADDING_MAP = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6 sm:p-8',
};

export function Card({
  as: Component = 'div',
  padding = 'md',
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <Component
      className={`rounded-2xl border border-subtle bg-elevated text-ink shadow-sm ${PADDING_MAP[padding]} ${className}`}
      {...rest}
    >
      {children}
    </Component>
  );
}
