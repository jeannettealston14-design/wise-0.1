'use client';

import React, { useEffect, useState } from 'react';
import { Activity, KeyRound, PlusCircle, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { apiFetch, type UserSession } from '@/lib/api';

export function TeacherSpace({
  session,
  courses,
  onRefresh,
}: {
  session: UserSession;
  courses: any[];
  onRefresh: () => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('Sciences');
  const [level, setLevel] = useState('Terminale');
  const [objTitle, setObjTitle] = useState('');
  const [selectedCourse, setSelectedCourse] = useState(courses[0]?.id || '');
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<any | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const createCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<any>('/courses', {
      method: 'POST',
      token: session.access_token,
      orgId: session.user.active_org_id,
      body: JSON.stringify({ title, subject, education_level: level, visibility: 'private' }),
    });
    setSelectedCourse(res.id);
    setTitle('');
    setFeedback(`Cours « ${res.title} » créé.`);
    await onRefresh();
  };

  const addObjective = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourse || !objTitle.trim()) return;
    await apiFetch(`/courses/${selectedCourse}/objectives`, {
      method: 'POST',
      token: session.access_token,
      body: JSON.stringify({ title: objTitle }),
    });
    setObjTitle('');
    setFeedback('Objectif pédagogique ajouté.');
    await onRefresh();
  };

  const generateInvite = async () => {
    if (!selectedCourse) return;
    const inv = await apiFetch<any>(`/courses/${selectedCourse}/invitations`, {
      method: 'POST',
      token: session.access_token,
      body: JSON.stringify({ expires_in_hours: 168, max_uses: 50 }),
    });
    setInviteCode(inv.invite_code);
  };

  const loadAnalytics = async () => {
    if (!selectedCourse) return;
    const data = await apiFetch<any>(`/courses/${selectedCourse}/analytics`, {
      token: session.access_token,
    });
    setAnalytics(data);
  };

  return (
    <div className="space-y-5">
      {feedback && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form onSubmit={createCourse} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-bold text-ink flex items-center gap-2">
            <PlusCircle className="h-4 w-4 text-brand-600" />
            Créer un cours de classe
          </h2>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Titre du cours (ex. Biologie cellulaire)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Matière"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              required
              value={level}
              onChange={(e) => setLevel(e.target.value)}
              placeholder="Niveau"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold px-4 py-2"
          >
            Créer le cours
          </button>
        </form>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-bold text-ink flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-brand-600" />
            Objectifs, code d&apos;invitation & suivi de classe
          </h2>
          <select
            value={selectedCourse}
            onChange={(e) => setSelectedCourse(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">Sélectionner un cours</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          <form onSubmit={addObjective} className="flex gap-2">
            <input
              type="text"
              value={objTitle}
              onChange={(e) => setObjTitle(e.target.value)}
              placeholder="Nouvel objectif pédagogique…"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold hover:bg-slate-50"
            >
              Ajouter
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={generateInvite}
              className="rounded-lg bg-brand-50 text-brand-700 px-3 py-2 text-xs font-semibold hover:bg-brand-100"
            >
              Générer un code d&apos;invitation (7 j)
            </button>
            <button
              type="button"
              onClick={loadAnalytics}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold hover:bg-slate-50"
            >
              Voir progression & alertes OCR
            </button>
          </div>

          {inviteCode && (
            <div className="rounded-xl bg-slate-900 text-white px-4 py-2.5 text-sm font-mono tracking-widest">
              Code classe : {inviteCode}
            </div>
          )}
        </div>
      </div>

      {analytics && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <Users className="h-4 w-4 text-brand-600" />
            Vue classe MVP — {analytics.course_title} ({analytics.active_learners} apprenant(s) inscrit(s))
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl bg-slate-50 p-3 space-y-1.5">
              <p className="font-semibold text-ink">Objectifs les plus difficiles</p>
              {analytics.objectives_difficulty.map((o: any) => (
                <p key={o.objective_id}>
                  • {o.title} — moy. {o.avg_mastery ?? 'N/A'} % ({o.struggling_count} en difficulté)
                </p>
              ))}
            </div>
            <div className="rounded-xl bg-slate-50 p-3 space-y-1.5">
              <p className="font-semibold text-ink">Alertes d&apos;extraction supports</p>
              {analytics.extraction_alerts.map((a: any) => (
                <p key={a.version_id}>
                  • {a.title} (v{a.version_no}) — {a.blocks_needing_review} bloc(s) à vérifier
                </p>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function ParentConsentSpace({ session }: { session: UserSession }) {
  const [data, setData] = useState<any | null>(null);
  const [learnerEmail, setLearnerEmail] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const res = await apiFetch<any>('/guardians/links', { token: session.access_token });
    setData(res);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const linkAndGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const link = await apiFetch<any>('/guardians/links', {
      method: 'POST',
      token: session.access_token,
      body: JSON.stringify({ learner_email: learnerEmail, relationship_label: 'parent' }),
    });
    await apiFetch('/guardians/consents', {
      method: 'POST',
      token: session.access_token,
      body: JSON.stringify({
        learner_guardian_id: link.id,
        consent_scope: 'all_required',
        notice_version: 'v2.0-2026-11',
      }),
    });
    setMsg('Lien activé et consentement parental vérifié enregistré.');
    setLearnerEmail('');
    await load();
  };

  const revoke = async (consentId: string) => {
    await apiFetch(`/guardians/consents/${consentId}/revoke`, {
      method: 'POST',
      token: session.access_token,
    });
    setMsg('Consentement révoqué immédiatement : les traitements IA du mineur sont bloqués.');
    await load();
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <h2 className="text-base font-bold text-ink flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-brand-600" />
        Gestion du consentement parental (F-017)
      </h2>
      <p className="text-xs text-slate-600 leading-relaxed">
        {data?.notice?.summary ||
          "Au MVP, l'espace parent gère exclusivement les notices, l'octroi et la révocation du consentement (pas de lecture automatique des conversations privées de l'élève)."}
      </p>
      {msg && <div className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{msg}</div>}

      {(session.user.platform_role === 'guardian' || session.user.platform_role === 'admin') && (
        <form onSubmit={linkAndGrant} className="flex flex-wrap gap-2">
          <input
            type="email"
            required
            value={learnerEmail}
            onChange={(e) => setLearnerEmail(e.target.value)}
            placeholder="E-mail du compte apprenant mineur"
            className="flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 text-xs font-semibold"
          >
            Lier & accorder le consentement
          </button>
        </form>
      )}

      <div className="space-y-2">
        {(data?.consents || []).map((c: any) => (
          <div key={c.id} className="rounded-xl border border-slate-200 p-3 flex items-center justify-between text-xs">
            <div>
              <p className="font-semibold text-ink">
                Périmètre : {c.consent_scope} · Notice {c.notice_version}
              </p>
              <p className="text-slate-500">Statut : {c.consent_status}</p>
            </div>
            {c.consent_status === 'granted' && session.user.platform_role !== 'learner' && (
              <button
                type="button"
                onClick={() => revoke(c.id)}
                className="rounded-lg border border-red-200 text-red-700 px-3 py-1.5 font-semibold hover:bg-red-50"
              >
                Révoquer
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminSpace({ session }: { session: UserSession }) {
  const [overview, setOverview] = useState<any | null>(null);
  const [audit, setAudit] = useState<any[]>([]);
  const [dlq, setDlq] = useState<any[]>([]);

  const load = async () => {
    const [ov, au, dj] = await Promise.all([
      apiFetch<any>('/admin/overview', { token: session.access_token }),
      apiFetch<any>('/admin/audit?limit=25', { token: session.access_token }),
      apiFetch<any>('/admin/dlq', { token: session.access_token }),
    ]);
    setOverview(ov);
    setAudit(au.events || []);
    setDlq(dj.jobs || []);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const retryJob = async (jobId: string) => {
    await apiFetch(`/admin/dlq/${jobId}/retry`, { method: 'POST', token: session.access_token });
    await load();
  };

  return (
    <div className="space-y-5">
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Utilisateurs actifs</p>
            <p className="text-2xl font-bold text-ink mt-1">{overview.users.active}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Jobs réussis / DLQ</p>
            <p className="text-2xl font-bold text-ink mt-1">
              {overview.jobs.succeeded} / <span className="text-red-600">{overview.jobs.dlq_count}</span>
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Coût IA mensuel</p>
            <p className="text-2xl font-bold text-ink mt-1">${overview.ai_budget.month_cost_usd.toFixed(4)}</p>
            <p className="text-[11px] text-slate-500">Alerte : {overview.ai_budget.alert_state}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Latence API p95</p>
            <p className="text-2xl font-bold text-ink mt-1">{overview.runtime_metrics.latency_ms.p95} ms</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-red-600" />
            Jobs en échec / DLQ ({dlq.length})
          </h3>
          {dlq.length === 0 ? (
            <p className="text-xs text-slate-500">Aucun job en DLQ.</p>
          ) : (
            dlq.map((j) => (
              <div key={j.id} className="rounded-lg border border-slate-200 p-2.5 text-xs flex justify-between gap-2">
                <div>
                  <p className="font-semibold text-ink">{j.job_type} ({j.status})</p>
                  <p className="text-red-700">{j.error_message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => retryJob(j.id)}
                  className="shrink-0 rounded-lg border border-slate-300 px-2.5 py-1 font-medium hover:bg-slate-50"
                >
                  Relancer
                </button>
              </div>
            ))
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <Activity className="h-4 w-4 text-brand-600" />
            Journal d&apos;audit récent (app_admin)
          </h3>
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 text-xs">
            {audit.map((ev) => (
              <div key={ev.id} className="py-2 flex justify-between gap-2">
                <span className="font-mono font-semibold text-ink">{ev.action}</span>
                <span className="text-slate-500">{ev.entity_type}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
