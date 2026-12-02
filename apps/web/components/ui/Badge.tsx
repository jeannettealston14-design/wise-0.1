'use client';

import React from 'react';

export type BadgeVariant = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'purple';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
  brand: 'bg-brand-50 text-brand-700 dark:bg-indigo-950/70 dark:text-indigo-200',
  success: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200',
  warning: 'bg-amber-50 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200',
  danger: 'bg-red-50 text-red-800 dark:bg-red-950/70 dark:text-red-200',
  purple: 'bg-purple-50 text-purple-800 dark:bg-purple-950/70 dark:text-purple-200',
};

export function Badge({
  variant = 'neutral',
  className = '',
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {children}
    </span>
  );
}
