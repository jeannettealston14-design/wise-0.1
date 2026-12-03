'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpenCheck, Clock, RefreshCw, Search } from 'lucide-react';
import { Alert, Badge, Button, Card, Input } from '@/components/ui';
import type {
  ConcoursChoice,
  ConcoursQuestion,
  ConcoursScoringPolicy,
} from '@/features/concours/ConcoursStudio';
import type { ExamBankPaperSummary } from '@/hooks/useWorkspaceData';
import { apiFetch, type UserSession } from '@/lib/api';

export interface ExamBankQuestionDto {
  id: string;
  question_order?: number;
  question_code?: string;
  prompt_md?: string;
  prompt?: string;
  question_type?: 'single_choice' | 'open_apc' | 'numeric_cas' | string;
  choices_json?: Array<string | { key?: string; label?: string; text?: string }>;
  choices?: Array<string | { key?: string; label?: string; text?: string }>;
  max_points?: number;
}

export interface LoadedExamPaper {
  paperId: string;
  paperTitle: string;
  courseId?: string | null;
  durationMinutes: number;
  examMode: 'standard' | 'concours' | 'apc';
  scoringPolicy?: ConcoursScoringPolicy;
  instructionsMd?: string | null;
  questions: ConcoursQuestion[];
  rawQuestions: ExamBankQuestionDto[];
}

export interface ExamBankPanelProps {
  session: UserSession;
  papers?: ExamBankPaperSummary[];
  activePaperId?: string | null;
  onSelectPaper: (loadedPaper: LoadedExamPaper) => void;
}

type ExamTypeFilter = 'all' | 'bac' | 'probatoire' | 'concours' | 'bepc';

const EXAM_TYPE_FILTERS: Array<{ id: ExamTypeFilter; label: string }> = [
  { id: 'all', label: 'Tous' },
  { id: 'bac', label: 'Bac' },
  { id: 'probatoire', label: 'Probatoire' },
  { id: 'concours', label: 'Concours' },
  { id: 'bepc', label: 'BEPC' },
];

const EXAM_TYPE_LABELS: Record<string, string> = {
  bac: 'Bac',
  probatoire: 'Probatoire',
  concours: 'Concours',
  bepc: 'BEPC',
  devoir: 'Devoir',
};

const MODE_LABELS: Record<string, string> = {
  concours: 'Concours',
  apc: 'APC',
  standard: 'Standard',
};

interface PaperDetailResponse {
  paper?: ExamBankPaperSummary;
  id?: string;
  title?: string;
  course_id?: string | null;
  duration_minutes?: number;
  exam_mode?: 'standard' | 'concours' | 'apc';
  scoring_policy_json?: ConcoursScoringPolicy;
  instructions_md?: string | null;
  questions?: ExamBankQuestionDto[];
}

function normalizeChoices(
  rawChoices?: Array<string | { key?: string; label?: string; text?: string }>
): ConcoursChoice[] {
  if (!Array.isArray(rawChoices)) return [];
  return rawChoices
    .map((item, idx) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object') {
        const key = String(item.key || String.fromCharCode(65 + idx));
        const label = String(item.label || item.text || key);
        return { key, label };
      }
      return '';
    })
    .filter((c) => (typeof c === 'string' ? c.length > 0 : c.label.length > 0));
}

