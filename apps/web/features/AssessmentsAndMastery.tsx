'use client';

import React, { useState } from 'react';
import { Award, CalendarClock, CheckCircle, ClipboardList, RefreshCw } from 'lucide-react';
import { Alert, Badge, Button, Card, Select, Textarea, type BadgeVariant } from '@/components/ui';
import { apiFetch, type MasteryObjective, type UserSession } from '@/lib/api';
import type { CourseItem, ResourceItem } from '@/features/LibraryAndViewer';

export interface ReviewItem {
  objective_id: string;
  schedule_label: string;
  mastery_score: number;
  objective_title: string;
}

interface AssessmentChoice {
  id: string;
  choice_text: string;
}

interface AssessmentItem {
  id: string;
  prompt: string;
  choices?: AssessmentChoice[];
}

interface AssessmentDetail {
  assessment: {
    title: string;
    assessment_kind: string;
  };
  items: AssessmentItem[];
}

interface GradedResult {
  score: number;
  max_score: number;
  percentage: number;
  items: Array<{
    item_id: string;
    awarded_points: number;
    max_points: number;
    feedback: string;
  }>;
}

interface RemediationPlan {
  needs_remediation: boolean;
  message?: string;
  target_objective?: { title: string };
  escalated_from_prerequisite_for?: { title: string };
  steps?: Array<{ step: number; name: string; content: string }>;
}

interface AnswerPayload {
  choice_id?: string;
  text?: string;
}

interface AssessmentsAndMasteryProps {
  session: UserSession;
  courses: CourseItem[];
  resources: ResourceItem[];
  mastery: MasteryObjective[];
  reviews: ReviewItem[];
  mode: 'assessments' | 'mastery';
  onRefresh: () => Promise<void>;
}

const STATE_STYLES: Record<string, { label: string; variant: BadgeVariant }> = {
  not_assessed: { label: 'Pas encore évalué', variant: 'neutral' },
  to_review: { label: 'À revoir', variant: 'danger' },
  in_progress: { label: 'En cours', variant: 'warning' },
  mastered: { label: 'Maîtrisé', variant: 'success' },
  revalidate: { label: 'À revalider', variant: 'purple' },
};

