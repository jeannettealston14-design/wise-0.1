'use client';

import React, { useId } from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  srOnlyLabel?: boolean;
  error?: string;
  hint?: string;
  leftIcon?: React.ReactNode;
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
                : 'block text-xs font-semibold uppercase tracking-wide text-muted mb-1'
            }
          >
            {label}
          </label>
        )}
        <div className="relative">
          {leftIcon && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400"
            >
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={`w-full rounded-lg border bg-elevated text-ink placeholder:text-slate-400 dark:placeholder:text-slate-500 py-2 text-sm transition-colors disabled:opacity-50 ${
              leftIcon ? 'pl-9 pr-3' : 'px-3'
            } ${
              error
                ? 'border-red-600 dark:border-red-500 focus:border-red-600'
                : 'border-slate-300 dark:border-slate-700 focus:border-brand-600 dark:focus:border-indigo-400'
            } ${className}`}
            {...rest}
          />
        </div>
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
          className={`w-full rounded-lg border bg-elevated text-ink placeholder:text-slate-400 dark:placeholder:text-slate-500 p-2.5 text-sm transition-colors disabled:opacity-50 ${
            error
              ? 'border-red-600 dark:border-red-500'
              : 'border-slate-300 dark:border-slate-700 focus:border-brand-600 dark:focus:border-indigo-400'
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