export function ExamBankPanel({
  session,
  papers,
  activePaperId,
  onSelectPaper,
}: ExamBankPanelProps) {
  const [internalPapers, setInternalPapers] = useState<ExamBankPaperSummary[]>(papers || []);
  const [filterType, setFilterType] = useState<ExamTypeFilter>('all');
  const [query, setQuery] = useState<string>('');
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [loadingPaperId, setLoadingPaperId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasExternalPapers = papers !== undefined;

  useEffect(() => {
    if (papers !== undefined) {
      setInternalPapers(papers);
    }
  }, [papers]);

  const fetchPapers = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const res = await apiFetch<{
        items?: ExamBankPaperSummary[];
        papers?: ExamBankPaperSummary[];
      }>('/exam-bank/papers', {
        token: session.access_token,
        orgId: session.user.active_org_id,
      });
      setInternalPapers(res.items || res.papers || []);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Impossible de charger la banque d'épreuves."
      );
    } finally {
      setLoadingList(false);
    }
  }, [session.access_token, session.user.active_org_id]);

  useEffect(() => {
    if (!hasExternalPapers) {
      void fetchPapers();
    }
  }, [fetchPapers, hasExternalPapers]);

  const filteredPapers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return internalPapers.filter((p) => {
      if (filterType !== 'all' && p.exam_type.toLowerCase() !== filterType) {
        return false;
      }
      if (!q) return true;
      const hay = `${p.title} ${p.subject} ${p.series || ''} ${p.education_level || ''} ${p.exam_year || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [filterType, internalPapers, query]);

  const handleComposePaper = async (paper: ExamBankPaperSummary) => {
    if (loadingPaperId) return;
    setLoadingPaperId(paper.id);
    setError(null);
    try {
      const detail = await apiFetch<PaperDetailResponse>(`/exam-bank/papers/${paper.id}`, {
        token: session.access_token,
        orgId: session.user.active_org_id,
      });
      const meta = detail.paper || detail;
      const rawQuestions = detail.questions || [];
      const mappedQuestions: ConcoursQuestion[] = rawQuestions.map((q, idx) => ({
        id: q.question_code || q.id || `q-${idx + 1}`,
        prompt: q.prompt_md || q.prompt || `Question ${idx + 1}`,
        choices: normalizeChoices(q.choices_json ?? q.choices),
      }));

      onSelectPaper({
        paperId: meta.id || paper.id,
        paperTitle: meta.title || paper.title,
        courseId: meta.course_id ?? paper.course_id ?? null,
        durationMinutes: meta.duration_minutes || paper.duration_minutes || 60,
        examMode: (meta.exam_mode || paper.exam_mode || 'concours') as
          | 'standard'
          | 'concours'
          | 'apc',
        scoringPolicy: meta.scoring_policy_json || paper.scoring_policy_json,
        instructionsMd: meta.instructions_md ?? paper.instructions_md ?? null,
        questions: mappedQuestions,
        rawQuestions,
      });
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Impossible de charger le sujet sélectionné.'
      );
    } finally {
      setLoadingPaperId(null);
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-sm font-bold text-[var(--wise-t1)] flex items-center gap-2">
            <BookOpenCheck className="h-4 w-4 text-[var(--wise-accent-text)]" aria-hidden="true" />
            Banque d&apos;épreuves &amp; Annales officielles
          </h2>
          <p className="text-xs text-[var(--wise-t3)]">
            Sélectionnez une annale (BEPC, Probatoire, Bac, Concours) pour lancer une composition chronométrée sans accès aux corrigés.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loadingList}
          onClick={() => void fetchPapers()}
          className="min-h-[44px]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Actualiser
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filtrer par type d'examen"
        >
          {EXAM_TYPE_FILTERS.map((f) => (
            <Button
              key={f.id}
              type="button"
              size="sm"
              variant={filterType === f.id ? 'primary' : 'outline'}
              onClick={() => setFilterType(f.id)}
              className="min-h-[44px]"
            >
              {f.label}
            </Button>
          ))}
        </div>

        <Input
          label="Rechercher une annale ou un sujet"
          srOnlyLabel
          leftIcon={<Search className="h-4 w-4" />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Matière, série (C, D, S), année…"
          wrapperClassName="w-full sm:w-72"
        />
      </div>

      {error ? (
        <Alert variant="danger" className="text-xs">
          {error}
        </Alert>
      ) : null}

      {loadingList && filteredPapers.length === 0 ? (
        <p className="text-xs text-[var(--wise-t3)]">Chargement de la banque d&apos;épreuves…</p>
      ) : filteredPapers.length === 0 ? (
        <p className="text-xs text-[var(--wise-t3)]">
          Aucune épreuve disponible pour ce filtre pour le moment.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredPapers.map((paper) => {
            const isSelected = activePaperId === paper.id;
            return (
              <article
                key={paper.id}
                className={`rounded-[var(--wise-r-inner)] border p-3.5 space-y-3 flex flex-col justify-between transition-colors ${
                  isSelected
                    ? 'border-[var(--wise-accent)] bg-[var(--wise-accent-subtle)]'
                    : 'border-[var(--wise-b2)] bg-[var(--wise-s2)]'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="brand">
                      {EXAM_TYPE_LABELS[paper.exam_type.toLowerCase()] || paper.exam_type}
                    </Badge>
                    <Badge variant="neutral">{paper.subject}</Badge>
                    {paper.series ? <Badge variant="neutral">Série {paper.series}</Badge> : null}
                    {paper.exam_year ? (
                      <Badge variant="neutral" className="tabular-nums">
                        {paper.exam_year}
                      </Badge>
                    ) : null}
                    <Badge variant="purple">
                      {MODE_LABELS[paper.exam_mode] || paper.exam_mode}
                    </Badge>
                  </div>

                  <h3 className="text-sm font-bold text-[var(--wise-t1)]">{paper.title}</h3>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--wise-t3)] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {paper.duration_minutes} min
                    </span>
                    <span>
                      {paper.question_count} question{paper.question_count > 1 ? 's' : ''}
                    </span>
                    {paper.education_level ? <span>{paper.education_level}</span> : null}
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={isSelected ? 'secondary' : 'primary'}
                    disabled={loadingPaperId === paper.id}
                    isLoading={loadingPaperId === paper.id}
                    onClick={() => void handleComposePaper(paper)}
                    className="min-h-[44px]"
                  >
                    Composer cette épreuve
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </Card>
  );
}
