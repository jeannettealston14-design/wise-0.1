'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Award, Clock, Save } from 'lucide-react';
import { Alert, Badge, Button, Card } from '@/components/ui';
import { apiFetch, type UserSession } from '@/lib/api';

export interface ConcoursChoiceOption {
  key: string;
  label: string;
}

export type ConcoursChoice = string | ConcoursChoiceOption;

export interface ConcoursQuestion {
  id: string;
  prompt: string;
  choices: readonly ConcoursChoice[];
}

function getChoiceValue(choice: ConcoursChoice): string {
  return typeof choice === 'string' ? choice : choice.key;
}

function getChoiceDisplay(choice: ConcoursChoice): string {
  return typeof choice === 'string' ? choice : `${choice.key}. ${choice.label}`;
}

export interface ConcoursScoringPolicy {
  correct?: number;
  wrong?: number;
  blank?: number;
}

export interface ConcoursStudioProps {
  session: UserSession;
  courseId?: string;
  questions: ConcoursQuestion[];
  durationMinutes?: number;
  paperId?: string;
  paperTitle?: string;
  scoringPolicy?: ConcoursScoringPolicy;
}

function formatNumFr(value: number, signed = false): string {
  const formatted = String(value).replace('.', ',');
  if (signed && value > 0) return `+${formatted}`;
  return formatted;
}

