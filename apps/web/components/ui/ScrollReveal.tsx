'use client';

import React, { useEffect, useRef, useState } from 'react';

export interface ScrollRevealProps extends React.HTMLAttributes<HTMLDivElement> {
  as?: 'div' | 'section' | 'article';
  delayMs?: number;
  threshold?: number;
}

function shouldRevealImmediately(): boolean {
  if (typeof process !== 'undefined' && process.env.NODE_ENV === 'test') {
    return true;
  }
  if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
    return true;
  }
  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return true;
  }
  return false;
}

export function ScrollReveal({
  as = 'div',
  delayMs = 0,
  threshold = 0.08,
  className = '',
  style,
  children,
  ...rest
}: ScrollRevealProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [revealed, setRevealed] = useState<boolean>(() => shouldRevealImmediately());

  useEffect(() => {
    if (revealed || shouldRevealImmediately()) {
      setRevealed(true);
      return;
    }
    const node = hostRef.current;
    if (!node) {
      setRevealed(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setRevealed(true);
          observer.unobserve(node);
        }
      },
      { threshold }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [revealed, threshold]);

  const Tag = as;
  return (
    <Tag
      ref={hostRef}
      data-scroll-reveal="true"
      data-revealed={revealed ? 'true' : 'false'}
      style={{
        transitionDelay: delayMs > 0 ? `${delayMs}ms` : undefined,
        ...style,
      }}
      className={`wise-scroll-reveal ${className}`}
      {...rest}
    >
      {children}
    </Tag>
  );
}
