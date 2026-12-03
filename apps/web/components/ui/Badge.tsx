'use client';

import React from 'react';

export type BadgeVariant = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'purple';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'border border-[var(--wise-b2)] bg-[var(--wise-s2)] text-[var(--wise-t2)]',
  brand:
    'border border-[var(--wise-info-border)] bg-[var(--wise-accent-subtle)] text-[var(--wise-accent-text)]',
  success:
    'border border-[var(--wise-success-border)] bg-[var(--wise-success-bg)] text-[var(--wise-success-text)]',
  warning:
    'border border-[var(--wise-warning-border)] bg-[var(--wise-warning-bg)] text-[var(--wise-warning-text)]',
  danger:
    'border border-[var(--wise-danger-border)] bg-[var(--wise-danger-bg)] text-[var(--wise-danger-text)]',
  purple:
    'border border-[var(--wise-purple-border)] bg-[var(--wise-purple-bg)] text-[var(--wise-purple-text)]',
};

export function Badge({
  variant = 'neutral',
  className = '',
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-[var(--wise-r-pill)] px-2.5 py-0.5 text-xs font-semibold ${VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {children}
    </span>
  );
}
