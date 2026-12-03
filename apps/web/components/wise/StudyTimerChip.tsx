'use client';

import React, { useEffect, useState } from 'react';
import { Coffee, Pause, Play, RotateCcw, Timer } from 'lucide-react';

type TimerMode = 'focus' | 'break';

const DURATION_SECONDS: Record<TimerMode, number> = {
  focus: 25 * 60,
  break: 5 * 60,
};

function formatSeconds(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function StudyTimerChip() {
  const [mode, setMode] = useState<TimerMode>('focus');
  const [secondsLeft, setSecondsLeft] = useState<number>(DURATION_SECONDS.focus);
  const [running, setRunning] = useState<boolean>(false);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const switchMode = (nextMode: TimerMode) => {
    setRunning(false);
    setMode(nextMode);
    setSecondsLeft(DURATION_SECONDS[nextMode]);
  };

  const resetTimer = () => {
    setRunning(false);
    setSecondsLeft(DURATION_SECONDS[mode]);
  };

  return (
    <section
      aria-label="Minuteur d'étude Pomodoro"
      className="rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s2)] p-2.5 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--wise-t2)]">
          {mode === 'focus' ? (
            <Timer className="h-3.5 w-3.5 text-[var(--wise-accent-text)]" aria-hidden="true" />
          ) : (
            <Coffee className="h-3.5 w-3.5 text-[var(--wise-success)]" aria-hidden="true" />
          )}
          <span>{mode === 'focus' ? 'Concentration' : 'Pause courte'}</span>
        </div>
        <span
          data-testid="study-timer-display"
          className="font-mono text-sm font-bold text-[var(--wise-t1)] tabular-nums"
        >
          {formatSeconds(secondsLeft)}
        </span>
      </div>

      <div className="flex items-center justify-between gap-1.5">
        <div className="inline-flex rounded-[var(--wise-r-control)] bg-[var(--wise-s1)] border border-[var(--wise-b1)] p-0.5">
          <button
            type="button"
            aria-pressed={mode === 'focus'}
            onClick={() => switchMode('focus')}
            className={`px-2 py-1 text-[11px] font-semibold rounded-[calc(var(--wise-r-control)-3px)] transition-colors ${
              mode === 'focus'
                ? 'bg-[var(--wise-accent)] text-[var(--wise-on-accent)]'
                : 'text-[var(--wise-t2)] hover:text-[var(--wise-t1)]'
            }`}
          >
            25m
          </button>
          <button
            type="button"
            aria-pressed={mode === 'break'}
            onClick={() => switchMode('break')}
            className={`px-2 py-1 text-[11px] font-semibold rounded-[calc(var(--wise-r-control)-3px)] transition-colors ${
              mode === 'break'
                ? 'bg-[var(--wise-accent)] text-[var(--wise-on-accent)]'
                : 'text-[var(--wise-t2)] hover:text-[var(--wise-t1)]'
            }`}
          >
            5m
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setRunning((r) => !r)}
            aria-label={running ? "Mettre en pause le minuteur d'étude" : "Démarrer le minuteur d'étude"}
            aria-pressed={running}
            className="h-8 w-8 inline-flex items-center justify-center rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] text-[var(--wise-t1)] hover:border-[var(--wise-accent)] transition-colors"
          >
            {running ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5 translate-x-[0.06em]" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={resetTimer}
            aria-label="Réinitialiser le minuteur d'étude"
            className="h-8 w-8 inline-flex items-center justify-center rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] text-[var(--wise-t2)] hover:text-[var(--wise-t1)] transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
