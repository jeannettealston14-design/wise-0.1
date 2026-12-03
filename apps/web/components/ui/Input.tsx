'use client';

import React, { useId } from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  srOnlyLabel?: boolean;
  error?: string;
  hint?: string;
  leftIcon?: React.ReactNode;
  rightSlot?: React.ReactNode;
  wrapperClassName?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      id: providedId,
      label,
      srOnlyLabel = false,
      error,
      hint,
      leftIcon,
      rightSlot,
      className = '',
      wrapperClassName = '',
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const inputId = providedId || generatedId;
    const errorId = `${inputId}-error`;
    const hintId = `${inputId}-hint`;

    const describedBy = [hint ? hintId : null, error ? errorId : null]
      .filter(Boolean)
      .join(' ') || undefined;

    return (
      <div className={wrapperClassName}>
        {label && (
          <label
            htmlFor={inputId}
            className={
              srOnlyLabel
                ? 'sr-only'
                : 'block text-xs font-semibold tracking-wide text-[var(--wise-t2)] mb-1'
            }
          >
            {label}
          </label>
        )}
        <div className="relative">
          {leftIcon && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--wise-t3)]"
            >
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={`w-full rounded-[var(--wise-r-control)] border bg-[var(--wise-s1)] text-[var(--wise-t1)] placeholder:text-[var(--wise-t3)] py-2 text-sm transition-colors disabled:opacity-50 ${
              leftIcon ? 'pl-9' : 'pl-3'
            } ${rightSlot ? 'pr-11' : 'pr-3'} ${
              error
                ? 'border-[var(--wise-danger)] focus:border-[var(--wise-danger)]'
                : 'border-[var(--wise-b2)] focus:border-[var(--wise-accent)]'
            } ${className}`}
            {...rest}
          />
          {rightSlot ? (
            <span className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center">
              {rightSlot}
            </span>
          ) : null}
        </div>
        {hint && !error && (
          <p id={hintId} className="mt-1 text-xs text-[var(--wise-t3)]">
            {hint}
          </p>
        )}
        {error && (
          <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-[var(--wise-danger)]">
            {error}
          </p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  srOnlyLabel?: boolean;
  error?: string;
  hint?: string;
  wrapperClassName?: string;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      id: providedId,
      label,
      srOnlyLabel = false,
      error,
      hint,
      className = '',
      wrapperClassName = '',
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const textareaId = providedId || generatedId;
    const errorId = `${textareaId}-error`;
    const hintId = `${textareaId}-hint`;

    const describedBy = [hint ? hintId : null, error ? errorId : null]
      .filter(Boolean)
      .join(' ') || undefined;

    return (
      <div className={wrapperClassName}>
        {label && (
          <label
            htmlFor={textareaId}
            className={
              srOnlyLabel
                ? 'sr-only'
                : 'block text-xs font-semibold uppercase tracking-wide text-muted mb-1'
            }
          >
            {label}
          </label>
        )}
        <textarea
          ref={ref}
          id={textareaId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`w-full rounded-[var(--wise-r-control)] border bg-[var(--wise-s1)] text-[var(--wise-t1)] placeholder:text-[var(--wise-t3)] p-2.5 text-sm transition-colors disabled:opacity-50 ${
            error
              ? 'border-[var(--wise-danger)]'
              : 'border-[var(--wise-b2)] focus:border-[var(--wise-accent)]'
          } ${className}`}
          {...rest}
        />
        {hint && !error && (
          <p id={hintId} className="mt-1 text-xs text-muted">
            {hint}
          </p>
        )}
        {error && (
          <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-red-700 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
    );
  }
);

Textarea.displayName = 'Textarea';
