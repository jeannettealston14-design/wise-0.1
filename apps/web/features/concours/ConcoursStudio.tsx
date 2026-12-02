'use client';

import React, { useState } from 'react';
import { Award, Clock } from 'lucide-react';
import { Alert, Badge, Button, Card } from '@/components/ui';
import { apiFetch, type UserSession } from '@/lib/api';

export interface ConcoursQuestion {
  id: string;
  prompt: string;
  choices: readonly string[];
}

export interface ConcoursStudioProps {
  session: UserSession;
  courseId?: string;
  questions: ConcoursQuestion[];
  durationMinutes?: number;
}

export function ConcoursStudio({
  session,
  courseId,
  questions,
  durationMinutes = 60,
}: ConcoursStudioProps) {
  const [compositionId, setCompositionId] = useState<string | null>(null);
  const [deadlineAt, setDeadlineAt] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scoreSummary, setScoreSummary] = useState<{
    indicative_score: number;
    details?: { correct_count?: number; wrong_count?: number; blank_count?: number };
  } | null>(null);

  const startConcours = async () => {
    setBusy(true);
    setError(null);
    setScoreSummary(null);
    try {
      const created = await apiFetch<{ id: string; deadline_at?: string | null }>(
        '/assessments/concours',
        {
          method: 'POST',
          token: session.access_token,
          orgId: session.user.active_org_id,
          body: JSON.stringify({
            course_id: courseId || null,
            duration_minutes: durationMinutes,
            scoring_policy: { correct: 1.0, wrong: -0.25, blank: 0.0 },
          }),
        }
      );
      setCompositionId(created.id);
      setDeadlineAt(created.deadline_at || null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de démarrer le mode Concours.');
    } finally {
      setBusy(false);
    }
  };

  const submitConcours = async () => {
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
        body: JSON.stringify({ answers }),
      });
      setScoreSummary(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la soumission Concours.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Award className="h-4 w-4 text-brand-600 dark:text-sky-300" aria-hidden="true" />
          <h3 className="text-sm font-bold text-ink">Mode Concours · Barème +1 / -0,25 / 0</h3>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="brand">Bonne +1 · Fausse -0,25 · Blanc 0</Badge>
          {deadlineAt ? (
            <Badge variant="warning">
              <Clock className="h-3 w-3 mr-1" aria-hidden="true" />
              Chrono serveur actif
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
        <Alert variant="info" className="text-xs">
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
            <fieldset key={q.id} className="rounded-xl border border-subtle bg-surface p-3 space-y-2">
              <legend className="text-xs font-semibold text-ink px-1">
                Question {qIdx + 1} : {q.prompt}
              </legend>
              <div className="flex flex-wrap gap-2">
                {q.choices.map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    aria-pressed={selected === choice}
                    onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: choice }))}
                    className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-medium border transition-colors ${
                      selected === choice
                        ? 'bg-brand-600 text-white border-brand-600'
                        : 'bg-elevated text-ink border-subtle hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {choice}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={selected === ''}
                  onClick={() =>
                    setAnswers((prev) => {
                      const next = { ...prev };
                      delete next[q.id];
                      return next;
                    })
                  }
                  className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-medium border transition-colors ${
                    selected === ''
                      ? 'bg-slate-700 text-white border-slate-700'
                      : 'bg-elevated text-muted border-subtle hover:bg-slate-100 dark:hover:bg-slate-800'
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
          <Button type="button" onClick={() => void startConcours()} disabled={busy} className="min-h-[44px]">
            Démarrer le chrono Concours ({durationMinutes} min)
          </Button>
        ) : (
          <Button type="button" variant="success" onClick={() => void submitConcours()} disabled={busy} className="min-h-[44px]">
            Soumettre la copie Concours
          </Button>
        )}
      </div>
    </Card>
  );
}
