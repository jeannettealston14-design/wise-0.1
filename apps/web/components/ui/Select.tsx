'use client';

import React, { useId } from 'react';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  srOnlyLabel?: boolean;
  error?: string;
  hint?: string;
  options?: SelectOption[];
  wrapperClassName?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      id: providedId,
      label,
      srOnlyLabel = false,
      error,
      hint,
      options,
      children,
      className = '',
      wrapperClassName = '',
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const selectId = providedId || generatedId;
    const errorId = `${selectId}-error`;
    const hintId = `${selectId}-hint`;

    const describedBy = [hint ? hintId : null, error ? errorId : null]
      .filter(Boolean)
      .join(' ') || undefined;

    return (
      <div className={wrapperClassName}>
        {label && (
          <label
            htmlFor={selectId}
            className={
              srOnlyLabel
                ? 'sr-only'
                : 'block text-xs font-semibold uppercase tracking-wide text-muted mb-1'
            }
          >
            {label}
          </label>
        )}
        <select
          ref={ref}
          id={selectId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`w-full rounded-lg border bg-elevated text-ink px-3 py-2 text-sm transition-colors disabled:opacity-50 ${
            error
              ? 'border-red-600 dark:border-red-500'
              : 'border-slate-300 dark:border-slate-700 focus:border-brand-600 dark:focus:border-indigo-400'
          } ${className}`}
          {...rest}
        >
          {options
            ? options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))
            : children}
        </select>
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

Select.displayName = 'Select';
