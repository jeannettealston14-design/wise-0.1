'use client';

import React, { useEffect, useId, useState } from 'react';
import { Coffee, Pause, Play, RotateCcw, Sparkles, Timer, X } from 'lucide-react';
import { BlurIconSwap } from '@/components/ui';

type TimerMode = 'focus' | 'break' | 'longBreak';
type InterleavedActivity = 'Cours' | 'Blurting' | 'Feynman' | 'FSRS' | 'Quiz';

const DURATION_SECONDS: Record<TimerMode, number> = {
  focus: 25 * 60,
  break: 5 * 60,
  longBreak: 15 * 60,
};

const MODE_LABELS: Record<TimerMode, string> = {
  focus: 'Concentration',
  break: 'Pause courte',
  longBreak: 'Pause longue',
};

const INTERLEAVED_ACTIVITIES: readonly InterleavedActivity[] = [
  'Cours',
  'Blurting',
  'Feynman',
  'FSRS',
  'Quiz',
];

function formatSeconds(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function StudyTimerChip() {
  const activitySelectId = useId();
  const [mode, setMode] = useState<TimerMode>('focus');
  const [secondsLeft, setSecondsLeft] = useState<number>(DURATION_SECONDS.focus);
  const [running, setRunning] = useState<boolean>(false);
  const [cycle, setCycle] = useState<number>(1);
  const [activity, setActivity] = useState<InterleavedActivity>('Cours');
  const [showRecallPrompt, setShowRecallPrompt] = useState<boolean>(false);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    if (!running || secondsLeft !== 0) return;
    setRunning(false);
    if (mode === 'focus') {
      setCycle((prev) => (prev >= 4 ? 1 : prev + 1));
      setShowRecallPrompt(true);
    }
  }, [mode, running, secondsLeft]);

  const switchMode = (nextMode: TimerMode) => {
    setRunning(false);
    setMode(nextMode);
    setSecondsLeft(DURATION_SECONDS[nextMode]);
    setShowRecallPrompt(false);
  };

  const resetTimer = () => {
    setRunning(false);
    setSecondsLeft(DURATION_SECONDS[mode]);
    setShowRecallPrompt(false);
  };

  const toggleRunning = () => {
    if (running) {
      setRunning(false);
      return;
    }
    if (secondsLeft === 0) {
      setSecondsLeft(DURATION_SECONDS[mode]);
    }
    setShowRecallPrompt(false);
    setRunning(true);
  };

  const handleGoToBreak = () => {
    const nextBreak: TimerMode = cycle === 1 ? 'longBreak' : 'break';
    switchMode(nextBreak);
  };

  return (
    <section
      aria-label="Minuteur d'étude Pomodoro"
      className="rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s2)] p-2.5 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--wise-t2)] min-w-0">
          <BlurIconSwap
            activeKey={mode === 'focus' ? 'focus' : 'break'}
            items={{
              focus: <Timer className="h-3.5 w-3.5 shrink-0 text-[var(--wise-accent-text)]" aria-hidden="true" />,
              break: <Coffee className="h-3.5 w-3.5 shrink-0 text-[var(--wise-success)]" aria-hidden="true" />,
            }}
          />
          <span className="truncate">{MODE_LABELS[mode]}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="rounded-[var(--wise-r-pill)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--wise-t2)] tabular-nums">
            Cycle {cycle}/4
          </span>
          <span
            data-testid="study-timer-display"
            className="font-mono text-sm font-bold text-[var(--wise-t1)] tabular-nums"
          >
            {formatSeconds(secondsLeft)}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="inline-flex rounded-[var(--wise-r-control)] bg-[var(--wise-s1)] border border-[var(--wise-b1)] p-0.5">
          <button
            type="button"
            data-motion-freq="high"
            aria-pressed={mode === 'focus'}
            onClick={() => switchMode('focus')}
            className={`min-h-[44px] px-2 py-1 text-[11px] font-semibold rounded-[calc(var(--wise-r-control)-3px)] transition-colors ${
              mode === 'focus'
                ? 'bg-[var(--wise-accent)] text-[var(--wise-on-accent)]'
                : 'text-[var(--wise-t2)] hover:text-[var(--wise-t1)]'
            }`}
          >
            25m
          </button>
          <button
            type="button"
            data-motion-freq="high"
            aria-pressed={mode === 'break'}
            onClick={() => switchMode('break')}
            className={`min-h-[44px] px-2 py-1 text-[11px] font-semibold rounded-[calc(var(--wise-r-control)-3px)] transition-colors ${
              mode === 'break'
                ? 'bg-[var(--wise-accent)] text-[var(--wise-on-accent)]'
                : 'text-[var(--wise-t2)] hover:text-[var(--wise-t1)]'
            }`}
          >
            5m
          </button>
          <button
            type="button"
            data-motion-freq="high"
            aria-pressed={mode === 'longBreak'}
            onClick={() => switchMode('longBreak')}
            className={`min-h-[44px] px-2 py-1 text-[11px] font-semibold rounded-[calc(var(--wise-r-control)-3px)] transition-colors ${
              mode === 'longBreak'
                ? 'bg-[var(--wise-accent)] text-[var(--wise-on-accent)]'
                : 'text-[var(--wise-t2)] hover:text-[var(--wise-t1)]'
            }`}
          >
            15m
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            data-motion-freq="high"
            onClick={toggleRunning}
            aria-label={running ? "Mettre en pause le minuteur d'étude" : "Démarrer le minuteur d'étude"}
            aria-pressed={running}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] text-[var(--wise-t1)] hover:border-[var(--wise-accent)] transition-colors"
          >
            <BlurIconSwap
              activeKey={running ? 'pause' : 'play'}
              items={{
                pause: <Pause className="h-3.5 w-3.5" aria-hidden="true" />,
                play: <Play className="h-3.5 w-3.5 translate-x-[0.06em]" aria-hidden="true" />,
              }}
            />
          </button>
          <button
            type="button"
            data-motion-freq="high"
            onClick={resetTimer}
            aria-label="Réinitialiser le minuteur d'étude"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] text-[var(--wise-t2)] hover:text-[var(--wise-t1)] transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div>
        <label htmlFor={activitySelectId} className="sr-only">
          Activité d&apos;étude entrelacée
        </label>
        <select
          id={activitySelectId}
          aria-label="Activité d'étude entrelacée"
          value={activity}
          onChange={(e) => setActivity(e.target.value as InterleavedActivity)}
          className="min-h-[44px] w-full rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] px-2.5 py-1.5 text-xs font-medium text-[var(--wise-t1)] focus:border-[var(--wise-accent)]"
        >
          {INTERLEAVED_ACTIVITIES.map((actItem) => (
            <option key={actItem} value={actItem}>
              Entrelacement : {actItem}
            </option>
          ))}
        </select>
      </div>

      {showRecallPrompt ? (
        <div
          role="status"
          className="wise-success-pulse rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-accent-subtle)] p-2 text-xs text-[var(--wise-t1)] space-y-2"
        >
          <p className="flex items-start gap-1.5 font-semibold leading-snug">
            <Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[var(--wise-accent-text)]" aria-hidden="true" />
            <span>Bilan actif : note 3 idées clés de mémoire avant la pause !</span>
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleGoToBreak}
              className="min-h-[44px] px-2.5 py-1 rounded-[var(--wise-r-control)] bg-[var(--wise-accent)] text-[var(--wise-on-accent)] text-[11px] font-semibold"
            >
              Passer en pause
            </button>
            <button
              type="button"
              onClick={() => setShowRecallPrompt(false)}
              aria-label="Fermer le rappel Testing Effect"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] text-[var(--wise-t2)] hover:text-[var(--wise-t1)] px-2 text-[11px] font-semibold"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="ml-1">Fermer</span>
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
