'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, BookOpen, GraduationCap, KeyRound, RotateCcw, Search, ShieldCheck, TrendingUp } from 'lucide-react';
import { AppShell, type ActiveTab } from '@/components/AppShell';
import { AuthView } from '@/components/AuthView';
import { Alert, Button, Card, Input } from '@/components/ui';
import { AssessmentsAndMastery, type ReviewItem } from '@/features/AssessmentsAndMastery';
import { CompositionApcView, ConcoursStudio, type ConcoursQuestion } from '@/features/concours';
import { LibraryAndViewer, type CourseItem, type ResourceItem } from '@/features/LibraryAndViewer';
import { CommandPalette, type CommandItem } from '@/features/navigation/CommandPalette';
import { ErrorNotebookView } from '@/features/study/ErrorNotebookView';
import { WeeklyScheduleView } from '@/features/study/WeeklyScheduleView';
import { AdminSpace, ParentConsentSpace, TeacherSpace } from '@/features/TeacherParentAdmin';
import { TutorWorkspace } from '@/features/TutorWorkspace';

const DEFAULT_CONCOURS_QUESTIONS: ConcoursQuestion[] = [
  {
    id: 'q1',
    prompt: 'Quelle phase de la méiose correspond au brassage intrachromosomique (chiasma) ?',
    choices: ['Prophase I', 'Métaphase II', 'Télophase II'],
  },
  {
    id: 'q2',
    prompt: "À l'équivalence d'un titrage acido-basique, quelle relation est exacte ?",
    choices: ['CA·VA = CB·VB,E', 'CA + VA = CB + VB,E', 'CA / VA = CB / VB,E'],
  },
];
import {
  apiFetch,
  getStoredSession,
  onSessionExpired,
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
  const [loadingData, setLoadingData] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [llmSimulated, setLlmSimulated] = useState<boolean>(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinMessage, setJoinMessage] = useState<{ text: string; variant: 'success' | 'danger' } | null>(
    null
  );
  const [cmdOpen, setCmdOpen] = useState<boolean>(false);

  const resetAppState = useCallback(() => {
    setCourses([]);
    setResources([]);
    setMastery([]);
    setReviews([]);
    setJoinCode('');
    setJoinMessage(null);
    setLoadError(null);
    setLoadingData(false);
    setActiveTab('dashboard');
  }, []);

  useEffect(() => {
    const stored = getStoredSession();
    if (stored) setSession(stored);
    apiFetch<HealthPayload>('/health')
      .then((h) => setLlmSimulated(Boolean(h.is_llm_simulated)))
      .catch(() => {
        // Ignore offline health probe failure
      });
    return onSessionExpired(() => {
      setSession(null);
      resetAppState();
    });
  }, [resetAppState]);

  const refreshAll = useCallback(async () => {
    if (!session) return;
    if (session.user.platform_role === 'guardian') {
      setLoadingData(false);
      setLoadError(null);
      return;
    }
    setLoadingData(true);
    setLoadError(null);
    const results = await Promise.allSettled([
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

    const [cRes, rRes, mRes, revRes] = results;
    let failureCount = 0;
    let firstError = '';

    if (cRes.status === 'fulfilled') setCourses(cRes.value.courses || []);
    else {
      failureCount += 1;
      firstError = cRes.reason instanceof Error ? cRes.reason.message : 'Erreur chargement cours.';
    }

    if (rRes.status === 'fulfilled') setResources(rRes.value.resources || []);
    else {
      failureCount += 1;
      if (!firstError) firstError = rRes.reason instanceof Error ? rRes.reason.message : 'Erreur chargement supports.';
    }

    if (mRes.status === 'fulfilled') setMastery(mRes.value.objectives || []);
    else {
      failureCount += 1;
      if (!firstError) firstError = mRes.reason instanceof Error ? mRes.reason.message : 'Erreur chargement maîtrise.';
    }

    if (revRes.status === 'fulfilled') setReviews(revRes.value.reviews || []);
    else {
      failureCount += 1;
      if (!firstError) firstError = revRes.reason instanceof Error ? revRes.reason.message : 'Erreur chargement rappels.';
    }

    if (failureCount > 0) {
      setLoadError(firstError || 'Impossible de charger certaines données de votre espace.');
    }
    setLoadingData(false);
  }, [session]);

  useEffect(() => {
    if (session) {
      if (session.user.platform_role === 'guardian') setActiveTab('parent');
      void refreshAll();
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
    resetAppState();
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

  const isGuardian = session.user.platform_role === 'guardian';

  return (
    <AppShell
      session={session}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      onLogout={handleLogout}
      llmSimulated={llmSimulated}
    >
      {activeTab === 'dashboard' && isGuardian && (
        <Card className="space-y-4">
          <h2 className="text-lg font-bold text-ink flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
            Espace Responsable Légal
          </h2>
          <p className="text-sm text-muted">
            Votre compte responsable est dédié à la gestion et au suivi du consentement parental (F-017).
          </p>
          <Button type="button" onClick={() => setActiveTab('parent')}>
            Ouvrir la gestion du consentement parental <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </Card>
      )}

      {activeTab === 'dashboard' && !isGuardian && (
        <div className="space-y-6">
          <div className="rounded-2xl bg-gradient-to-r from-brand-700 to-indigo-600 text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-xl font-bold">Bonjour {session.user.display_name}</h1>
              <p className="text-sm text-indigo-100">
                Reprenez vos supports versionnés, vérifiez votre compréhension et suivez votre maîtrise réelle.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCmdOpen(true)}
                className="min-h-[44px] bg-white/10 text-white hover:bg-white/20 border-white/30"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
                Commandes (Ctrl+K)
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setActiveTab('tutor')}
                className="min-h-[44px] bg-white text-brand-700 hover:bg-indigo-50 border-transparent dark:bg-white dark:text-brand-700 dark:hover:bg-indigo-50"
              >
                Ouvrir le tuteur IA <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>

          {loadError && (
            <Alert variant="danger" className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <span>{loadError}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => void refreshAll()}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Réessayer
              </Button>
            </Alert>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className="text-left rounded-2xl border border-subtle bg-elevated p-5 hover:border-brand-600 transition"
            >
              <BookOpen className="h-5 w-5 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
              <p className="mt-3 text-2xl font-bold text-ink">
                {loadingData ? '…' : loadError ? '—' : resources.length}
              </p>
              <p className="text-xs text-muted">Supports versionnés indexés</p>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('assessments')}
              className="text-left rounded-2xl border border-subtle bg-elevated p-5 hover:border-brand-600 transition"
            >
              <GraduationCap className="h-5 w-5 text-brand-600 dark:text-indigo-400" aria-hidden="true" />
              <p className="mt-3 text-2xl font-bold text-ink">
                {loadingData ? '…' : loadError ? '—' : courses.length}
              </p>
              <p className="text-xs text-muted">Cours accessibles</p>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mastery')}
              className="text-left rounded-2xl border border-subtle bg-elevated p-5 hover:border-brand-600 transition"
            >
              <TrendingUp className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <p className="mt-3 text-2xl font-bold text-ink">
                {loadingData
                  ? '…'
                  : loadError
                  ? '—'
                  : `${mastery.filter((m) => m.mastery_state === 'mastered').length} / ${mastery.length}`}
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

      {activeTab === 'library' && !isGuardian && (
        <div>
          <h1 className="sr-only">Bibliothèque &amp; Supports</h1>
          <LibraryAndViewer
            session={session}
            courses={courses}
            resources={resources}
            onRefresh={refreshAll}
          />
        </div>
      )}

      {activeTab === 'tutor' && !isGuardian && (
        <div>
          <h1 className="sr-only">Tuteur IA &amp; Tableau Live</h1>
          <TutorWorkspace
            session={session}
            courses={courses}
            resources={resources}
            onRefresh={refreshAll}
          />
        </div>
      )}

      {(activeTab === 'assessments' || activeTab === 'mastery') && !isGuardian && (
        <div className="space-y-6">
          <h1 className="sr-only">
            {activeTab === 'assessments' ? 'Quiz, Concours & Diagnostic APC' : 'Progression, Erreurs & Planning'}
          </h1>
          <AssessmentsAndMastery
            session={session}
            courses={courses}
            resources={resources}
            mastery={mastery}
            reviews={reviews}
            mode={activeTab}
            onRefresh={refreshAll}
          />
          {activeTab === 'assessments' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <ConcoursStudio
                session={session}
                courseId={courses[0]?.id}
                questions={DEFAULT_CONCOURS_QUESTIONS}
              />
              <CompositionApcView
                criteria={{ pertinence: 4.5, correction: 4.0, coherence: 4.0, perfectionnement: 3.5 }}
                totalOver20={16.0}
              />
            </div>
          ) : (
            <div className="space-y-5">
              {courses[0]?.id ? (
                <ErrorNotebookView session={session} courseId={courses[0].id} />
              ) : null}
              <WeeklyScheduleView />
            </div>
          )}
        </div>
      )}

      {!isGuardian ? (
        <CommandPalette
          open={cmdOpen}
          onOpenChange={setCmdOpen}
          items={(
            [
              { id: 'nav-dashboard', label: 'Tableau de bord', section: 'Navigation', onSelect: () => setActiveTab('dashboard') },
              { id: 'nav-library', label: 'Bibliothèque & Supports', section: 'Navigation', onSelect: () => setActiveTab('library') },
              { id: 'nav-tutor', label: 'Tuteur IA & Tableau Live', section: 'Étude', onSelect: () => setActiveTab('tutor') },
              { id: 'nav-assessments', label: 'Évaluations, Concours & APC', section: 'Évaluation', onSelect: () => setActiveTab('assessments') },
              { id: 'nav-mastery', label: 'Maîtrise, Erreurs & Planning 7j', section: 'Révision', onSelect: () => setActiveTab('mastery') },
            ] satisfies CommandItem[]
          )}
        />
      ) : null}

      {activeTab === 'teacher' && (
        <TeacherSpace session={session} courses={courses} onRefresh={refreshAll} />
      )}

      {activeTab === 'parent' && <ParentConsentSpace session={session} />}

      {activeTab === 'admin' && <AdminSpace session={session} />}
    </AppShell>
  );
}
