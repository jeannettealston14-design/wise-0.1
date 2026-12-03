'use client';

import React, { useEffect, useState } from 'react';
import { Card, MaskReveal, Select, ToneTab, type WiseTone } from '@/components/ui';
import { AssessmentsAndMastery, type ReviewItem } from '@/features/AssessmentsAndMastery';
import type { CourseItem, ResourceItem } from '@/features/LibraryAndViewer';
import { ActiveRecallStudio } from '@/features/study/ActiveRecallStudio';
import { CasVerifierPanel } from '@/features/study/CasVerifierPanel';
import { ErrorNotebookView } from '@/features/study/ErrorNotebookView';
import { FlashcardsFsrsView, type FlashcardItem } from '@/features/study/FlashcardsFsrsView';
import { StudySheetsView } from '@/features/study/StudySheetsView';
import { WeeklyScheduleView, type ScheduleSlot } from '@/features/study/WeeklyScheduleView';
import type { StudySheetItem } from '@/hooks/useWorkspaceData';
import type { MasteryObjective, UserSession } from '@/lib/api';

const EMPTY_STUDY_SHEETS: StudySheetItem[] = [];

export interface StudyWorkspaceProps {
  session: UserSession;
  courses: CourseItem[];
  resources: ResourceItem[];
  mastery: MasteryObjective[];
  reviews: ReviewItem[];
  flashcards: FlashcardItem[];
  scheduleSlots: ScheduleSlot[];
  studySheets?: StudySheetItem[];
  onRefresh: () => Promise<void>;
  onFlashcardsChange: React.Dispatch<React.SetStateAction<FlashcardItem[]>>;
  onScheduleSlotsChange: React.Dispatch<React.SetStateAction<ScheduleSlot[]>>;
  onStudySheetsChange?: React.Dispatch<React.SetStateAction<StudySheetItem[]>>;
  onOpenTutor?: () => void;
}

