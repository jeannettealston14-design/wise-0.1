'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface ElasticScrollAreaProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  innerClassName?: string;
  maxBouncePx?: number;
  showScrollProgress?: boolean;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function computeLogarithmicBounce(rawDelta: number, maxBouncePx: number): number {
  if (rawDelta === 0 || maxBouncePx <= 0) return 0;
  const sign = rawDelta > 0 ? 1 : -1;
  const magnitude = Math.abs(rawDelta);
  const damped = Math.min(maxBouncePx, Math.log1p(magnitude * 0.14) * (maxBouncePx * 0.36));
  return sign * Number(damped.toFixed(2));
}

export const ElasticScrollArea = React.forwardRef<HTMLDivElement, ElasticScrollAreaProps>(
  (
    {
      children,
      className = '',
      innerClassName = '',
      maxBouncePx = 28,
      showScrollProgress = false,
      onWheel,
      onScroll,
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
      ...rest
    },
    forwardedRef
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const progressBarRef = useRef<HTMLDivElement | null>(null);
    const touchStartYRef = useRef<number | null>(null);
    const wheelAccumulatorRef = useRef<number>(0);
    const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const [bounceY, setBounceY] = useState(0);
    const [isDragging, setIsDragging] = useState(false);

    const setMergedRef = useCallback(
      (node: HTMLDivElement | null) => {
        containerRef.current = node;
        if (typeof forwardedRef === 'function') {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      },
      [forwardedRef]
    );

    const clearResetTimer = useCallback(() => {
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    }, []);

    useEffect(() => {
      return () => clearResetTimer();
    }, [clearResetTimer]);

    const scheduleSnapBack = useCallback(() => {
      clearResetTimer();
      resetTimerRef.current = setTimeout(() => {
        wheelAccumulatorRef.current = 0;
        setIsDragging(false);
        setBounceY(0);
      }, 110);
    }, [clearResetTimer]);

    const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
      onWheel?.(e);
      if (prefersReducedMotion()) return;

      const el = containerRef.current;
      if (!el) return;

      const atTop = el.scrollTop <= 0;
      const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;

      if ((e.deltaY < 0 && atTop) || (e.deltaY > 0 && atBottom)) {
        const nextAccumulator = wheelAccumulatorRef.current - e.deltaY * 0.45;
        const clampedAccumulator = Math.max(-maxBouncePx * 8, Math.min(maxBouncePx * 8, nextAccumulator));
        wheelAccumulatorRef.current = clampedAccumulator;
        setIsDragging(false);
        setBounceY(computeLogarithmicBounce(clampedAccumulator, maxBouncePx));
        scheduleSnapBack();
      } else if (bounceY !== 0) {
        clearResetTimer();
        wheelAccumulatorRef.current = 0;
        setIsDragging(false);
        setBounceY(0);
      }
    };

    const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
      onTouchStart?.(e);
      if (prefersReducedMotion()) return;
      clearResetTimer();
      touchStartYRef.current = e.touches[0]?.clientY ?? null;
    };

    const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
      onTouchMove?.(e);
      if (prefersReducedMotion()) return;
      const startY = touchStartYRef.current;
      const currentY = e.touches[0]?.clientY;
      const el = containerRef.current;
      if (startY === null || currentY === undefined || !el) return;

      const delta = currentY - startY;
      const atTop = el.scrollTop <= 0;
      const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;

      if ((delta > 0 && atTop) || (delta < 0 && atBottom)) {
        setIsDragging(true);
        setBounceY(computeLogarithmicBounce(delta, maxBouncePx));
      } else if (bounceY !== 0) {
        setIsDragging(false);
        setBounceY(0);
      }
    };

    const handleTouchRelease = (
      e: React.TouchEvent<HTMLDivElement>,
      callback?: React.TouchEventHandler<HTMLDivElement>
    ) => {
      callback?.(e);
      touchStartYRef.current = null;
      if (bounceY !== 0 || isDragging) {
        setIsDragging(false);
        setBounceY(0);
      }
    };

    const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
      onScroll?.(e);
      if (!showScrollProgress) return;
      const el = containerRef.current;
      const bar = progressBarRef.current;
      if (!el || !bar) return;
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      const ratio = maxScroll > 0 ? Math.max(0, Math.min(1, el.scrollTop / maxScroll)) : 0;
      bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
    };

    const transitionValue = isDragging
      ? 'none'
      : 'transform 340ms cubic-bezier(0.22, 1.38, 0.36, 1)';

    return (
      <div
        ref={setMergedRef}
        data-elastic-scroll="true"
        onScroll={handleScroll}
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={(e) => handleTouchRelease(e, onTouchEnd)}
        onTouchCancel={(e) => handleTouchRelease(e, onTouchCancel)}
        className={`wise-win11-scroll overflow-y-auto ${className}`}
        {...rest}
      >
        {showScrollProgress ? (
          <div className="wise-scroll-progress" aria-hidden="true">
            <div
              ref={progressBarRef}
              data-scroll-progress="true"
              className="wise-scroll-progress-bar"
              style={{ transform: 'scaleX(0)' }}
            />
          </div>
        ) : null}
        <div
          className={innerClassName}
          style={{
            transform: `translate3d(0, ${bounceY}px, 0)`,
            transition: transitionValue,
          }}
        >
          {children}
        </div>
      </div>
    );
  }
);

ElasticScrollArea.displayName = 'ElasticScrollArea';
