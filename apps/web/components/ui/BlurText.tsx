'use client';

import React from 'react';

export interface BlurTextProps {
  text: string;
  as?: 'h1' | 'h2' | 'h3' | 'p' | 'span';
  stepDelayMs?: number;
  shiny?: boolean;
  className?: string;
}

export function BlurText({
  text,
  as = 'p',
  stepDelayMs = 45,
  shiny = false,
  className = '',
}: BlurTextProps) {
  const Tag = as;
  const words = text.split(' ');

  return (
    <Tag data-blur-text="true" className={className}>
      {words.map((word, idx) => (
        <React.Fragment key={`${word}-${idx}`}>
          {idx > 0 ? ' ' : null}
          <span
            className={`wise-blur-word ${shiny ? 'wise-shiny-text' : ''}`}
            style={{ animationDelay: `${idx * stepDelayMs}ms` }}
          >
            {word}
          </span>
        </React.Fragment>
      ))}
    </Tag>
  );
}
