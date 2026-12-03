'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ReviewItem } from '@/features/AssessmentsAndMastery';
import type { CourseItem, ResourceItem } from '@/features/LibraryAndViewer';
import type { FlashcardItem } from '@/features/study/FlashcardsFsrsView';
import type { ScheduleSlot } from '@/features/study/WeeklyScheduleView';
import { apiFetch, type MasteryObjective, type UserSession } from '@/lib/api';

export interface BrainBriefPayload {
  active_course?: {
    id: string;
    title: string;
    subject: string;
    education_level?: string | null;
  } | null;
  weak_objectives: Array<{
    objective_id: string;
    course_id: string;
    title: string;
    mastery_score: number;
    evidence_count: number;
  }>;
  open_errors: Array<{
    id: string;
    course_id: string;
    fingerprint: string;
    error_summary?: string | null;
  }>;
  due_flashcards_count: number;
  active_exams: Array<{
    id: string;
    exam_mode: string;
    status: string;
    deadline_at?: string | null;
  }>;
  orchestration_prompt: string;
}

export interface ScheduleSlotDto {
  id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  subject: string;
  activity: string;
}

export interface CompositionSummary {
  id: string;
  course_id?: string | null;
  exam_mode: 'standard' | 'concours' | 'apc';
  status: string;
  started_at?: string | null;
  deadline_at?: string | null;
  indicative_score?: number | null;
  needs_human_review: boolean;
  apc_rubric_json?: {
    criteria?: {
      pertinence?: number;
      correction?: number;
      coherence?: number;
      perfectionnement?: number;
    };
    total_over_20?: number;
    low_ocr_confidence?: boolean;
  };
  page_count: number;
}

export interface StudySheetItem {
  id: string;
  course_id?: string | null;
  resource_id?: string | null;
  sheet_kind: 'summary' | 'revision_sheet';
  title: string;
  content_md: string;
  key_points_json: string[];
  source_block_ids: string[];
  is_simulated: boolean;
  updated_at: string;
}

export interface ExamBankPaperSummary {
  id: string;
  course_id?: string | null;
  title: string;
  exam_type: 'bepc' | 'probatoire' | 'bac' | 'concours' | 'devoir' | string;
  series?: string | null;
  subject: string;
  education_level?: string | null;
  exam_year?: number | null;
  duration_minutes: number;
  exam_mode: 'standard' | 'concours' | 'apc';
  scoring_policy_json: {
    correct?: number;
    wrong?: number;
    blank?: number;
  };
  instructions_md?: string | null;
  question_count: number;
}

function toScheduleSlot(dto: ScheduleSlotDto): ScheduleSlot {
  return {
    id: dto.id,
    dayOfWeek: dto.day_of_week,
    startTime: dto.start_time,
    endTime: dto.end_time,
    subject: dto.subject,
    activity: dto.activity,
  };
}

export function useWorkspaceData(session: UserSession | null) {
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [mastery, setMastery] = useState<MasteryObjective[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [brainBrief, setBrainBrief] = useState<BrainBriefPayload | null>(null);
  const [flashcards, setFlashcards] = useState<FlashcardItem[]>([]);
  const [scheduleSlots, setScheduleSlots] = useState<ScheduleSlot[]>([]);
  const [compositions, setCompositions] = useState<CompositionSummary[]>([]);
  const [studySheets, setStudySheets] = useState<StudySheetItem[]>([]);
  const [examPapers, setExamPapers] = useState<ExamBankPaperSummary[]>([]);
  const [loadingData, setLoadingData] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const resetAppState = useCallback(() => {
    setCourses([]);
    setResources([]);
    setMastery([]);
    setReviews([]);
    setBrainBrief(null);
    setFlashcards([]);
    setScheduleSlots([]);
    setCompositions([]);
    setStudySheets([]);
    setExamPapers([]);
    setLoadError(null);
    setLoadingData(false);
  }, []);

  const refreshAll = useCallback(async () => {
    if (!session) return;
    if (session.user.platform_role === 'guardian') {
      setLoadingData(false);
      setLoadError(null);
      return;
    }

    setLoadingData(true);
    setLoadError(null);

    const opts = {
      token: session.access_token,
      orgId: session.user.active_org_id,
    };

    const [
      cRes,
      rRes,
      mRes,
      revRes,
      briefRes,
      fcRes,
      schedRes,
      compRes,
      sheetsRes,
      papersRes,
    ] = await Promise.allSettled([
      apiFetch<{ courses?: CourseItem[] }>('/courses', opts),
      apiFetch<{ resources?: ResourceItem[] }>('/resources', opts),
      apiFetch<{ objectives?: MasteryObjective[] }>('/mastery', opts),
      apiFetch<{ reviews?: ReviewItem[] }>('/mastery/reviews', opts),
      apiFetch<BrainBriefPayload>('/brain/brief', opts),
      apiFetch<{ items?: FlashcardItem[] }>('/flashcards', opts),
      apiFetch<{ items?: ScheduleSlotDto[] }>('/schedule/slots', opts),
      apiFetch<{ items?: CompositionSummary[] }>('/compositions', opts),
      apiFetch<{ items?: StudySheetItem[]; sheets?: StudySheetItem[] }>('/study-sheets', opts),
      apiFetch<{ items?: ExamBankPaperSummary[]; papers?: ExamBankPaperSummary[] }>(
        '/exam-bank/papers',
        opts
      ),
    ]);

    let coreFailures = 0;
    let firstError = '';

    if (cRes.status === 'fulfilled') setCourses(cRes.value.courses || []);
    else {
      coreFailures += 1;
      firstError = cRes.reason instanceof Error ? cRes.reason.message : 'Erreur chargement cours.';
    }

    if (rRes.status === 'fulfilled') setResources(rRes.value.resources || []);
    else {
      coreFailures += 1;
      if (!firstError) {
        firstError = rRes.reason instanceof Error ? rRes.reason.message : 'Erreur chargement supports.';
      }
    }

    if (mRes.status === 'fulfilled') setMastery(mRes.value.objectives || []);
    else {
      coreFailures += 1;
      if (!firstError) {
        firstError = mRes.reason instanceof Error ? mRes.reason.message : 'Erreur chargement maîtrise.';
      }
    }

    if (revRes.status === 'fulfilled') setReviews(revRes.value.reviews || []);
    else {
      coreFailures += 1;
      if (!firstError) {
        firstError = revRes.reason instanceof Error ? revRes.reason.message : 'Erreur chargement rappels.';
      }
    }

    if (briefRes.status === 'fulfilled') setBrainBrief(briefRes.value);
    if (fcRes.status === 'fulfilled') setFlashcards(fcRes.value.items || []);
    if (schedRes.status === 'fulfilled') {
      setScheduleSlots((schedRes.value.items || []).map(toScheduleSlot));
    }
    if (compRes.status === 'fulfilled') setCompositions(compRes.value.items || []);
    if (sheetsRes.status === 'fulfilled') {
      setStudySheets(sheetsRes.value.items || sheetsRes.value.sheets || []);
    }
    if (papersRes.status === 'fulfilled') {
      setExamPapers(papersRes.value.items || papersRes.value.papers || []);
    }

    if (coreFailures > 0) {
      setLoadError(firstError || 'Impossible de charger certaines données de votre espace.');
    }
    setLoadingData(false);
  }, [session]);

  useEffect(() => {
    if (session) {
      void refreshAll();
    }
  }, [session, refreshAll]);

  return {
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
    setCompositions,
    setStudySheets,
    setExamPapers,
  };
}
