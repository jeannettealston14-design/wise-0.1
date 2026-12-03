'use client';

import React, { useState } from 'react';
import { FileCheck2, Plus } from 'lucide-react';
import { Alert, Badge, Button, Card, Input } from '@/components/ui';
import { RichPedagogicalText } from '@/components/ui/RichPedagogicalText';
import { AssessmentsAndMastery, type ReviewItem } from '@/features/AssessmentsAndMastery';
import {
  CompositionApcView,
  ConcoursStudio,
  MultiPagePhotoUpload,
  type ConcoursQuestion,
} from '@/features/concours';
import { ExamBankPanel, type LoadedExamPaper } from '@/features/concours/ExamBankPanel';
import type { CourseItem, ResourceItem } from '@/features/LibraryAndViewer';
import type { CompositionSummary, ExamBankPaperSummary } from '@/hooks/useWorkspaceData';
import { apiFetch, type MasteryObjective, type UserSession } from '@/lib/api';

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

const EMPTY_EXAM_PAPERS: ExamBankPaperSummary[] = [];

export interface AssessmentsWorkspaceProps {
  session: UserSession;
  courses: CourseItem[];
  resources: ResourceItem[];
  mastery: MasteryObjective[];
  reviews: ReviewItem[];
  compositions: CompositionSummary[];
  examPapers?: ExamBankPaperSummary[];
  onRefresh: () => Promise<void>;
}