export function AssessmentsAndMastery({
  session,
  courses,
  resources,
  mastery,
  reviews,
  mode,
  onRefresh,
}: AssessmentsAndMasteryProps) {
  const [courseId, setCourseId] = useState(courses[0]?.id || '');
  const [resourceId, setResourceId] = useState(resources[0]?.id || '');
  const [kind, setKind] = useState<'quiz' | 'diagnostic'>('quiz');
  const [activeAssessment, setActiveAssessment] = useState<AssessmentDetail | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerPayload>>({});
  const [gradedResult, setGradedResult] = useState<GradedResult | null>(null);
  const [remediation, setRemediation] = useState<RemediationPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGenerateAndStart = async () => {
    if (!courseId || !resourceId) {
      setError('Sélectionnez un cours et un support indexé.');
      return;
    }
    setError(null);
    setGradedResult(null);
    setLoading(true);
    try {
      const gen = await apiFetch<{ assessment_id: string }>('/assessments/generate', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          course_id: courseId,
          source_resource_id: resourceId,
          title:
            kind === 'diagnostic'
              ? 'Diagnostic initial (non certificatif)'
              : 'Quiz de vérification sourcé',
          assessment_kind: kind,
          difficulty: 'standard',
          question_count: 3,
          auto_publish: true,
        }),
      });
      const detail = await apiFetch<AssessmentDetail>(`/assessments/${gen.assessment_id}`, {
        token: session.access_token,
        orgId: session.user.active_org_id,
      });
      const att = await apiFetch<{ id: string }>(`/assessments/${gen.assessment_id}/attempts`, {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
      });
      setActiveAssessment(detail);
      setAttemptId(att.id);
      setAnswers({});
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de générer le quiz.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitAttempt = async () => {
    if (!attemptId || !activeAssessment) return;
    setLoading(true);
    setError(null);
    try {
      for (const item of activeAssessment.items) {
        if (answers[item.id]) {
          await apiFetch(`/attempts/${attemptId}/answers`, {
            method: 'PUT',
            token: session.access_token,
            orgId: session.user.active_org_id,
            body: JSON.stringify({ item_id: item.id, answer_payload: answers[item.id] }),
          });
        }
      }
      const res = await apiFetch<GradedResult>(`/attempts/${attemptId}/submit`, {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
      });
      setGradedResult(res);
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la correction.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadRemediation = async () => {
    if (!courseId) return;
    setError(null);
    try {
      const plan = await apiFetch<RemediationPlan>('/remediation/plan', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({ course_id: courseId }),
      });
      setRemediation(plan);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de préparer la remédiation.');
    }
  };

  if (mode === 'mastery') {
    return (
      <div className="space-y-6">
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-ink flex items-center gap-2">
                <Award className="h-5 w-5 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
                Progression par objectif (Mastery Engine déterministe v2.0)
              </h2>
              <p className="text-xs text-muted">
                Calculé exclusivement à partir de vos évidences enregistrées — jamais inventé par le modèle IA.
              </p>
            </div>
            <Button type="button" size="sm" onClick={handleLoadRemediation}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Générer un plan de remédiation
            </Button>
          </div>

          {error && (
            <Alert variant="danger" className="text-xs">
              {error}
            </Alert>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-subtle text-xs uppercase text-muted">
                <tr>
                  <th className="py-2 pr-3">Objectif</th>
                  <th className="py-2 pr-3">État</th>
                  <th className="py-2 pr-3">Score</th>
                  <th className="py-2 pr-3">Confiance</th>
                  <th className="py-2">Évidences</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {mastery.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-xs text-muted">
                      Aucun objectif disponible. Rejoignez un cours ou créez un objectif pédagogique.
                    </td>
                  </tr>
                ) : (
                  mastery.map((m) => {
                    const st = STATE_STYLES[m.mastery_state] || STATE_STYLES.not_assessed;
                    return (
                      <tr key={m.objective_id}>
                        <td className="py-3 pr-3">
                          <p className="font-medium text-ink">{m.objective_title}</p>
                          <p className="text-xs text-muted">{m.course_title}</p>
                        </td>
                        <td className="py-3 pr-3">
                          <Badge variant={st.variant}>{st.label}</Badge>
                        </td>
                        <td className="py-3 pr-3 font-semibold text-ink">{m.display_label}</td>
                        <td className="py-3 pr-3 text-muted">{Math.round(m.confidence_score)} %</td>
                        <td className="py-3 text-muted">{m.evidence_count}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Spaced Repetition Schedule J+1 / J+3 / J+7 */}
        <Card className="space-y-3">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
            Plan de révision espacé (J+1 / J+3 / J+7)
          </h3>
          {reviews.length === 0 ? (
            <p className="text-xs text-muted">
              Complétez un diagnostic ou un quiz pour programmer automatiquement vos prochains rappels.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {reviews.map((rev) => (
                <div key={rev.objective_id} className="rounded-xl border border-subtle p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-brand-700 dark:text-indigo-300">{rev.schedule_label}</span>
                    <span className="text-muted">{Math.round(rev.mastery_score)} %</span>
                  </div>
                  <p className="font-medium text-ink">{rev.objective_title}</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* 3-step Remediation Plan */}
        {remediation && (
          <Card className="border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/30 space-y-3">
            <h3 className="text-sm font-bold text-ink">Plan de remédiation ciblée en 3 étapes</h3>
            {!remediation.needs_remediation ? (
              <p className="text-xs text-muted">{remediation.message}</p>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-ink">
                  Objectif ciblé : <strong>{remediation.target_objective?.title}</strong>
                  {remediation.escalated_from_prerequisite_for && (
                    <> (prérequis remonté depuis « {remediation.escalated_from_prerequisite_for.title} »)</>
                  )}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {remediation.steps?.map((s) => (
                    <div
                      key={s.step}
                      className="rounded-xl bg-elevated border border-subtle p-3 text-xs space-y-1"
                    >
                      <p className="font-bold text-brand-700 dark:text-indigo-300">
                        Étape {s.step} · {s.name}
                      </p>
                      <p className="text-muted">{s.content}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <Card className="space-y-4">
        <h2 className="text-base font-bold text-ink flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
          Générer un Quiz ou un Diagnostic initial sourcé
        </h2>
        {error && (
          <Alert variant="danger" className="text-xs">
            {error}
          </Alert>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <Select
            label="Cours"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
          >
            <option value="">Choisir un cours</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </Select>
          <Select
            label="Support indexé"
            value={resourceId}
            onChange={(e) => setResourceId(e.target.value)}
          >
            <option value="">Choisir un support indexé</option>
            {resources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </Select>
          <Select
            label="Type d'évaluation"
            value={kind}
            onChange={(e) => setKind(e.target.value as 'quiz' | 'diagnostic')}
          >
            <option value="quiz">Quiz d&apos;entraînement (poids 0,80)</option>
            <option value="diagnostic">Diagnostic initial non certificatif (poids 0,50)</option>
          </Select>
          <Button type="button" isLoading={loading} onClick={handleGenerateAndStart}>
            {loading ? 'Préparation…' : 'Lancer'}
          </Button>
        </div>
      </Card>

      {activeAssessment && !gradedResult && (
        <Card className="space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-ink">{activeAssessment.assessment.title}</h3>
            <Badge variant="brand">
              {activeAssessment.assessment.assessment_kind === 'diagnostic'
                ? 'Diagnostic non certificatif'
                : 'Quiz sourcé'}
            </Badge>
          </div>

          {activeAssessment.items.map((item, idx) => (
            <div key={item.id} className="rounded-xl border border-subtle p-4 space-y-3">
              <p className="text-sm font-semibold text-ink">
                {idx + 1}. {item.prompt}
              </p>
              {item.choices && item.choices.length > 0 ? (
                <fieldset className="space-y-2">
                  <legend className="sr-only">{item.prompt}</legend>
                  {item.choices.map((ch) => (
                    <label
                      key={ch.id}
                      className="flex items-start gap-2.5 rounded-lg border border-subtle p-2.5 text-sm cursor-pointer hover:bg-surface"
                    >
                      <input
                        type="radio"
                        name={item.id}
                        checked={answers[item.id]?.choice_id === ch.id}
                        onChange={() =>
                          setAnswers((prev) => ({ ...prev, [item.id]: { choice_id: ch.id } }))
                        }
                        className="mt-1"
                      />
                      <span>{ch.choice_text}</span>
                    </label>
                  ))}
                </fieldset>
              ) : (
                <Textarea
                  label={`Réponse à la question ${idx + 1}`}
                  srOnlyLabel
                  rows={3}
                  value={answers[item.id]?.text || ''}
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [item.id]: { text: e.target.value } }))
                  }
                  placeholder="Rédigez votre réponse à partir du cours…"
                />
              )}
            </div>
          ))}

          <Button type="button" variant="success" isLoading={loading} onClick={handleSubmitAttempt}>
            {loading ? 'Correction…' : 'Soumettre et corriger'}
          </Button>
        </Card>
      )}

      {gradedResult && (
        <Card className="border-emerald-200 dark:border-emerald-800 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-ink flex items-center gap-2">
              <CheckCircle className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              Correction formative : {gradedResult.score} / {gradedResult.max_score} ({gradedResult.percentage} %)
            </h3>
          </div>
          <div className="space-y-2">
            {gradedResult.items.map((it, i) => (
              <div key={it.item_id} className="rounded-xl border border-subtle p-3 text-xs space-y-1">
                <p className="font-semibold text-ink">
                  Question #{i + 1} · {it.awarded_points}/{it.max_points} pt
                </p>
                <p className="text-muted">{it.feedback}</p>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