export function StudyWorkspace({
  session,
  courses,
  resources,
  mastery,
  reviews,
  flashcards,
  scheduleSlots,
  studySheets = EMPTY_STUDY_SHEETS,
  onRefresh,
  onFlashcardsChange,
  onScheduleSlotsChange,
  onStudySheetsChange,
  onOpenTutor,
}: StudyWorkspaceProps) {
  const [selectedCourseId, setSelectedCourseId] = useState<string>(courses[0]?.id || '');
  const [errorsRefreshKey, setErrorsRefreshKey] = useState<number>(0);
  const [focusPole, setFocusPole] = useState<'all' | 'review' | 'structure' | 'analyze'>('all');

  useEffect(() => {
    if (!selectedCourseId && courses[0]?.id) {
      setSelectedCourseId(courses[0].id);
    }
  }, [courses, selectedCourseId]);

  const activeCourseId = selectedCourseId || courses[0]?.id || '';
  const showAll = focusPole === 'all';
  const showReview = showAll || focusPole === 'review';
  const showStructure = showAll || focusPole === 'structure';
  const showAnalyze = showAll || focusPole === 'analyze';

  const errorNotebookBlock = activeCourseId ? (
    <div className="space-y-3">
      {courses.length > 1 ? (
        <Select
          label="Cours ciblé (Carnet d’erreurs)"
          value={activeCourseId}
          onChange={(e) => setSelectedCourseId(e.target.value)}
        >
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </Select>
      ) : null}
      <ErrorNotebookView
        session={session}
        courseId={activeCourseId}
        autoLoad={true}
        errorsRefreshKey={errorsRefreshKey}
        onFlashcardCreated={(created) => {
          onFlashcardsChange((prev) => [created, ...prev]);
          void onRefresh();
        }}
      />
    </div>
  ) : (
    <Card variant="elevated">
      <p className="text-xs text-[var(--wise-t3)]">
        Rejoignez ou créez un cours pour ouvrir votre carnet d’erreurs ciblées et vos flashcards liées.
      </p>
    </Card>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="sr-only">Progression, Erreurs, CAS &amp; Planning</h1>
        <div
          role="group"
          aria-label="Filtrer par pôle d'étude (Loi de Hick)"
          className="inline-flex flex-wrap items-center gap-1.5 rounded-[var(--wise-r-outer)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] p-1 shadow-[var(--wise-shadow-1)]"
        >
          {(
            [
              { id: 'all', label: 'Vue complète', tone: 'mono' },
              { id: 'review', label: 'Réviser', tone: 'lime' },
              { id: 'structure', label: 'Structurer', tone: 'orange' },
              { id: 'analyze', label: 'Analyser', tone: 'violet' },
            ] as ReadonlyArray<{ id: 'all' | 'review' | 'structure' | 'analyze'; label: string; tone: WiseTone }>
          ).map((pole) => {
            const active = focusPole === pole.id;
            return (
              <ToneTab
                key={pole.id}
                variant="pill"
                tone={pole.tone}
                active={active}
                aria-pressed={active}
                onClick={() => setFocusPole(pole.id)}
              >
                {pole.label}
              </ToneTab>
            );
          })}
        </div>
      </div>

      <MaskReveal key={focusPole} className="space-y-6">
        {showAnalyze ? (
          <AssessmentsAndMastery
            session={session}
            courses={courses}
            resources={resources}
            mastery={mastery}
            reviews={reviews}
            mode="mastery"
            onRefresh={onRefresh}
          />
        ) : null}

        {showStructure ? (
          <StudySheetsView
            session={session}
            courses={courses}
            resources={resources}
            initialSheets={studySheets}
            onSheetsChange={onStudySheetsChange}
            onOpenTutor={onOpenTutor}
            onFlashcardsGenerated={(newCards) => {
              if (newCards.length > 0) {
                onFlashcardsChange((prev) => {
                  const existingIds = new Set(prev.map((c) => c.id));
                  const uniqueNew = newCards.filter((c) => !existingIds.has(c.id));
                  return [...uniqueNew, ...prev];
                });
              }
              void onRefresh();
            }}
          />
        ) : null}

        {showReview ? (
          <>
            <ActiveRecallStudio
              session={session}
              courses={courses}
              resources={resources}
              onFlashcardsGenerated={(newCards) => {
                if (newCards.length > 0) {
                  onFlashcardsChange((prev) => {
                    const existingIds = new Set(prev.map((c) => c.id));
                    const uniqueNew = newCards.filter((c) => !existingIds.has(c.id));
                    return [...uniqueNew, ...prev];
                  });
                }
              }}
              onErrorsLogged={() => setErrorsRefreshKey((k) => k + 1)}
              onRefresh={onRefresh}
            />

            <FlashcardsFsrsView
              session={session}
              cards={flashcards}
              courses={courses}
              onReviewed={(cardId, updated) => {
                onFlashcardsChange((prev) =>
                  prev.map((c) => (c.id === cardId ? { ...c, ...updated } : c))
                );
                void onRefresh();
              }}
              onCardCreated={(created) => {
                onFlashcardsChange((prev) => [created, ...prev]);
                void onRefresh();
              }}
              onCardDeleted={(cardId) => {
                onFlashcardsChange((prev) => prev.filter((c) => c.id !== cardId));
                void onRefresh();
              }}
            />
          </>
        ) : null}

        {showAnalyze ? (
          <>
            {errorNotebookBlock}
            <CasVerifierPanel session={session} />
          </>
        ) : null}

        {showStructure ? (
          <WeeklyScheduleView
            session={session}
            initialSlots={scheduleSlots}
            onAddSlot={(created) => {
              onScheduleSlotsChange((prev) => [...prev, created]);
            }}
            onDeleteSlot={(slotId) => {
              onScheduleSlotsChange((prev) => prev.filter((s) => s.id !== slotId));
            }}
          />
        ) : null}
      </MaskReveal>
    </div>
  );
}