export function AssessmentsWorkspace({
  session,
  courses,
  resources,
  mastery,
  reviews,
  compositions,
  examPapers = EMPTY_EXAM_PAPERS,
  onRefresh,
}: AssessmentsWorkspaceProps) {
  const [selectedPaper, setSelectedPaper] = useState<LoadedExamPaper | null>(null);
  const [activeApcId, setActiveApcId] = useState<string | null>(null);
  const [pertinence, setPertinence] = useState('4.0');
  const [correction, setCorrection] = useState('4.0');
  const [coherence, setCoherence] = useState('4.0');
  const [perfectionnement, setPerfectionnement] = useState('3.0');
  const [busy, setBusy] = useState(false);
  const [apcError, setApcError] = useState<string | null>(null);
  const [apcNotice, setApcNotice] = useState<string | null>(null);

  const latestGradedApc = compositions.find(
    (c) => c.exam_mode === 'apc' && c.status === 'graded' && c.apc_rubric_json?.criteria
  );

  const displayCriteria = {
    pertinence: Number(latestGradedApc?.apc_rubric_json?.criteria?.pertinence ?? 0),
    correction: Number(latestGradedApc?.apc_rubric_json?.criteria?.correction ?? 0),
    coherence: Number(latestGradedApc?.apc_rubric_json?.criteria?.coherence ?? 0),
    perfectionnement: Number(latestGradedApc?.apc_rubric_json?.criteria?.perfectionnement ?? 0),
  };
  const displayTotalOver20 = Number(
    latestGradedApc?.apc_rubric_json?.total_over_20 ?? latestGradedApc?.indicative_score ?? 0
  );

  const selectedConcoursPaper =
    selectedPaper && selectedPaper.examMode !== 'apc' ? selectedPaper : null;
  const selectedApcPaper =
    selectedPaper && selectedPaper.examMode === 'apc' ? selectedPaper : null;

  const handleSelectPaper = (loaded: LoadedExamPaper) => {
    setSelectedPaper(loaded);
    setApcError(null);
    if (loaded.examMode === 'apc') {
      setApcNotice(
        `Épreuve APC « ${loaded.paperTitle} » chargée (${loaded.durationMinutes} min). Démarrez la copie ci-dessous pour composer.`
      );
    } else {
      setApcNotice(null);
    }
  };

  const handleStartApc = async () => {
    setBusy(true);
    setApcError(null);
    setApcNotice(null);
    try {
      const created = await apiFetch<{ id: string }>('/compositions', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          course_id: selectedApcPaper?.courseId || courses[0]?.id || null,
          paper_id: selectedApcPaper?.paperId || null,
          exam_mode: 'apc',
          duration_minutes: selectedApcPaper?.durationMinutes || 120,
        }),
      });
      setActiveApcId(created.id);
      setApcNotice('Session APC ouverte : déposez vos pages manuscrites ou soumettez votre grille.');
      await onRefresh();
    } catch (err: unknown) {
      setApcError(err instanceof Error ? err.message : 'Impossible de créer la composition APC.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitApc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeApcId || busy) return;
    setBusy(true);
    setApcError(null);
    setApcNotice(null);
    try {
      await apiFetch(`/compositions/${activeApcId}/submit`, {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          apc_criteria_scores: {
            pertinence: Number.parseFloat(pertinence) || 0,
            correction: Number.parseFloat(correction) || 0,
            coherence: Number.parseFloat(coherence) || 0,
            perfectionnement: Number.parseFloat(perfectionnement) || 0,
          },
        }),
      });
      setActiveApcId(null);
      setApcNotice('Composition APC enregistrée et évaluée.');
      await onRefresh();
    } catch (err: unknown) {
      setApcError(err instanceof Error ? err.message : 'Échec de soumission APC.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="sr-only">Quiz, Concours &amp; Diagnostic APC</h1>

      <AssessmentsAndMastery
        session={session}
        courses={courses}
        resources={resources}
        mastery={mastery}
        reviews={reviews}
        mode="assessments"
        onRefresh={onRefresh}
      />

      <ExamBankPanel
        session={session}
        papers={examPapers}
        activePaperId={selectedPaper?.paperId}
        onSelectPaper={handleSelectPaper}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <div className="space-y-3">
          {selectedConcoursPaper?.instructionsMd ? (
            <Card padding="sm" className="space-y-1.5">
              <p className="text-xs font-bold text-[var(--wise-t1)]">
                Consignes de l&apos;épreuve — {selectedConcoursPaper.paperTitle}
              </p>
              <RichPedagogicalText content={selectedConcoursPaper.instructionsMd} />
            </Card>
          ) : null}
          <ConcoursStudio
            session={session}
            courseId={selectedConcoursPaper?.courseId || courses[0]?.id}
            paperId={selectedConcoursPaper?.paperId}
            paperTitle={selectedConcoursPaper?.paperTitle}
            durationMinutes={selectedConcoursPaper?.durationMinutes || 60}
            scoringPolicy={selectedConcoursPaper?.scoringPolicy}
            questions={
              selectedConcoursPaper && selectedConcoursPaper.questions.length > 0
                ? selectedConcoursPaper.questions
                : DEFAULT_CONCOURS_QUESTIONS
            }
          />
        </div>

        <div className="space-y-4">
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <FileCheck2 className="h-4 w-4 text-[var(--wise-accent-text)] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-[var(--wise-t1)]">Composition manuscrite APC</h2>
                  {selectedApcPaper ? (
                    <p className="text-xs text-[var(--wise-t3)] truncate">
                      {selectedApcPaper.paperTitle} ({selectedApcPaper.durationMinutes} min)
                    </p>
                  ) : null}
                </div>
              </div>
              {!activeApcId ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleStartApc()}
                  className="min-h-[44px]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Nouvelle copie APC (8 pages max)
                </Button>
              ) : (
                <Badge variant="brand">Session active</Badge>
              )}
            </div>

            {selectedApcPaper ? (
              <div className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3 space-y-2">
                {selectedApcPaper.instructionsMd ? (
                  <RichPedagogicalText content={selectedApcPaper.instructionsMd} />
                ) : null}
                {selectedApcPaper.rawQuestions.length > 0 ? (
                  <ol className="list-decimal pl-5 space-y-1 text-xs text-[var(--wise-t1)]">
                    {selectedApcPaper.rawQuestions.map((q, idx) => (
                      <li key={q.id || idx}>{q.prompt_md || q.prompt}</li>
                    ))}
                  </ol>
                ) : null}
              </div>
            ) : null}

            {apcError ? (
              <Alert variant="danger" className="text-xs">
                {apcError}
              </Alert>
            ) : null}

            {apcNotice ? (
              <Alert variant="success" className="text-xs">
                {apcNotice}
              </Alert>
            ) : null}

            {activeApcId ? (
              <div className="space-y-4">
                <MultiPagePhotoUpload
                  session={session}
                  compositionId={activeApcId}
                  onPageUploaded={() => void onRefresh()}
                />
                <form onSubmit={(e) => void handleSubmitApc(e)} className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <Input
                      label="Pertinence (/5)"
                      type="number"
                      min="0"
                      max="5"
                      step="0.25"
                      value={pertinence}
                      onChange={(e) => setPertinence(e.target.value)}
                    />
                    <Input
                      label="Correction (/5)"
                      type="number"
                      min="0"
                      max="5"
                      step="0.25"
                      value={correction}
                      onChange={(e) => setCorrection(e.target.value)}
                    />
                    <Input
                      label="Cohérence (/5)"
                      type="number"
                      min="0"
                      max="5"
                      step="0.25"
                      value={coherence}
                      onChange={(e) => setCoherence(e.target.value)}
                    />
                    <Input
                      label="Perfectionnement (/5)"
                      type="number"
                      min="0"
                      max="5"
                      step="0.25"
                      value={perfectionnement}
                      onChange={(e) => setPerfectionnement(e.target.value)}
                    />
                  </div>
                  <Button type="submit" variant="success" disabled={busy} className="min-h-[44px]">
                    Soumettre la copie APC
                  </Button>
                </form>
              </div>
            ) : !latestGradedApc ? (
              <p className="text-xs text-[var(--wise-t3)]">
                Aucune copie APC soumise pour l’instant. Démarrez une copie ci-dessus pour téléverser jusqu’à 8 pages et calculer votre grille réelle.
              </p>
            ) : null}
          </Card>

          <CompositionApcView
            criteria={displayCriteria}
            totalOver20={displayTotalOver20}
            lowOcrConfidence={Boolean(latestGradedApc?.apc_rubric_json?.low_ocr_confidence)}
          />
        </div>
      </div>
    </div>
  );
}
