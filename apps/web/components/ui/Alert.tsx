'use client';

import React from 'react';

export type AlertVariant = 'info' | 'success' | 'warning' | 'danger';

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
  icon?: React.ReactNode;
  title?: string;
}

const VARIANT_CLASSES: Record<AlertVariant, string> = {
  info: 'border-indigo-200 bg-indigo-50 text-indigo-950 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-100',
  success:
    'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-100',
  warning:
    'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100',
  danger:
    'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-100',
};

export function Alert({
  variant = 'info',
  role,
  icon,
  title,
  className = '',
  children,
  ...rest
}: AlertProps) {
  const computedRole = role ?? (variant === 'danger' || variant === 'warning' ? 'alert' : 'status');
  return (
    <div
      role={computedRole}
      className={`rounded-xl border p-3.5 text-sm flex items-start gap-2.5 ${VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {icon && (
        <span aria-hidden="true" className="shrink-0 mt-0.5">
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold mb-0.5">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}
