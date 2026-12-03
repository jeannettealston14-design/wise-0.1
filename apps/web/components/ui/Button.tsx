'use client';

import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'success';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';
export type ButtonMotionFreq = 'high' | 'medium' | 'low';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  motionFreq?: ButtonMotionFreq;
  confirmed?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--wise-accent)] hover:bg-[var(--wise-accent-hover)] text-[var(--wise-on-accent)] shadow-[var(--wise-shadow-1)]',
  secondary:
    'bg-[var(--wise-accent-subtle)] text-[var(--wise-accent-text)] border border-[var(--wise-b2)] hover:bg-[var(--wise-s2)]',
  outline:
    'border border-[var(--wise-b2)] bg-[var(--wise-s1)] text-[var(--wise-t1)] hover:bg-[var(--wise-s2)]',
  ghost:
    'text-[var(--wise-t2)] hover:bg-[var(--wise-s2)] hover:text-[var(--wise-t1)]',
  danger:
    'bg-[var(--wise-danger)] hover:bg-[var(--wise-danger-hover)] text-[var(--wise-on-danger)] shadow-[var(--wise-shadow-1)]',
  success:
    'bg-[var(--wise-success)] hover:bg-[var(--wise-success-hover)] text-[var(--wise-on-success)] shadow-[var(--wise-shadow-1)]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3 py-1.5 text-xs rounded-[var(--wise-r-control)]',
  md: 'min-h-[44px] px-4 py-2 text-sm rounded-[var(--wise-r-control)]',
  lg: 'min-h-[44px] px-5 py-3 text-sm rounded-[var(--wise-r-control)]',
  icon: 'min-h-[44px] min-w-[44px] h-11 w-11 p-0 rounded-[var(--wise-r-control)]',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      type = 'button',
      variant = 'primary',
      size = 'md',
      isLoading = false,
      motionFreq = 'medium',
      confirmed = false,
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
        data-motion-freq={motionFreq}
        data-confirmed={confirmed ? 'true' : undefined}
        className={`wise-click-confirm inline-flex items-center justify-center gap-2 font-semibold disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wise-accent-text)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--wise-s0)] ${
          confirmed ? 'wise-success-pulse' : ''
        } ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
        {...rest}
      >
        {isLoading ? (
          <span
            aria-hidden="true"
            className="h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin"
          />
        ) : null}
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
