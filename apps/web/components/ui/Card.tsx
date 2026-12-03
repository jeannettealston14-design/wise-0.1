'use client';

import React from 'react';

export type CardVariant = 'default' | 'elevated' | 'glass' | 'focal';

export interface CardProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'article' | 'aside';
  padding?: 'none' | 'sm' | 'md' | 'lg';
  variant?: CardVariant;
}

const PADDING_MAP = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6 sm:p-8',
};

const VARIANT_MAP: Record<CardVariant, string> = {
  default:
    'border border-[var(--wise-b2)] bg-[var(--wise-s1)] text-[var(--wise-t1)] shadow-[var(--wise-shadow-1)]',
  elevated: 'wise-elevation-card text-[var(--wise-t1)]',
  glass: 'wise-liquid-glass text-[var(--wise-t1)]',
  focal:
    'wise-veluno-surface wise-elevation-card text-[var(--wise-t1)] ring-1 ring-[var(--wise-accent-subtle)] shadow-[var(--wise-shadow-2)]',
};

export function Card({
  as: Component = 'div',
  padding = 'md',
  variant = 'default',
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <Component
      data-card-variant={variant}
      className={`wise-squircle ${VARIANT_MAP[variant]} ${PADDING_MAP[padding]} ${className}`}
      {...rest}
    >
      {children}
    </Component>
  );
}
