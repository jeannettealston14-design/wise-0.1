'use client';

import React from 'react';

export type AlertVariant = 'info' | 'success' | 'warning' | 'danger';

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
  icon?: React.ReactNode;
  title?: string;
  pulse?: boolean;
}

const VARIANT_CLASSES: Record<AlertVariant, string> = {
  info: 'border-[var(--wise-info-border)] bg-[var(--wise-info-bg)] text-[var(--wise-info-text)]',
  success:
    'border-[var(--wise-success-border)] bg-[var(--wise-success-bg)] text-[var(--wise-success-text)]',
  warning:
    'border-[var(--wise-warning-border)] bg-[var(--wise-warning-bg)] text-[var(--wise-warning-text)]',
  danger:
    'border-[var(--wise-danger-border)] bg-[var(--wise-danger-bg)] text-[var(--wise-danger-text)]',
};

export function Alert({
  variant = 'info',
  role,
  icon,
  title,
  pulse,
  className = '',
  children,
  ...rest
}: AlertProps) {
  const computedRole = role ?? (variant === 'danger' || variant === 'warning' ? 'alert' : 'status');
  const shouldPulse = pulse ?? variant === 'success';

  return (
    <div
      role={computedRole}
      className={`rounded-[var(--wise-r-inner)] border p-3.5 text-sm flex items-start gap-2.5 ${VARIANT_CLASSES[variant]} ${
        shouldPulse ? 'wise-success-pulse' : ''
      } ${className}`}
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
