'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Activity, KeyRound, PlusCircle, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { Alert, Button, Card, Input, Select } from '@/components/ui';
import { apiFetch, type UserSession } from '@/lib/api';
import type { CourseItem } from '@/features/LibraryAndViewer';

interface CourseAnalytics {
  course_title: string;
  active_learners: number;
  objectives_difficulty: Array<{
    objective_id: string;
    title: string;
    avg_mastery?: number | null;
    struggling_count: number;
  }>;
  extraction_alerts: Array<{
    version_id: string;
    title: string;
    version_no: number;
    blocks_needing_review: number;
  }>;
}

interface GuardianConsent {
  id: string;
  consent_scope: string;
  notice_version: string;
  consent_status: string;
}

interface GuardianLinksResponse {
  notice?: { summary?: string };
  consents?: GuardianConsent[];
}

interface AdminOverview {
  users: { active: number };
  jobs: { succeeded: number; dlq_count: number };
  ai_budget: { month_cost_usd: number; alert_state: string };
  runtime_metrics: { latency_ms: { p95: number } };
}

interface AuditEvent {
  id: string;
  action: string;
  entity_type: string;
}

interface DlqJob {
  id: string;
  job_type: string;
  status: string;
  error_message: string;
}

export function TeacherSpace({
  session,
  courses,
  onRefresh,
}: {
  session: UserSession;
  courses: CourseItem[];
  onRefresh: () => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('Sciences');
  const [level, setLevel] = useState('Terminale');
  const [objTitle, setObjTitle] = useState('');
  const [selectedCourse, setSelectedCourse] = useState(courses[0]?.id || '');
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<CourseAnalytics | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const createCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ id: string; title: string }>('/courses', {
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
    const inv = await apiFetch<{ invite_code: string }>(`/courses/${selectedCourse}/invitations`, {
      method: 'POST',
      token: session.access_token,
      body: JSON.stringify({ expires_in_hours: 168, max_uses: 50 }),
    });
    setInviteCode(inv.invite_code);
  };

  const loadAnalytics = async () => {
    if (!selectedCourse) return;
    const data = await apiFetch<CourseAnalytics>(`/courses/${selectedCourse}/analytics`, {
      token: session.access_token,
    });
    setAnalytics(data);
  };

  return (
    <div className="space-y-5">
      {feedback && (
        <Alert variant="success" className="text-xs">
          {feedback}
        </Alert>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <form onSubmit={createCourse} className="space-y-3">
            <h2 className="text-sm font-bold text-ink flex items-center gap-2">
              <PlusCircle className="h-4 w-4 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
              Créer un cours de classe
            </h2>
            <Input
              label="Titre du cours"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex. Biologie cellulaire"
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Matière"
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Matière"
              />
              <Input
                label="Niveau"
                type="text"
                required
                value={level}
                onChange={(e) => setLevel(e.target.value)}
                placeholder="Niveau"
              />
            </div>
            <Button type="submit" size="sm">
              Créer le cours
            </Button>
          </form>
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-bold text-ink flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
            Objectifs, code d&apos;invitation &amp; suivi de classe
          </h2>
          <Select
            label="Cours sélectionné"
            value={selectedCourse}
            onChange={(e) => setSelectedCourse(e.target.value)}
          >
            <option value="">Sélectionner un cours</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </Select>

          <form onSubmit={addObjective} className="flex gap-2 items-end">
            <Input
              label="Nouvel objectif pédagogique"
              srOnlyLabel
              type="text"
              value={objTitle}
              onChange={(e) => setObjTitle(e.target.value)}
              placeholder="Nouvel objectif pédagogique…"
              wrapperClassName="flex-1"
            />
            <Button type="submit" variant="outline" size="sm">
              Ajouter
            </Button>
          </form>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={generateInvite}>
              Générer un code d&apos;invitation (7 j)
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={loadAnalytics}>
              Voir progression &amp; alertes OCR
            </Button>
          </div>

          {inviteCode && (
            <div className="rounded-xl bg-slate-900 text-white px-4 py-2.5 text-sm font-mono tracking-widest">
              Code classe : {inviteCode}
            </div>
          )}
        </Card>
      </div>

      {analytics && (
        <Card className="space-y-3 text-xs">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <Users className="h-4 w-4 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
            Vue classe MVP — {analytics.course_title} ({analytics.active_learners} apprenant(s) inscrit(s))
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl bg-surface p-3 space-y-1.5">
              <p className="font-semibold text-ink">Objectifs les plus difficiles</p>
              {analytics.objectives_difficulty.map((o) => (
                <p key={o.objective_id} className="text-muted">
                  • {o.title} — moy. {o.avg_mastery ?? 'N/A'} % ({o.struggling_count} en difficulté)
                </p>
              ))}
            </div>
            <div className="rounded-xl bg-surface p-3 space-y-1.5">
              <p className="font-semibold text-ink">Alertes d&apos;extraction supports</p>
              {analytics.extraction_alerts.map((a) => (
                <p key={a.version_id} className="text-muted">
                  • {a.title} (v{a.version_no}) — {a.blocks_needing_review} bloc(s) à vérifier
                </p>
              ))}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

export function ParentConsentSpace({ session }: { session: UserSession }) {
  const [data, setData] = useState<GuardianLinksResponse | null>(null);
  const [learnerEmail, setLearnerEmail] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch<GuardianLinksResponse>('/guardians/links', {
      token: session.access_token,
    });
    setData(res);
  }, [session.access_token]);

  useEffect(() => {
    load().catch(() => {
      // Handled gracefully when unlinked
    });
  }, [load]);

  const linkAndGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const link = await apiFetch<{ id: string }>('/guardians/links', {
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
    <Card className="space-y-4">
      <h2 className="text-base font-bold text-ink flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
        Gestion du consentement parental (F-017)
      </h2>
      <p className="text-xs text-muted leading-relaxed">
        {data?.notice?.summary ||
          "Au MVP, l'espace parent gère exclusivement les notices, l'octroi et la révocation du consentement (pas de lecture automatique des conversations privées de l'élève)."}
      </p>
      {msg && (
        <Alert variant="success" className="text-xs">
          {msg}
        </Alert>
      )}

      {(session.user.platform_role === 'guardian' || session.user.platform_role === 'admin') && (
        <form onSubmit={linkAndGrant} className="flex flex-wrap gap-2 items-end">
          <Input
            label="E-mail du compte apprenant mineur"
            srOnlyLabel
            type="email"
            required
            value={learnerEmail}
            onChange={(e) => setLearnerEmail(e.target.value)}
            placeholder="E-mail du compte apprenant mineur"
            wrapperClassName="flex-1 min-w-[220px]"
          />
          <Button type="submit" size="sm">
            Lier &amp; accorder le consentement
          </Button>
        </form>
      )}

      <div className="space-y-2">
        {(data?.consents || []).map((c) => (
          <div
            key={c.id}
            className="rounded-xl border border-subtle p-3 flex items-center justify-between text-xs"
          >
            <div>
              <p className="font-semibold text-ink">
                Périmètre : {c.consent_scope} · Notice {c.notice_version}
              </p>
              <p className="text-muted">Statut : {c.consent_status}</p>
            </div>
            {c.consent_status === 'granted' && session.user.platform_role !== 'learner' && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => revoke(c.id)}
                className="border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950/50"
              >
                Révoquer
              </Button>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}

export function AdminSpace({ session }: { session: UserSession }) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [dlq, setDlq] = useState<DlqJob[]>([]);

  const load = useCallback(async () => {
    const [ov, au, dj] = await Promise.all([
      apiFetch<AdminOverview>('/admin/overview', { token: session.access_token }),
      apiFetch<{ events?: AuditEvent[] }>('/admin/audit?limit=25', { token: session.access_token }),
      apiFetch<{ jobs?: DlqJob[] }>('/admin/dlq', { token: session.access_token }),
    ]);
    setOverview(ov);
    setAudit(au.events || []);
    setDlq(dj.jobs || []);
  }, [session.access_token]);

  useEffect(() => {
    load().catch(() => {
      // Handled gracefully when unauthorized
    });
  }, [load]);

  const retryJob = async (jobId: string) => {
    await apiFetch(`/admin/dlq/${jobId}/retry`, { method: 'POST', token: session.access_token });
    await load();
  };

  return (
    <div className="space-y-5">
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card padding="sm">
            <p className="text-xs text-muted">Utilisateurs actifs</p>
            <p className="text-2xl font-bold text-ink mt-1">{overview.users.active}</p>
          </Card>
          <Card padding="sm">
            <p className="text-xs text-muted">Jobs réussis / DLQ</p>
            <p className="text-2xl font-bold text-ink mt-1">
              {overview.jobs.succeeded} /{' '}
              <span className="text-red-700 dark:text-red-400">{overview.jobs.dlq_count}</span>
            </p>
          </Card>
          <Card padding="sm">
            <p className="text-xs text-muted">Coût IA mensuel</p>
            <p className="text-2xl font-bold text-ink mt-1">${overview.ai_budget.month_cost_usd.toFixed(4)}</p>
            <p className="text-[11px] text-muted">Alerte : {overview.ai_budget.alert_state}</p>
          </Card>
          <Card padding="sm">
            <p className="text-xs text-muted">Latence API p95</p>
            <p className="text-2xl font-bold text-ink mt-1">{overview.runtime_metrics.latency_ms.p95} ms</p>
          </Card>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="space-y-3">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-red-700 dark:text-red-400" aria-hidden="true" />
            Jobs en échec / DLQ ({dlq.length})
          </h3>
          {dlq.length === 0 ? (
            <p className="text-xs text-muted">Aucun job en DLQ.</p>
          ) : (
            dlq.map((j) => (
              <div
                key={j.id}
                className="rounded-lg border border-subtle p-2.5 text-xs flex justify-between gap-2"
              >
                <div>
                  <p className="font-semibold text-ink">
                    {j.job_type} ({j.status})
                  </p>
                  <p className="text-red-700 dark:text-red-400">{j.error_message}</p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => retryJob(j.id)}>
                  Relancer
                </Button>
              </div>
            ))
          )}
        </Card>

        <Card className="space-y-3">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <Activity className="h-4 w-4 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
            Journal d&apos;audit récent (app_admin)
          </h3>
          <div className="max-h-64 overflow-y-auto divide-y divide-subtle text-xs">
            {audit.map((ev) => (
              <div key={ev.id} className="py-2 flex justify-between gap-2">
                <span className="font-mono font-semibold text-ink">{ev.action}</span>
                <span className="text-muted">{ev.entity_type}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
