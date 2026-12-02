'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, BookOpen, GraduationCap, KeyRound, TrendingUp } from 'lucide-react';
import { AppShell, type ActiveTab } from '@/components/AppShell';
import { AuthView } from '@/components/AuthView';
import { Alert, Button, Card, Input } from '@/components/ui';
import { AssessmentsAndMastery, type ReviewItem } from '@/features/AssessmentsAndMastery';
import { LibraryAndViewer, type CourseItem, type ResourceItem } from '@/features/LibraryAndViewer';
import { AdminSpace, ParentConsentSpace, TeacherSpace } from '@/features/TeacherParentAdmin';
import { TutorWorkspace } from '@/features/TutorWorkspace';
import {
  apiFetch,
  getStoredSession,
  saveSession,
  type MasteryObjective,
  type UserSession,
} from '@/lib/api';

interface HealthPayload {
  is_llm_simulated?: boolean;
}

export default function HomePage() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [mastery, setMastery] = useState<MasteryObjective[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [llmSimulated, setLlmSimulated] = useState<boolean>(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinMessage, setJoinMessage] = useState<{ text: string; variant: 'success' | 'danger' } | null>(
    null
  );

  useEffect(() => {
    const stored = getStoredSession();
    if (stored) setSession(stored);
    apiFetch<HealthPayload>('/health')
      .then((h) => setLlmSimulated(Boolean(h.is_llm_simulated)))
      .catch(() => {
        // Ignore offline health probe failure
      });
  }, []);

  const refreshAll = useCallback(async () => {
    if (!session) return;
    try {
      const [c, r, m, rev] = await Promise.all([
        apiFetch<{ courses?: CourseItem[] }>('/courses', {
          token: session.access_token,
          orgId: session.user.active_org_id,
        }),
        apiFetch<{ resources?: ResourceItem[] }>('/resources', {
          token: session.access_token,
          orgId: session.user.active_org_id,
        }),
        apiFetch<{ objectives?: MasteryObjective[] }>('/mastery', {
          token: session.access_token,
          orgId: session.user.active_org_id,
        }),
        apiFetch<{ reviews?: ReviewItem[] }>('/mastery/reviews', {
          token: session.access_token,
          orgId: session.user.active_org_id,
        }),
      ]);
      setCourses(c.courses || []);
      setResources(r.resources || []);
      setMastery(m.objectives || []);
      setReviews(rev.reviews || []);
    } catch {
      // Handled gracefully when unauthenticated or guardian-only role
    }
  }, [session]);

  useEffect(() => {
    if (session) {
      if (session.user.platform_role === 'guardian') setActiveTab('parent');
      refreshAll();
    }
  }, [session, refreshAll]);

  const handleLogout = async () => {
    if (session?.refresh_token) {
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refresh_token: session.refresh_token }),
      }).catch(() => {
        // Ignore logout network error
      });
    }
    saveSession(null);
    setSession(null);
  };

  const handleJoinCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !joinCode.trim()) return;
    try {
      await apiFetch('/courses/join', {
        method: 'POST',
        token: session.access_token,
        body: JSON.stringify({ invite_code: joinCode.trim() }),
      });
      setJoinMessage({ text: 'Cours rejoint avec succès.', variant: 'success' });
      setJoinCode('');
      await refreshAll();
    } catch (err: unknown) {
      setJoinMessage({
        text: err instanceof Error ? err.message : 'Code invalide.',
        variant: 'danger',
      });
    }
  };

  if (!session) {
    return <AuthView onAuthenticated={(s) => setSession(s)} />;
  }

  return (
    <AppShell
      session={session}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      onLogout={handleLogout}
      llmSimulated={llmSimulated}
    >
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          <div className="rounded-2xl bg-gradient-to-r from-brand-700 to-indigo-600 text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-xl font-bold">Bonjour {session.user.display_name}</h2>
              <p className="text-sm text-indigo-100">
                Reprenez vos supports versionnés, vérifiez votre compréhension et suivez votre maîtrise réelle.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => setActiveTab('tutor')}
              className="bg-white text-brand-700 hover:bg-indigo-50 border-transparent dark:bg-white dark:text-brand-700 dark:hover:bg-indigo-50"
            >
              Ouvrir le tuteur IA <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className="text-left rounded-2xl border border-subtle bg-elevated p-5 hover:border-brand-600 transition"
            >
              <BookOpen className="h-5 w-5 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
              <p className="mt-3 text-2xl font-bold text-ink">{resources.length}</p>
              <p className="text-xs text-muted">Supports versionnés indexés</p>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('assessments')}
              className="text-left rounded-2xl border border-subtle bg-elevated p-5 hover:border-brand-600 transition"
            >
              <GraduationCap className="h-5 w-5 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
              <p className="mt-3 text-2xl font-bold text-ink">{courses.length}</p>
              <p className="text-xs text-muted">Cours accessibles</p>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mastery')}
              className="text-left rounded-2xl border border-subtle bg-elevated p-5 hover:border-brand-600 transition"
            >
              <TrendingUp className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <p className="mt-3 text-2xl font-bold text-ink">
                {mastery.filter((m) => m.mastery_state === 'mastered').length} / {mastery.length}
              </p>
              <p className="text-xs text-muted">Objectifs maîtrisés</p>
            </button>
          </div>

          {/* Join a course by invite code (F-003) */}
          <Card>
            <form onSubmit={handleJoinCourse} className="flex flex-wrap items-center gap-3">
              <KeyRound className="h-5 w-5 text-brand-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
              <Input
                id="join-course-code"
                label="Code d'invitation de cours"
                srOnlyLabel
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder="Saisir un code d'invitation de cours (ex. A7K9P2QX)"
                wrapperClassName="flex-1 min-w-[220px]"
                className="uppercase font-mono"
              />
              <Button type="submit">Rejoindre un cours</Button>
              {joinMessage && (
                <Alert variant={joinMessage.variant} className="w-full text-xs py-2">
                  {joinMessage.text}
                </Alert>
              )}
            </form>
          </Card>
        </div>
      )}

      {activeTab === 'library' && (
        <LibraryAndViewer
          session={session}
          courses={courses}
          resources={resources}
          onRefresh={refreshAll}
        />
      )}

      {activeTab === 'tutor' && (
        <TutorWorkspace
          session={session}
          courses={courses}
          resources={resources}
          onRefresh={refreshAll}
        />
      )}

      {(activeTab === 'assessments' || activeTab === 'mastery') && (
        <AssessmentsAndMastery
          session={session}
          courses={courses}
          resources={resources}
          mastery={mastery}
          reviews={reviews}
          mode={activeTab}
          onRefresh={refreshAll}
        />
      )}

      {activeTab === 'teacher' && (
        <TeacherSpace session={session} courses={courses} onRefresh={refreshAll} />
      )}

      {activeTab === 'parent' && <ParentConsentSpace session={session} />}

      {activeTab === 'admin' && <AdminSpace session={session} />}
    </AppShell>
  );
}
