'use client';

import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'success';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-600 hover:bg-brand-700 text-white shadow-sm dark:bg-indigo-600 dark:hover:bg-indigo-500',
  secondary:
    'bg-brand-50 text-brand-700 hover:bg-brand-100 dark:bg-indigo-950/70 dark:text-indigo-200 dark:hover:bg-indigo-900/70',
  outline:
    'border border-slate-300 bg-elevated text-ink hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800',
  ghost:
    'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
  danger:
    'bg-red-700 hover:bg-red-800 text-white shadow-sm dark:bg-red-600 dark:hover:bg-red-500',
  success:
    'bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm dark:bg-emerald-600 dark:hover:bg-emerald-500',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[34px] px-3 py-1.5 text-xs rounded-lg',
  md: 'min-h-[40px] px-4 py-2 text-sm rounded-xl',
  lg: 'min-h-[44px] px-5 py-2.5 text-sm rounded-xl',
  icon: 'h-9 w-9 p-0 rounded-lg',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      type = 'button',
      variant = 'primary',
      size = 'md',
      isLoading = false,
      disabled,
      className = '',
      children,
      ...rest
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        aria-busy={isLoading || undefined}
        className={`inline-flex items-center justify-center gap-2 font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 dark:focus-visible:ring-indigo-400 dark:focus-visible:ring-offset-slate-900 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
        {...rest}
      >
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
