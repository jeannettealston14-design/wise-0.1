'use client';

import React, { useEffect, useState } from 'react';
import { AppShell, type ActiveTab } from '@/components/AppShell';
import { AuthView } from '@/components/AuthView';
import { MaskReveal } from '@/components/ui';
import { WiseSplashIntro } from '@/components/wise/WiseSplashIntro';
import { AssessmentsWorkspace } from '@/features/assessments/AssessmentsWorkspace';
import { DashboardWorkspace } from '@/features/dashboard/DashboardWorkspace';
import { LibraryAndViewer } from '@/features/LibraryAndViewer';
import { CommandPalette, type CommandItem } from '@/features/navigation/CommandPalette';
import { AppearanceStudio } from '@/features/profile/AppearanceStudio';
import { StudyWorkspace } from '@/features/study/StudyWorkspace';
import { AdminSpace, ParentConsentSpace, TeacherSpace } from '@/features/TeacherParentAdmin';
import { TutorWorkspace } from '@/features/TutorWorkspace';
import { useWorkspaceData } from '@/hooks/useWorkspaceData';
import {
  apiFetch,
  getStoredSession,
  onSessionExpired,
  saveSession,
  subscribeSession,
  type UserSession,
} from '@/lib/api';
import { loadAppearance, saveAppearance, toggleThemeCircularReveal } from '@/lib/wiseAppearance';

interface HealthPayload {
  is_llm_simulated?: boolean;
}

export default function HomePage() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [llmSimulated, setLlmSimulated] = useState<boolean>(false);
  const [cmdOpen, setCmdOpen] = useState<boolean>(false);

  const {
    courses,
    resources,
    mastery,
    reviews,
    brainBrief,
    flashcards,
    scheduleSlots,
    compositions,
    studySheets,
    examPapers,
    loadingData,
    loadError,
    refreshAll,
    resetAppState,
    setFlashcards,
    setScheduleSlots,
    setStudySheets,
  } = useWorkspaceData(session);

  useEffect(() => {
    const stored = getStoredSession();
    if (stored) setSession(stored);
    const unsubscribeSession = subscribeSession(setSession);
    apiFetch<HealthPayload>('/health')
      .then((h) => setLlmSimulated(Boolean(h.is_llm_simulated)))
      .catch(() => {
        // Ignore offline health probe failure
      });
    const unsubscribeExpired = onSessionExpired(() => {
      setSession(null);
      resetAppState();
      setActiveTab('dashboard');
    });
    return () => {
      unsubscribeSession();
      unsubscribeExpired();
    };
  }, [resetAppState]);

  useEffect(() => {
    if (session?.user.platform_role === 'guardian') {
      setActiveTab('parent');
    }
  }, [session]);

  const handleLogout = async () => {
    const refreshToken = getStoredSession()?.refresh_token ?? session?.refresh_token;
    await apiFetch('/auth/logout', {
      method: 'POST',
      body: JSON.stringify(refreshToken ? { refresh_token: refreshToken } : {}),
    }).catch(() => {
      // Ignore logout network error
    });
    saveSession(null);
    setSession(null);
    resetAppState();
    setActiveTab('dashboard');
  };

  if (!session) {
    return <AuthView onAuthenticated={(s) => setSession(s)} />;
  }

  const isGuardian = session.user.platform_role === 'guardian';
  const masteredCount = mastery.filter((m) => m.mastery_state === 'mastered').length;

  const commandItems: CommandItem[] = [
    { id: 'nav-dashboard', label: 'Tableau de bord', section: 'Navigation', onSelect: () => setActiveTab('dashboard') },
    { id: 'nav-library', label: 'Bibliothèque & Supports', section: 'Navigation', onSelect: () => setActiveTab('library') },
    { id: 'nav-tutor', label: 'Tuteur IA & Tableau Live', section: 'Étude', onSelect: () => setActiveTab('tutor') },
    { id: 'nav-assessments', label: 'Évaluations, Concours & APC', section: 'Évaluation', onSelect: () => setActiveTab('assessments') },
    { id: 'nav-exam-bank', label: "Banque d'épreuves & Annales", section: 'Évaluation', onSelect: () => setActiveTab('assessments') },
    { id: 'nav-mastery', label: 'Maîtrise, Erreurs & Planning 7j', section: 'Révision', onSelect: () => setActiveTab('mastery') },
    { id: 'nav-active-recall', label: 'Atelier Feynman & Blurting (Testing Effect)', section: 'Révision', onSelect: () => setActiveTab('mastery') },
    { id: 'nav-study-sheets', label: 'Fiches de révision & Résumés', section: 'Révision', onSelect: () => setActiveTab('mastery') },
    { id: 'nav-appearance', label: 'Apparence & Profil WISE', section: 'Préférences', onSelect: () => setActiveTab('appearance') },
    {
      id: 'nav-theme',
      label: 'Basculer le thème Clair / Sombre',
      section: 'Préférences',
      onSelect: () => {
        const cur = loadAppearance();
        const nextTheme = cur.theme === 'dark' ? 'light' : 'dark';
        void toggleThemeCircularReveal(nextTheme, () => saveAppearance({ ...cur, theme: nextTheme }));
      },
    },
  ];

  return (
    <>
      <WiseSplashIntro />
      <AppShell
        session={session}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onLogout={handleLogout}
        onOpenCommandPalette={!isGuardian ? () => setCmdOpen(true) : undefined}
        llmSimulated={llmSimulated}
      >
        <MaskReveal key={activeTab}>
          {activeTab === 'dashboard' && (
            <DashboardWorkspace
              session={session}
              courses={courses}
              resources={resources}
              mastery={mastery}
              brainBrief={brainBrief}
              loadingData={loadingData}
              loadError={loadError}
              onSelectTab={setActiveTab}
              onOpenCommandPalette={() => setCmdOpen(true)}
              onRefresh={refreshAll}
            />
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
                onOpenStudySheets={() => setActiveTab('mastery')}
              />
            </div>
          )}

          {activeTab === 'assessments' && !isGuardian && (
            <AssessmentsWorkspace
              session={session}
              courses={courses}
              resources={resources}
              mastery={mastery}
              reviews={reviews}
              compositions={compositions}
              examPapers={examPapers}
              onRefresh={refreshAll}
            />
          )}

          {activeTab === 'mastery' && !isGuardian && (
            <StudyWorkspace
              session={session}
              courses={courses}
              resources={resources}
              mastery={mastery}
              reviews={reviews}
              flashcards={flashcards}
              scheduleSlots={scheduleSlots}
              studySheets={studySheets}
              onRefresh={refreshAll}
              onFlashcardsChange={setFlashcards}
              onScheduleSlotsChange={setScheduleSlots}
              onStudySheetsChange={setStudySheets}
              onOpenTutor={() => setActiveTab('tutor')}
            />
          )}

          {activeTab === 'appearance' && (
            <div>
              <h1 className="sr-only">Apparence &amp; Profil WISE</h1>
              <AppearanceStudio
                session={session}
                courseCount={courses.length}
                resourceCount={resources.length}
                masteredCount={masteredCount}
                objectiveCount={mastery.length}
              />
            </div>
          )}

          {activeTab === 'teacher' && (
            <TeacherSpace session={session} courses={courses} onRefresh={refreshAll} />
          )}

          {activeTab === 'parent' && <ParentConsentSpace session={session} />}

          {activeTab === 'admin' && <AdminSpace session={session} />}
        </MaskReveal>

        {!isGuardian ? (
          <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} items={commandItems} />
        ) : null}
      </AppShell>
    </>
  );
}
