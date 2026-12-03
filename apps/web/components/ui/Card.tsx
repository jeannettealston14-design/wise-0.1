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
      className={`wise-squircle border border-[var(--wise-b2)] bg-[var(--wise-s1)] text-[var(--wise-t1)] shadow-[var(--wise-shadow-1)] ${PADDING_MAP[padding]} ${className}`}
      {...rest}
    >
      {children}
    </Component>
  );
}
