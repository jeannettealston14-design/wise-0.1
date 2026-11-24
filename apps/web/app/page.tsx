'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, BookOpen, GraduationCap, KeyRound, MessageSquareText, TrendingUp } from 'lucide-react';
import { AppShell, type ActiveTab } from '@/components/AppShell';
import { AuthView } from '@/components/AuthView';
import { AssessmentsAndMastery } from '@/features/AssessmentsAndMastery';
import { LibraryAndViewer } from '@/features/LibraryAndViewer';
import { AdminSpace, ParentConsentSpace, TeacherSpace } from '@/features/TeacherParentAdmin';
import { TutorWorkspace } from '@/features/TutorWorkspace';
import {
  apiFetch,
  getStoredSession,
  saveSession,
  type MasteryObjective,
  type UserSession,
} from '@/lib/api';

export default function HomePage() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [courses, setCourses] = useState<any[]>([]);
  const [resources, setResources] = useState<any[]>([]);
  const [mastery, setMastery] = useState<MasteryObjective[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [llmSimulated, setLlmSimulated] = useState<boolean>(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinMessage, setJoinMessage] = useState<string | null>(null);

  useEffect(() => {
    const stored = getStoredSession();
    if (stored) setSession(stored);
    apiFetch<any>('/health')
      .then((h) => setLlmSimulated(Boolean(h.is_llm_simulated)))
      .catch(() => {});
  }, []);

  const refreshAll = useCallback(async () => {
    if (!session) return;
    try {
      const [c, r, m, rev] = await Promise.all([
        apiFetch<any>('/courses', { token: session.access_token, orgId: session.user.active_org_id }),
        apiFetch<any>('/resources', { token: session.access_token, orgId: session.user.active_org_id }),
        apiFetch<any>('/mastery', { token: session.access_token, orgId: session.user.active_org_id }),
        apiFetch<any>('/mastery/reviews', { token: session.access_token, orgId: session.user.active_org_id }),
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
      }).catch(() => {});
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
      setJoinMessage('Cours rejoint avec succès.');
      setJoinCode('');
      await refreshAll();
    } catch (err: any) {
      setJoinMessage(err.message || 'Code invalide.');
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
            <button
              type="button"
              onClick={() => setActiveTab('tutor')}
              className="inline-flex items-center gap-2 rounded-xl bg-white text-brand-700 font-semibold px-4 py-2.5 text-sm shadow-sm hover:bg-indigo-50"
            >
              Ouvrir le tuteur IA <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className="text-left rounded-2xl border border-slate-200 bg-white p-5 hover:border-brand-600 transition"
            >
              <BookOpen className="h-5 w-5 text-brand-600" />
              <p className="mt-3 text-2xl font-bold text-ink">{resources.length}</p>
              <p className="text-xs text-slate-500">Supports versionnés indexés</p>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('assessments')}
              className="text-left rounded-2xl border border-slate-200 bg-white p-5 hover:border-brand-600 transition"
            >
              <GraduationCap className="h-5 w-5 text-brand-600" />
              <p className="mt-3 text-2xl font-bold text-ink">{courses.length}</p>
              <p className="text-xs text-slate-500">Cours accessibles</p>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mastery')}
              className="text-left rounded-2xl border border-slate-200 bg-white p-5 hover:border-brand-600 transition"
            >
              <TrendingUp className="h-5 w-5 text-emerald-600" />
              <p className="mt-3 text-2xl font-bold text-ink">
                {mastery.filter((m) => m.mastery_state === 'mastered').length} / {mastery.length}
              </p>
              <p className="text-xs text-slate-500">Objectifs maîtrisés</p>
            </button>
          </div>

          {/* Join a course by invite code (F-003) */}
          <form
            onSubmit={handleJoinCourse}
            className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-wrap items-center gap-3"
          >
            <KeyRound className="h-5 w-5 text-brand-600 shrink-0" />
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="Saisir un code d'invitation de cours (ex. A7K9P2QX)"
              className="flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase font-mono"
            />
            <button
              type="submit"
              className="rounded-xl bg-brand-600 hover:bg-brand-700 text-white px-4 py-2 text-sm font-semibold"
            >
              Rejoindre un cours
            </button>
            {joinMessage && <p className="w-full text-xs text-slate-600">{joinMessage}</p>}
          </form>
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
        <TutorWorkspace session={session} courses={courses} resources={resources} />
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
