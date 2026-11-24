'use client';

import React, { useState } from 'react';
import { Award, CalendarClock, CheckCircle, ClipboardList, RefreshCw } from 'lucide-react';
import { apiFetch, type MasteryObjective, type UserSession } from '@/lib/api';

interface AssessmentsAndMasteryProps {
  session: UserSession;
  courses: any[];
  resources: any[];
  mastery: MasteryObjective[];
  reviews: any[];
  mode: 'assessments' | 'mastery';
  onRefresh: () => Promise<void>;
}

const STATE_STYLES: Record<string, { label: string; cls: string }> = {
  not_assessed: { label: 'Pas encore évalué', cls: 'bg-slate-100 text-slate-600' },
  to_review: { label: 'À revoir', cls: 'bg-red-50 text-red-700' },
  in_progress: { label: 'En cours', cls: 'bg-amber-50 text-amber-800' },
  mastered: { label: 'Maîtrisé', cls: 'bg-emerald-50 text-emerald-700' },
  revalidate: { label: 'À revalider', cls: 'bg-purple-50 text-purple-700' },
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
  const [activeAssessment, setActiveAssessment] = useState<any | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [gradedResult, setGradedResult] = useState<any | null>(null);
  const [remediation, setRemediation] = useState<any | null>(null);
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
      const gen = await apiFetch<any>('/assessments/generate', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          course_id: courseId,
          source_resource_id: resourceId,
          title: kind === 'diagnostic' ? 'Diagnostic initial (non certificatif)' : 'Quiz de vérification sourcé',
          assessment_kind: kind,
          difficulty: 'standard',
          question_count: 3,
          auto_publish: true,
        }),
      });
      const detail = await apiFetch<any>(`/assessments/${gen.assessment_id}`, {
        token: session.access_token,
        orgId: session.user.active_org_id,
      });
      const att = await apiFetch<any>(`/assessments/${gen.assessment_id}/attempts`, {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
      });
      setActiveAssessment(detail);
      setAttemptId(att.id);
      setAnswers({});
    } catch (err: any) {
      setError(err.message || 'Impossible de générer le quiz.');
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
      const res = await apiFetch<any>(`/attempts/${attemptId}/submit`, {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
      });
      setGradedResult(res);
      await onRefresh();
    } catch (err: any) {
      setError(err.message || 'Erreur lors de la correction.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadRemediation = async () => {
    if (!courseId) return;
    setError(null);
    try {
      const plan = await apiFetch<any>('/remediation/plan', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({ course_id: courseId }),
      });
      setRemediation(plan);
    } catch (err: any) {
      setError(err.message || 'Impossible de préparer la remédiation.');
    }
  };

  if (mode === 'mastery') {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-ink flex items-center gap-2">
                <Award className="h-5 w-5 text-brand-600" />
                Progression par objectif (Mastery Engine déterministe v2.0)
              </h2>
              <p className="text-xs text-slate-500">
                Calculé exclusivement à partir de vos évidences enregistrées — jamais inventé par le modèle IA.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLoadRemediation}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-3.5 py-2 text-xs font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Générer un plan de remédiation
            </button>
          </div>

          {error && <div className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</div>}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Objectif</th>
                  <th className="py-2 pr-3">État</th>
                  <th className="py-2 pr-3">Score</th>
                  <th className="py-2 pr-3">Confiance</th>
                  <th className="py-2">Évidences</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {mastery.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-xs text-slate-500">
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
                          <p className="text-xs text-slate-500">{m.course_title}</p>
                        </td>
                        <td className="py-3 pr-3">
                          <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${st.cls}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="py-3 pr-3 font-semibold">{m.display_label}</td>
                        <td className="py-3 pr-3 text-slate-600">{Math.round(m.confidence_score)} %</td>
                        <td className="py-3 text-slate-600">{m.evidence_count}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Spaced Repetition Schedule J+1 / J+3 / J+7 */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-brand-600" />
            Plan de révision espacé (J+1 / J+3 / J+7)
          </h3>
          {reviews.length === 0 ? (
            <p className="text-xs text-slate-500">
              Complétez un diagnostic ou un quiz pour programmer automatiquement vos prochains rappels.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {reviews.map((rev) => (
                <div key={rev.objective_id} className="rounded-xl border border-slate-200 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-brand-700">{rev.schedule_label}</span>
                    <span className="text-slate-500">{Math.round(rev.mastery_score)} %</span>
                  </div>
                  <p className="font-medium text-ink">{rev.objective_title}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 3-step Remediation Plan */}
        {remediation && (
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-5 space-y-3">
            <h3 className="text-sm font-bold text-indigo-950">Plan de remédiation ciblée en 3 étapes</h3>
            {!remediation.needs_remediation ? (
              <p className="text-xs text-slate-700">{remediation.message}</p>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-indigo-900">
                  Objectif ciblé : <strong>{remediation.target_objective?.title}</strong>
                  {remediation.escalated_from_prerequisite_for && (
                    <> (prérequis remonté depuis « {remediation.escalated_from_prerequisite_for.title} »)</>
                  )}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {remediation.steps?.map((s: any) => (
                    <div key={s.step} className="rounded-xl bg-white border border-indigo-100 p-3 text-xs space-y-1">
                      <p className="font-bold text-brand-700">
                        Étape {s.step} · {s.name}
                      </p>
                      <p className="text-slate-700">{s.content}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="text-base font-bold text-ink flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-brand-600" />
          Générer un Quiz ou un Diagnostic initial sourcé
        </h2>
        {error && <div className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</div>}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <select
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">Choisir un cours</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <select
            value={resourceId}
            onChange={(e) => setResourceId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">Choisir un support indexé</option>
            {resources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as any)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="quiz">Quiz d&apos;entraînement (poids 0,80)</option>
            <option value="diagnostic">Diagnostic initial non certificatif (poids 0,50)</option>
          </select>
          <button
            type="button"
            disabled={loading}
            onClick={handleGenerateAndStart}
            className="rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm px-4 py-2 disabled:opacity-50"
          >
            {loading ? 'Préparation…' : 'Lancer'}
          </button>
        </div>
      </div>

      {activeAssessment && !gradedResult && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-ink">{activeAssessment.assessment.title}</h3>
            <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
              {activeAssessment.assessment.assessment_kind === 'diagnostic'
                ? 'Diagnostic non certificatif'
                : 'Quiz sourcé'}
            </span>
          </div>

          {activeAssessment.items.map((item: any, idx: number) => (
            <div key={item.id} className="rounded-xl border border-slate-200 p-4 space-y-3">
              <p className="text-sm font-semibold text-ink">
                {idx + 1}. {item.prompt}
              </p>
              {item.choices?.length > 0 ? (
                <div className="space-y-2">
                  {item.choices.map((ch: any) => (
                    <label
                      key={ch.id}
                      className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-2.5 text-sm cursor-pointer hover:bg-slate-50"
                    >
                      <input
                        type="radio"
                        name={item.id}
                        checked={answers[item.id]?.choice_id === ch.id}
                        onChange={() => setAnswers((prev) => ({ ...prev, [item.id]: { choice_id: ch.id } }))}
                        className="mt-1"
                      />
                      <span>{ch.choice_text}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <textarea
                  rows={3}
                  value={answers[item.id]?.text || ''}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [item.id]: { text: e.target.value } }))}
                  placeholder="Rédigez votre réponse à partir du cours…"
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-sm"
                />
              )}
            </div>
          ))}

          <button
            type="button"
            disabled={loading}
            onClick={handleSubmitAttempt}
            className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-5 py-2.5 text-sm"
          >
            {loading ? 'Correction…' : 'Soumettre et corriger'}
          </button>
        </div>
      )}

      {gradedResult && (
        <div className="rounded-2xl border border-emerald-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-ink flex items-center gap-2">
              <CheckCircle className="h-5 w-5 text-emerald-600" />
              Correction formative : {gradedResult.score} / {gradedResult.max_score} ({gradedResult.percentage} %)
            </h3>
          </div>
          <div className="space-y-2">
            {gradedResult.items.map((it: any, i: number) => (
              <div key={it.item_id} className="rounded-xl border border-slate-200 p-3 text-xs space-y-1">
                <p className="font-semibold text-ink">
                  Question #{i + 1} · {it.awarded_points}/{it.max_points} pt
                </p>
                <p className="text-slate-700">{it.feedback}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
