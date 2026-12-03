'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Activity, KeyRound, PlusCircle, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { Alert, Button, Card, Input, Modal, Select } from '@/components/ui';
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

interface GuardianLinkItem {
  id: string;
  guardian_user_id?: string;
  learner_user_id?: string;
  relationship_label?: string;
  authorization_status: string;
}

interface GuardianLinksResponse {
  notice?: { summary?: string };
  links?: GuardianLinkItem[];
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

function getErr(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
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
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const createCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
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
    } catch (err: unknown) {
      setError(getErr(err, 'Impossible de créer le cours.'));
    } finally {
      setBusy(false);
    }
  };

  const addObjective = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourse || !objTitle.trim()) return;
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      await apiFetch(`/courses/${selectedCourse}/objectives`, {
        method: 'POST',
        token: session.access_token,
        body: JSON.stringify({ title: objTitle }),
      });
      setObjTitle('');
      setFeedback('Objectif pédagogique ajouté.');
      await onRefresh();
    } catch (err: unknown) {
      setError(getErr(err, "Impossible d'ajouter l'objectif."));
    } finally {
      setBusy(false);
    }
  };

  const generateInvite = async () => {
    if (!selectedCourse) return;
    setError(null);
    setBusy(true);
    try {
      const inv = await apiFetch<{ invite_code: string }>(`/courses/${selectedCourse}/invitations`, {
        method: 'POST',
        token: session.access_token,
        body: JSON.stringify({ expires_in_hours: 168, max_uses: 50 }),
      });
      setInviteCode(inv.invite_code);
    } catch (err: unknown) {
      setError(getErr(err, "Impossible de générer le code d'invitation."));
    } finally {
      setBusy(false);
    }
  };

  const loadAnalytics = async () => {
    if (!selectedCourse) return;
    setError(null);
    setBusy(true);
    try {
      const data = await apiFetch<CourseAnalytics>(`/courses/${selectedCourse}/analytics`, {
        token: session.access_token,
      });
      setAnalytics(data);
    } catch (err: unknown) {
      setError(getErr(err, 'Impossible de charger les statistiques de classe.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {error && (
        <Alert variant="danger" className="text-xs">
          {error}
        </Alert>
      )}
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
            <Button type="submit" size="sm" isLoading={busy}>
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
            <Button type="submit" variant="outline" size="sm" disabled={busy}>
              Ajouter
            </Button>
          </form>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={generateInvite}>
              Générer un code d&apos;invitation (7 j)
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={loadAnalytics}>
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
  const [pendingLinkId, setPendingLinkId] = useState<string | null>(null);
  const [confirmCode, setConfirmCode] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingRevokeId, setPendingRevokeId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const res = await apiFetch<GuardianLinksResponse>('/guardians/links', {
      token: session.access_token,
      orgId: session.user.active_org_id,
    });
    setData(res);
  }, [session.access_token, session.user.active_org_id]);

  useEffect(() => {
    load().catch((err: unknown) => {
      setError(getErr(err, 'Impossible de charger les consentements parentaux.'));
    });
  }, [load]);

  const requestGuardianLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMsg(null);
    setBusy(true);
    try {
      const link = await apiFetch<{
        id: string;
        authorization_status?: string;
        dev_confirm_code?: string;
      }>('/guardians/links', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({ learner_email: learnerEmail, relationship_label: 'parent' }),
      });
      if (link.authorization_status === 'active') {
        await apiFetch('/guardians/consents', {
          method: 'POST',
          token: session.access_token,
          orgId: session.user.active_org_id,
          body: JSON.stringify({
            learner_guardian_id: link.id,
            consent_scope: 'all_required',
            notice_version: 'v2.0-2026-11',
          }),
        });
        setMsg('Lien actif et consentement parental vérifié enregistré.');
        setPendingLinkId(null);
        setConfirmCode('');
        setLearnerEmail('');
      } else {
        setPendingLinkId(link.id);
        setConfirmCode(link.dev_confirm_code || '');
        setMsg(
          'Étape 1/2 enregistrée : un code de confirmation a été envoyé à l’apprenant. Saisissez ce code pour activer le lien et accorder le consentement.'
        );
      }
      await load();
    } catch (err: unknown) {
      setError(getErr(err, 'Échec de la création du lien responsable-apprenant.'));
    } finally {
      setBusy(false);
    }
  };

  const confirmLinkAndGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingLinkId || !confirmCode.trim()) return;
    setError(null);
    setMsg(null);
    setBusy(true);
    try {
      await apiFetch(`/guardians/links/${pendingLinkId}/confirm`, {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({ code: confirmCode.trim() }),
      });
      await apiFetch('/guardians/consents', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          learner_guardian_id: pendingLinkId,
          consent_scope: 'all_required',
          notice_version: 'v2.0-2026-11',
        }),
      });
      setMsg('Lien confirmé (F-017) et consentement parental vérifié enregistré.');
      setPendingLinkId(null);
      setConfirmCode('');
      setLearnerEmail('');
      await load();
    } catch (err: unknown) {
      setError(getErr(err, 'Code de confirmation invalide ou échec d’activation du lien.'));
    } finally {
      setBusy(false);
    }
  };

  const confirmRevoke = async () => {
    if (!pendingRevokeId) return;
    setError(null);
    setMsg(null);
    setBusy(true);
    try {
      await apiFetch(`/guardians/consents/${pendingRevokeId}/revoke`, {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
      });
      setPendingRevokeId(null);
      setMsg('Consentement révoqué immédiatement : les traitements IA du mineur sont bloqués.');
      await load();
    } catch (err: unknown) {
      setError(getErr(err, 'Impossible de révoquer ce consentement.'));
    } finally {
      setBusy(false);
    }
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
      {error && (
        <Alert variant="danger" className="text-xs">
          {error}
        </Alert>
      )}
      {msg && (
        <Alert variant="success" className="text-xs">
          {msg}
        </Alert>
      )}

      {(session.user.platform_role === 'guardian' || session.user.platform_role === 'admin') && (
        <div className="space-y-3">
          <form onSubmit={requestGuardianLink} className="flex flex-wrap gap-2 items-end">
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
            <Button type="submit" size="sm" isLoading={busy} className="min-h-[44px]">
              1. Demander le lien parent-élève
            </Button>
          </form>

          {pendingLinkId && (
            <form
              onSubmit={confirmLinkAndGrant}
              className="rounded-xl border border-subtle bg-surface p-3 flex flex-wrap gap-2 items-end"
            >
              <Input
                label="Code de confirmation du lien"
                value={confirmCode}
                onChange={(e) => setConfirmCode(e.target.value)}
                placeholder="Saisir le code reçu par l'apprenant"
                required
                wrapperClassName="flex-1 min-w-[220px]"
              />
              <Button type="submit" size="sm" isLoading={busy} className="min-h-[44px]">
                2. Confirmer le code &amp; accorder le consentement
              </Button>
            </form>
          )}
        </div>
      )}

      {(data?.links || []).some((l) => l.authorization_status === 'pending') && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-ink">Liens en attente de confirmation</p>
          {(data?.links || [])
            .filter((l) => l.authorization_status === 'pending')
            .map((l) => (
              <div
                key={l.id}
                className="rounded-xl border border-subtle p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <span>
                  Lien {l.id} ({l.relationship_label || 'parent'}) — en attente
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPendingLinkId(l.id)}
                  className="min-h-[44px]"
                >
                  Saisir le code
                </Button>
              </div>
            ))}
        </div>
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
                disabled={busy}
                onClick={() => setPendingRevokeId(c.id)}
                className="border-red-300 text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300 dark:hover:bg-red-950/60"
              >
                Révoquer
              </Button>
            )}
          </div>
        ))}
      </div>

      <Modal
        open={pendingRevokeId !== null}
        onClose={() => !busy && setPendingRevokeId(null)}
        title="Confirmer la révocation du consentement"
        description="Cette action bloque immédiatement tous les traitements IA pour ce compte mineur."
        maxWidthClass="max-w-md"
      >
        <div className="p-5 space-y-4 text-sm text-muted">
          <p>Voulez-vous vraiment révoquer ce consentement parental (F-017) ?</p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setPendingRevokeId(null)}
            >
              Annuler
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              isLoading={busy}
              onClick={() => void confirmRevoke()}
            >
              Confirmer la révocation
            </Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}

export function AdminSpace({ session }: { session: UserSession }) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [dlq, setDlq] = useState<DlqJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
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
    load().catch((err: unknown) => {
      setError(getErr(err, "Impossible de charger les données d'administration."));
    });
  }, [load]);

  const retryJob = async (jobId: string) => {
    setError(null);
    setBusy(true);
    try {
      await apiFetch(`/admin/dlq/${jobId}/retry`, { method: 'POST', token: session.access_token });
      await load();
    } catch (err: unknown) {
      setError(getErr(err, 'Impossible de relancer ce job DLQ.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {error && (
        <Alert variant="danger" className="text-xs">
          {error}
        </Alert>
      )}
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
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void retryJob(j.id)}
                >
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