function computeRemainingSeconds(deadlineIso: string | null, fallbackMinutes: number): number {
  if (deadlineIso) {
    const ms = Date.parse(deadlineIso) - Date.now();
    if (Number.isFinite(ms)) {
      return Math.max(0, Math.ceil(ms / 1000));
    }
  }
  return Math.max(0, Math.round(fallbackMinutes * 60));
}

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ConcoursStudio({
  session,
  courseId,
  questions,
  durationMinutes = 60,
  paperId,
  paperTitle,
  scoringPolicy,
}: ConcoursStudioProps) {
  const [compositionId, setCompositionId] = useState<string | null>(null);
  const [deadlineAt, setDeadlineAt] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [draftState, setDraftState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [scoreSummary, setScoreSummary] = useState<{
    indicative_score: number;
    details?: { correct_count?: number; wrong_count?: number; blank_count?: number };
  } | null>(null);

  const answersRef = useRef<Record<string, string>>(answers);
  answersRef.current = answers;
  const autoSubmittedRef = useRef<boolean>(false);

  // Reset active session state cleanly when switching to another exam paper
  useEffect(() => {
    setCompositionId(null);
    setDeadlineAt(null);
    setRemainingSeconds(null);
    setAnswers({});
    setScoreSummary(null);
    setError(null);
    setDraftState('idle');
    autoSubmittedRef.current = false;
  }, [paperId]);

  const effectiveCorrect = scoringPolicy?.correct ?? 1.0;
  const effectiveWrong = scoringPolicy?.wrong ?? -0.25;
  const effectiveBlank = scoringPolicy?.blank ?? 0.0;

  const submitConcours = useCallback(async () => {
    if (!compositionId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{
        indicative_score: number;
        details?: { correct_count?: number; wrong_count?: number; blank_count?: number };
      }>(`/compositions/${compositionId}/submit`, {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({ answers: answersRef.current }),
      });
      setScoreSummary(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la soumission Concours.');
    } finally {
      setBusy(false);
    }
  }, [busy, compositionId, session.access_token, session.user.active_org_id]);

  // Live countdown synced to authoritative server deadline_at
  useEffect(() => {
    if (!compositionId || !deadlineAt || scoreSummary) return;

    const updateTick = () => {
      const next = computeRemainingSeconds(deadlineAt, durationMinutes);
      setRemainingSeconds(next);
      if (next <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void submitConcours();
      }
    };

    updateTick();
    const timerId = window.setInterval(updateTick, 1000);
    return () => window.clearInterval(timerId);
  }, [compositionId, deadlineAt, durationMinutes, scoreSummary, submitConcours]);

  const startConcours = async () => {
    setBusy(true);
    setError(null);
    setScoreSummary(null);
    setDraftState('idle');
    autoSubmittedRef.current = false;
    try {
      const created = await apiFetch<{ id: string; deadline_at?: string | null }>(
        '/assessments/concours',
        {
          method: 'POST',
          token: session.access_token,
          orgId: session.user.active_org_id,
          body: JSON.stringify({
            course_id: courseId || null,
            paper_id: paperId || null,
            duration_minutes: durationMinutes,
            scoring_policy: {
              correct: effectiveCorrect,
              wrong: effectiveWrong,
              blank: effectiveBlank,
            },
          }),
        }
      );
      const effectiveDeadline =
        created.deadline_at ||
        new Date(Date.now() + Math.max(1, durationMinutes) * 60 * 1000).toISOString();
      setCompositionId(created.id);
      setDeadlineAt(effectiveDeadline);
      setRemainingSeconds(computeRemainingSeconds(effectiveDeadline, durationMinutes));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de démarrer le mode Concours.');
    } finally {
      setBusy(false);
    }
  };

  const persistDraft = async (compId: string, nextAnswers: Record<string, string>) => {
    setDraftState('saving');
    try {
      await apiFetch(`/compositions/${compId}/draft`, {
        method: 'PATCH',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({ draft_answers: nextAnswers }),
      });
      setDraftState('saved');
    } catch {
      setDraftState('error');
    }
  };

  const updateAnswer = (questionId: string, choiceValue: string | null) => {
    const nextAnswers = { ...answers };
    if (choiceValue === null) {
      delete nextAnswers[questionId];
    } else {
      nextAnswers[questionId] = choiceValue;
    }
    setAnswers(nextAnswers);
    if (compositionId && !scoreSummary) {
      void persistDraft(compositionId, nextAnswers);
    }
  };

  const policyShortLabel = `${formatNumFr(effectiveCorrect, true)} / ${formatNumFr(effectiveWrong)} / ${formatNumFr(effectiveBlank)}`;
  const isDangerCountdown = remainingSeconds !== null && remainingSeconds < 300;

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Award className="h-4 w-4 text-[var(--wise-accent-text)] shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[var(--wise-t1)]">
              Mode Concours · Barème {policyShortLabel}
            </h3>
            {paperTitle ? (
              <p className="text-xs text-[var(--wise-t3)] truncate">{paperTitle}</p>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="brand" className="tabular-nums">
            Bonne {formatNumFr(effectiveCorrect, true)} · Fausse {formatNumFr(effectiveWrong)} · Blanc {formatNumFr(effectiveBlank)}
          </Badge>
          {compositionId && remainingSeconds !== null && !scoreSummary ? (
            <Badge
              variant={isDangerCountdown ? 'danger' : 'warning'}
              role="timer"
              aria-label="Temps restant pour la composition"
              data-testid="concours-countdown-timer"
              className="tabular-nums font-mono"
            >
              <Clock className="h-3 w-3 mr-1" aria-hidden="true" />
              {formatCountdown(remainingSeconds)}
            </Badge>
          ) : null}
          {draftState === 'saving' ? (
            <Badge variant="neutral">Sauvegarde…</Badge>
          ) : draftState === 'saved' ? (
            <Badge variant="success">
              <Save className="h-3 w-3 mr-1" aria-hidden="true" />
              Brouillon enregistré
            </Badge>
          ) : null}
        </div>
      </div>

      {error ? (
        <Alert variant="danger" className="text-xs">
          {error}
        </Alert>
      ) : null}

      {scoreSummary ? (
        <Alert variant="info" className="text-xs tabular-nums">
          Score obtenu : {scoreSummary.indicative_score} pts (exactes :{' '}
          {scoreSummary.details?.correct_count ?? 0}, fausses :{' '}
          {scoreSummary.details?.wrong_count ?? 0}, blanches :{' '}
          {scoreSummary.details?.blank_count ?? 0}).
        </Alert>
      ) : null}

      <div className="space-y-3">
        {questions.map((q, qIdx) => {
          const selected = answers[q.id] || '';
          return (
            <fieldset
              key={q.id}
              className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3 space-y-2"
            >
              <legend className="text-xs font-semibold text-[var(--wise-t1)] px-1">
                Question {qIdx + 1} : {q.prompt}
              </legend>
              <div className="flex flex-wrap gap-2">
                {q.choices.map((choice) => {
                  const choiceValue = getChoiceValue(choice);
                  const choiceDisplay = getChoiceDisplay(choice);
                  return (
                    <button
                      key={choiceValue}
                      type="button"
                      aria-pressed={selected === choiceValue}
                      disabled={Boolean(scoreSummary)}
                      onClick={() => updateAnswer(q.id, choiceValue)}
                      className={`min-h-[44px] rounded-[var(--wise-r-control)] px-3 py-2 text-xs font-medium border transition-colors ${
                        selected === choiceValue
                          ? 'bg-[var(--wise-accent)] text-[var(--wise-on-accent)] border-[var(--wise-accent)]'
                          : 'bg-[var(--wise-s1)] text-[var(--wise-t1)] border-[var(--wise-b2)] hover:border-[var(--wise-accent)]'
                      }`}
                    >
                      {choiceDisplay}
                    </button>
                  );
                })}
                <button
                  type="button"
                  aria-pressed={selected === ''}
                  disabled={Boolean(scoreSummary)}
                  onClick={() => updateAnswer(q.id, null)}
                  className={`min-h-[44px] rounded-[var(--wise-r-control)] px-3 py-2 text-xs font-medium border transition-colors ${
                    selected === ''
                      ? 'bg-[var(--wise-s3)] text-[var(--wise-t1)] border-[var(--wise-b3)] font-semibold'
                      : 'bg-[var(--wise-s1)] text-[var(--wise-t3)] border-[var(--wise-b2)] hover:text-[var(--wise-t1)]'
                  }`}
                >
                  Laisser blanc (0 pt)
                </button>
              </div>
            </fieldset>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-2">
        {!compositionId ? (
          <Button
            type="button"
            onClick={() => void startConcours()}
            disabled={busy}
            className="min-h-[44px] tabular-nums"
          >
            Démarrer le chrono Concours ({durationMinutes} min)
          </Button>
        ) : !scoreSummary ? (
          <Button
            type="button"
            variant="success"
            onClick={() => void submitConcours()}
            disabled={busy}
            className="min-h-[44px]"
          >
            Soumettre la copie Concours
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setCompositionId(null);
              setDeadlineAt(null);
              setRemainingSeconds(null);
              setAnswers({});
              setScoreSummary(null);
              setDraftState('idle');
              autoSubmittedRef.current = false;
            }}
            className="min-h-[44px]"
          >
            Nouvelle tentative
          </Button>
        )}
      </div>
    </Card>
  );
}
