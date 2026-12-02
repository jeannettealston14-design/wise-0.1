'use client';

import React from 'react';

export interface RichPedagogicalTextProps {
  content: string;
  className?: string;
}

const FRAC_RE = /\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/;

function renderMathExpression(rawExpr: string, keyPrefix: string): React.ReactNode {
  const trimmed = rawExpr.trim();
  const fracMatch = FRAC_RE.exec(trimmed);
  if (fracMatch) {
    const before = trimmed.slice(0, fracMatch.index);
    const after = trimmed.slice(fracMatch.index + fracMatch[0].length);
    return (
      <span key={keyPrefix} className="inline-flex items-center gap-1 font-serif italic">
        {before ? <span>{before}</span> : null}
        <span className="inline-flex flex-col items-center leading-none text-xs align-middle px-1">
          <span className="border-b border-current px-1 pb-0.5">{fracMatch[1]}</span>
          <span className="px-1 pt-0.5">{fracMatch[2]}</span>
        </span>
        {after ? <span>{after}</span> : null}
      </span>
    );
  }
  return (
    <span key={keyPrefix} className="font-serif italic px-0.5">
      {trimmed}
    </span>
  );
}

function renderInlineSegments(text: string, lineKey: string): React.ReactNode[] {
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\$[^$]+\$)/g;
  const parts = text.split(pattern);
  return parts.map((part, idx) => {
    const key = `${lineKey}-seg-${idx}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={key} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={key}
          className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-xs font-mono text-ink"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
      return (
        <span key={key} data-math-inline="true" className="text-brand-700 dark:text-sky-300">
          {renderMathExpression(part.slice(1, -1), key)}
        </span>
      );
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

/**
 * Pure-React Markdown & Math renderer (zero innerHTML / zero dangerouslySetInnerHTML).
 */
export function RichPedagogicalText({ content, className = '' }: RichPedagogicalTextProps) {
  const blocks = String(content || '').replace(/\r\n/g, '\n').split(/\n{2,}/);

  return (
    <div className={`space-y-2.5 text-sm leading-relaxed text-ink ${className}`}>
      {blocks.map((block, bIdx) => {
        const key = `blk-${bIdx}`;
        const trimmed = block.trim();
        if (!trimmed) return null;

        if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
          return (
            <div
              key={key}
              data-math-display="true"
              className="my-2 overflow-x-auto rounded-xl border border-subtle bg-surface px-4 py-3 text-center text-base text-brand-700 dark:text-sky-300"
            >
              {renderMathExpression(trimmed.slice(2, -2), `${key}-math`)}
            </div>
          );
        }

        const lines = trimmed.split('\n');
        const allBullets = lines.every((l) => /^[-*]\s+/.test(l.trim()));
        if (allBullets) {
          return (
            <ul key={key} className="list-disc pl-5 space-y-1">
              {lines.map((l, lIdx) => (
                <li key={`${key}-li-${lIdx}`}>
                  {renderInlineSegments(l.trim().replace(/^[-*]\s+/, ''), `${key}-li-${lIdx}`)}
                </li>
              ))}
            </ul>
          );
        }

        const allOrdered = lines.every((l) => /^\d+[.)]\s+/.test(l.trim()));
        if (allOrdered) {
          return (
            <ol key={key} className="list-decimal pl-5 space-y-1">
              {lines.map((l, lIdx) => (
                <li key={`${key}-ol-${lIdx}`}>
                  {renderInlineSegments(l.trim().replace(/^\d+[.)]\s+/, ''), `${key}-ol-${lIdx}`)}
                </li>
              ))}
            </ol>
          );
        }

        if (lines.length === 1 && /^#{1,3}\s+/.test(trimmed)) {
          const text = trimmed.replace(/^#{1,3}\s+/, '');
          return (
            <h3 key={key} className="text-sm font-bold text-ink">
              {renderInlineSegments(text, key)}
            </h3>
          );
        }

        return (
          <p key={key} className="whitespace-pre-line">
            {renderInlineSegments(trimmed, key)}
          </p>
        );
      })}
    </div>
  );
}
