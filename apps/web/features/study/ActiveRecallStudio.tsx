'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Clock,
  EyeOff,
  History,
  Layers,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { Alert, Badge, Button, Card, Input, Select, Textarea, ToneTab } from '@/components/ui';
import { RichPedagogicalText } from '@/components/ui/RichPedagogicalText';
import type { CourseItem, ResourceItem } from '@/features/LibraryAndViewer';
import type { FlashcardItem } from '@/features/study/FlashcardsFsrsView';
import { apiFetch, type UserSession } from '@/lib/api';

const EMPTY_COURSES: CourseItem[] = [];
const EMPTY_RESOURCES: ResourceItem[] = [];

export type ActiveRecallMode = 'blurting' | 'feynman';

export interface ActiveRecallMissedPoint {
  concept?: string;
  summary?: string;
  text?: string;
  label?: string;
  source_block_id?: string | null;
  resource_id?: string | null;
  resource_title?: string | null;
  page_number?: number | null;
  source_excerpt?: string | null;
}

export interface ActiveRecallJargonAlert {
  term?: string;
  word?: string;
  suggestion?: string;
  explanation?: string;
  reason?: string;
}

export interface ActiveRecallEvaluationResult {
  id?: string;
  mode?: ActiveRecallMode;
  topic?: string;
  score_pct: number;
  clarity_score?: number | null;
  covered_points?: Array<string | { label?: string; text?: string; concept?: string }>;
  retained_points?: Array<string | { label?: string; text?: string; concept?: string }>;
  missed_points?: Array<string | ActiveRecallMissedPoint>;
  jargon_alerts?: Array<string | ActiveRecallJargonAlert>;
  jargon_flags?: Array<string | ActiveRecallJargonAlert>;
  feedback_md?: string;
  created_flashcards?: FlashcardItem[];
  flashcards?: FlashcardItem[];
  created_flashcards_count?: number;
  flashcards_created_count?: number;
  created_errors?: unknown[];
  created_errors_count?: number;
  errors_logged_count?: number;
  logged_errors_count?: number;
  logged_errors?: unknown[];
  is_simulated?: boolean;
  created_at?: string;
}

export interface ActiveRecallSessionSummary {
  id: string;
  mode: ActiveRecallMode;
  topic: string;
  score_pct: number;
  clarity_score?: number | null;
  course_id?: string | null;
  resource_id?: string | null;
  created_flashcards_count?: number;
  created_errors_count?: number;
  errors_logged_count?: number;
  created_at?: string;
}

export interface ActiveRecallStudioProps {
  session: UserSession;
  courses?: CourseItem[];
  resources?: ResourceItem[];
  onFlashcardsGenerated?: (cards: FlashcardItem[]) => void;
  onErrorsLogged?: () => void;
  onRefresh?: () => Promise<void>;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructorLike = new () => SpeechRecognitionInstanceLike;

interface WindowWithSpeechRecognition extends Window {
  SpeechRecognition?: SpeechRecognitionConstructorLike;
  webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
}

const TIMER_PRESETS = [
  { label: 'Sans chrono', seconds: 0 },
  { label: '3 min', seconds: 3 * 60 },
  { label: '5 min', seconds: 5 * 60 },
  { label: '10 min', seconds: 10 * 60 },
] as const;

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getSpeechConstructor(): SpeechRecognitionConstructorLike | null {
  if (typeof window === 'undefined') return null;
  const win = window as WindowWithSpeechRecognition;
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function formatRetainedPoint(
  item: string | { label?: string; text?: string; concept?: string }
): string {
  if (typeof item === 'string') return item;
  return item.concept || item.text || item.label || '';
}

function formatMissedPoint(item: string | ActiveRecallMissedPoint): ActiveRecallMissedPoint {
  if (typeof item === 'string') {
    return { text: item };
  }
  return item;
}

function formatJargonAlert(
  item: string | ActiveRecallJargonAlert
): { title: string; detail?: string } {
  if (typeof item === 'string') {
    return { title: item };
  }
  const title = item.term || item.word || item.explanation || item.reason || 'Terme technique';
  const detail =
    item.suggestion || (item.term || item.word ? item.explanation || item.reason : undefined);
  return { title, detail };
}

export function ActiveRecallStudio({
  session,
  courses = EMPTY_COURSES,
  resources = EMPTY_RESOURCES,
  onFlashcardsGenerated,
  onErrorsLogged,
  onRefresh,
}: ActiveRecallStudioProps) {
  const tabBaseId = useId();
  const [mode, setMode] = useState<ActiveRecallMode>('blurting');
  const [courseId, setCourseId] = useState<string>(courses[0]?.id || '');
  const [resourceId, setResourceId] = useState<string>('');
  const [topic, setTopic] = useState<string>('');
  const [learnerResponse, setLearnerResponse] = useState<string>('');
  const [autoCreateFlashcards, setAutoCreateFlashcards] = useState<boolean>(true);
  const [autoLogErrors, setAutoLogErrors] = useState<boolean>(true);

  const [timerPresetSeconds, setTimerPresetSeconds] = useState<number>(0);
  const [timerSecondsLeft, setTimerSecondsLeft] = useState<number>(0);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);

  const [speechSupported, setSpeechSupported] = useState<boolean>(false);
  const [dictating, setDictating] = useState<boolean>(false);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);

  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ActiveRecallEvaluationResult | null>(null);

  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [historyBusy, setHistoryBusy] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<ActiveRecallSessionSummary[]>([]);
  const tabRefs = useRef<Partial<Record<ActiveRecallMode, HTMLButtonElement | null>>>({});

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const order: readonly ActiveRecallMode[] = ['blurting', 'feynman'];
    const idx = order.indexOf(mode);
    let next: ActiveRecallMode | null = null;
    if (e.key === 'ArrowRight') next = order[(idx + 1) % order.length];
    else if (e.key === 'ArrowLeft') next = order[(idx - 1 + order.length) % order.length];
    else if (e.key === 'Home') next = order[0];
    else if (e.key === 'End') next = order[order.length - 1];
    if (next) {
      e.preventDefault();
      setMode(next);
      tabRefs.current[next]?.focus();
    }
  };

  useEffect(() => {
    if (!courseId && courses[0]?.id) {
      setCourseId(courses[0].id);
    }
  }, [courses, courseId]);

  useEffect(() => {
    setSpeechSupported(Boolean(getSpeechConstructor()));
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop failures on unmount
      }
      recognitionRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    if (timerRunning && timerSecondsLeft === 0 && timerPresetSeconds > 0) {
      setTimerRunning(false);
    }
  }, [timerPresetSeconds, timerRunning, timerSecondsLeft]);

  const selectTimerPreset = (seconds: number) => {
    setTimerRunning(false);
    setTimerPresetSeconds(seconds);
    setTimerSecondsLeft(seconds);
  };

  const toggleDictation = () => {
    setSpeechNotice(null);
    if (dictating && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop failures
      }
      setDictating(false);
      return;
    }

    const RecognitionCtor = getSpeechConstructor();
    if (!RecognitionCtor) {
      setSpeechSupported(false);
      setSpeechNotice('Dictée vocale indisponible sur ce navigateur — utilisez la saisie clavier.');
      return;
    }

    try {
      const rec = new RecognitionCtor();
      rec.lang = 'fr-FR';
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = (event) => {
        const chunks: string[] = [];
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const item = event.results[i];
          if (item && item[0]?.transcript) {
            chunks.push(item[0].transcript.trim());
          }
        }
        const appended = chunks.filter(Boolean).join(' ');
        if (appended) {
          setLearnerResponse((prev) => (prev.trim() ? `${prev.trim()} ${appended}` : appended));
        }
      };
      rec.onerror = () => {
        setDictating(false);
        setSpeechNotice('La dictée vocale a été interrompue.');
      };
      rec.onend = () => {
        setDictating(false);
      };
      recognitionRef.current = rec;
      rec.start();
      setDictating(true);
    } catch {
      setDictating(false);
      setSpeechNotice('Impossible de démarrer la dictée vocale sur ce navigateur.');
    }
  };

  const handleEvaluate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;

    const cleanResponse = learnerResponse.trim();
    if (!cleanResponse) {
      setError('Écris d’abord ce dont tu te souviens avant de lancer l’évaluation.');
      return;
    }

    const selectedCourse = courses.find((c) => c.id === courseId);
    const effectiveTopic = topic.trim() || selectedCourse?.title || 'Rappel libre';

    setBusy(true);
    setError(null);
    try {
      const payload = await apiFetch<ActiveRecallEvaluationResult>('/active-recall/evaluate', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          mode,
          topic: effectiveTopic,
          learner_response: cleanResponse,
          course_id: courseId || null,
          resource_id: resourceId || null,
          auto_create_flashcards: autoCreateFlashcards,
          auto_log_errors: autoLogErrors,
        }),
      });

      setResult(payload);

      const createdCards = payload.created_flashcards || payload.flashcards || [];
      const createdCount =
        payload.created_flashcards_count ?? payload.flashcards_created_count ?? createdCards.length;
      const loggedErrorsCount =
        payload.created_errors_count ??
        payload.errors_logged_count ??
        payload.logged_errors_count ??
        payload.created_errors?.length ??
        payload.logged_errors?.length ??
        0;

      if (createdCards.length > 0) {
        onFlashcardsGenerated?.(createdCards);
      }

      const hasLoggedErrors =
        loggedErrorsCount > 0 || (autoLogErrors && (payload.missed_points?.length ?? 0) > 0);
      if (hasLoggedErrors) {
        onErrorsLogged?.();
      }

      if (createdCount > 0 || createdCards.length > 0 || hasLoggedErrors) {
        await onRefresh?.();
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Impossible d’évaluer la restitution pour le moment.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleToggleHistory = async () => {
    const nextOpen = !showHistory;
    setShowHistory(nextOpen);
    if (!nextOpen) return;

    setHistoryBusy(true);
    setHistoryError(null);
    try {
      const res = await apiFetch<
        | ActiveRecallSessionSummary[]
        | { items?: ActiveRecallSessionSummary[]; sessions?: ActiveRecallSessionSummary[] }
      >('/active-recall/sessions', {
        token: session.access_token,
        orgId: session.user.active_org_id,
      });
      const list = Array.isArray(res) ? res : res.items || res.sessions || [];
      setHistoryItems(list);
    } catch (err: unknown) {
      setHistoryError(
        err instanceof Error ? err.message : 'Impossible de charger l’historique des rappels.'
      );
    } finally {
      setHistoryBusy(false);
    }
  };

  const retainedPoints = result?.retained_points || result?.covered_points || [];
  const jargonAlerts = result?.jargon_alerts || result?.jargon_flags || [];
  const createdCardsCount =
    result?.created_flashcards_count ??
    result?.flashcards_created_count ??
    (result?.created_flashcards || result?.flashcards || []).length;
  const activeTabMode = result?.mode || mode;

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-bold text-[var(--wise-t1)] flex items-center gap-2">
            <Brain className="h-4 w-4 text-[var(--wise-accent-text)]" aria-hidden="true" />
            Studio Rappel Actif — Blurting &amp; Feynman
          </h2>
          <p className="text-xs text-[var(--wise-t3)]">
            Restitue de mémoire puis confronte ta réponse aux sources indexées pour consolider la mémorisation.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleToggleHistory()}
          aria-expanded={showHistory}
          className="min-h-[44px]"
        >
          <History className="h-4 w-4" aria-hidden="true" />
          Historique des rappels
        </Button>
      </div>

      <div
        role="tablist"
        aria-label="Mode de rappel actif"
        className="inline-flex flex-wrap gap-1.5 rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-1.5"
      >
        <ToneTab
          ref={(el) => {
            tabRefs.current.blurting = el;
          }}
          id={`${tabBaseId}-tab-blurting`}
          variant="pill"
          tone="yellow"
          active={mode === 'blurting'}
          role="tab"
          tabIndex={mode === 'blurting' ? 0 : -1}
          aria-selected={mode === 'blurting'}
          aria-controls={`${tabBaseId}-panel`}
          onClick={() => setMode('blurting')}
          onKeyDown={handleTabKeyDown}
        >
          Blurting (Feuille blanche)
        </ToneTab>
        <ToneTab
          ref={(el) => {
            tabRefs.current.feynman = el;
          }}
          id={`${tabBaseId}-tab-feynman`}
          variant="pill"
          tone="violet"
          active={mode === 'feynman'}
          role="tab"
          tabIndex={mode === 'feynman' ? 0 : -1}
          aria-selected={mode === 'feynman'}
          aria-controls={`${tabBaseId}-panel`}
          onClick={() => setMode('feynman')}
          onKeyDown={handleTabKeyDown}
        >
          Technique Feynman (Expliquer simple)
        </ToneTab>
      </div>

      <div
        id={`${tabBaseId}-panel`}
        role="tabpanel"
        aria-labelledby={
          mode === 'blurting' ? `${tabBaseId}-tab-blurting` : `${tabBaseId}-tab-feynman`
        }
        className="space-y-4"
      >
        <Alert
          variant="info"
          icon={<EyeOff className="h-4 w-4" />}
          className="text-xs border-[var(--wise-b2)] bg-[var(--wise-accent-subtle)] text-[var(--wise-t1)]"
        >
          Support masqué pendant l&apos;effort de restitution pour activer le Testing Effect
        </Alert>

        <form onSubmit={(e) => void handleEvaluate(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <Select
              label="Cours"
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
            >
              <option value="">Tous les cours</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>

            <Select
              label="Support (optionnel)"
              value={resourceId}
              onChange={(e) => setResourceId(e.target.value)}
            >
              <option value="">Aucun support ciblé</option>
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </Select>

            <Input
              label="Thème"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={
                mode === 'blurting'
                  ? 'Ex. Les étapes de la méiose...'
                  : 'Ex. Expliquer la loi d’Ohm simplement...'
              }
            />
          </div>

          <div className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Minuteur local de rappel">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--wise-t2)] mr-1">
                <Clock className="h-3.5 w-3.5 text-[var(--wise-accent-text)]" aria-hidden="true" />
                Chrono local :
              </span>
              {TIMER_PRESETS.map((preset) => (
                <Button
                  key={preset.label}
                  type="button"
                  size="sm"
                  variant={timerPresetSeconds === preset.seconds ? 'primary' : 'outline'}
                  aria-pressed={timerPresetSeconds === preset.seconds}
                  onClick={() => selectTimerPreset(preset.seconds)}
                  className="min-h-[44px]"
                >
                  {preset.label}
                </Button>
              ))}
            </div>

            {timerPresetSeconds > 0 ? (
              <div className="flex items-center gap-2">
                <span
                  data-testid="active-recall-timer-display"
                  className="font-mono text-sm font-bold text-[var(--wise-t1)] tabular-nums"
                >
                  {formatTimer(timerSecondsLeft)}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={timerRunning ? 'Mettre en pause le chrono' : 'Démarrer le chrono'}
                  onClick={() => setTimerRunning((r) => !r)}
                  className="min-h-[44px]"
                >
                  {timerRunning ? (
                    <>
                      <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      Démarrer
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label="Réinitialiser le chrono"
                  onClick={() => selectTimerPreset(timerPresetSeconds)}
                  className="min-h-[44px] min-w-[44px]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            ) : null}
          </div>

          <div className="space-y-2">
            <Textarea
              label={
                mode === 'blurting'
                  ? 'Feuille blanche — Écris tout ce que tu sais de mémoire'
                  : 'Explication Feynman — Explique le concept avec des mots simples'
              }
              rows={6}
              value={learnerResponse}
              onChange={(e) => setLearnerResponse(e.target.value)}
              placeholder={
                mode === 'blurting'
                  ? 'Note toutes les définitions, étapes, mécanismes et formules sans regarder ton cours...'
                  : 'Explique comme à un camarade de 3e, sans jargon non défini et avec un exemple concret...'
              }
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              {speechSupported ? (
                <Button
                  type="button"
                  variant={dictating ? 'danger' : 'outline'}
                  size="sm"
                  onClick={toggleDictation}
                  aria-pressed={dictating}
                  className="min-h-[44px]"
                >
                  {dictating ? (
                    <>
                      <MicOff className="h-4 w-4" aria-hidden="true" />
                      Arrêter la dictée vocale
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4" aria-hidden="true" />
                      Dictée vocale
                    </>
                  )}
                </Button>
              ) : (
                <span className="text-[11px] text-[var(--wise-t3)]">
                  Dictée vocale indisponible sur ce navigateur (repli clavier actif).
                </span>
              )}

              {speechNotice ? (
                <span role="status" className="text-xs text-[var(--wise-t2)]">
                  {speechNotice}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="min-h-[44px] inline-flex items-center gap-2 text-xs font-medium text-[var(--wise-t2)] cursor-pointer">
              <input
                type="checkbox"
                checked={autoCreateFlashcards}
                onChange={(e) => setAutoCreateFlashcards(e.target.checked)}
                className="h-4 w-4 accent-[var(--wise-accent)]"
              />
              <span>Générer des cartes FSRS-6 sur les oublis</span>
            </label>

            <label className="min-h-[44px] inline-flex items-center gap-2 text-xs font-medium text-[var(--wise-t2)] cursor-pointer">
              <input
                type="checkbox"
                checked={autoLogErrors}
                onChange={(e) => setAutoLogErrors(e.target.checked)}
                className="h-4 w-4 accent-[var(--wise-accent)]"
              />
              <span>Consigner les lacunes au carnet d&apos;erreurs</span>
            </label>
          </div>

          {courseId === '' ? (
            <p className="text-xs text-[var(--wise-warning)]">
              Aucun cours sélectionné : la génération automatique de flashcards FSRS-6 et la consignation au carnet d&apos;erreurs nécessitent de choisir un cours.
            </p>
          ) : null}

          {error ? (
            <Alert variant="danger" className="text-xs">
              {error}
            </Alert>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="submit" disabled={busy} isLoading={busy} className="min-h-[44px]">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {mode === 'blurting' ? 'Évaluer ma feuille blanche' : 'Évaluer mon explication Feynman'}
            </Button>
          </div>
        </form>
      </div>

      {result ? (
        <section
          aria-label="Bilan du rappel actif"
          className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="brand" className="tabular-nums">
                Couverture : {Math.round(result.score_pct)} %
              </Badge>
              {activeTabMode === 'feynman' && result.clarity_score != null ? (
                <Badge variant="purple" className="tabular-nums">
                  Clarté Feynman : {Math.round(result.clarity_score)} %
                </Badge>
              ) : null}
              <Badge variant="success" className="tabular-nums">
                <Layers className="h-3 w-3 mr-1" aria-hidden="true" />
                {createdCardsCount} carte{createdCardsCount > 1 ? 's' : ''} FSRS-6 créée{createdCardsCount > 1 ? 's' : ''}
              </Badge>
            </div>
            {result.is_simulated ? <Badge variant="warning">Évaluation simulée</Badge> : null}
          </div>

          {retainedPoints.length > 0 ? (
            <div className="space-y-1.5">
              <h3 className="text-xs font-bold text-[var(--wise-t1)] flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--wise-success)]" aria-hidden="true" />
                Points retenus ({retainedPoints.length})
              </h3>
              <ul className="space-y-1 pl-4 list-disc text-xs text-[var(--wise-t2)]">
                {retainedPoints.map((pt, idx) => (
                  <li key={`ret-${idx}`}>{formatRetainedPoint(pt)}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {result.missed_points && result.missed_points.length > 0 ? (
            <div className="space-y-1.5">
              <h3 className="text-xs font-bold text-[var(--wise-t1)] flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-[var(--wise-warning)]" aria-hidden="true" />
                Points oubliés à consolider ({result.missed_points.length})
              </h3>
              <ul className="space-y-2 list-none p-0 m-0">
                {result.missed_points.map((rawPt, idx) => {
                  const pt = formatMissedPoint(rawPt);
                  const mainText = pt.concept || pt.summary || pt.text || pt.label || 'Point manqué';
                  return (
                    <li
                      key={`miss-${idx}`}
                      className="rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s1)] p-2.5 text-xs space-y-1"
                    >
                      <p className="font-semibold text-[var(--wise-t1)]">{mainText}</p>
                      {(pt.resource_title || pt.page_number != null) && (
                        <p className="text-[11px] font-medium text-[var(--wise-accent-text)] tabular-nums">
                          Source : {pt.resource_title || 'Support de cours'}
                          {pt.page_number != null ? ` · p. ${pt.page_number}` : ''}
                        </p>
                      )}
                      {pt.source_excerpt ? (
                        <p className="text-[11px] text-[var(--wise-t3)]">{pt.source_excerpt}</p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {jargonAlerts.length > 0 ? (
            <div className="space-y-1.5">
              <h3 className="text-xs font-bold text-[var(--wise-t1)]">
                Alertes jargon Feynman ({jargonAlerts.length})
              </h3>
              <ul className="space-y-1.5 list-none p-0 m-0">
                {jargonAlerts.map((rawAlert, idx) => {
                  const alert = formatJargonAlert(rawAlert);
                  return (
                    <li
                      key={`jargon-${idx}`}
                      className="rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-[var(--wise-warning)]">{alert.title}</span>
                      {alert.detail ? (
                        <span className="text-[var(--wise-t2)]"> — {alert.detail}</span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {result.feedback_md ? (
            <div className="rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s1)] p-3 max-w-[65ch]">
              <RichPedagogicalText content={result.feedback_md} />
            </div>
          ) : null}
        </section>
      ) : null}

      {showHistory ? (
        <section
          aria-label="Historique des séances de rappel actif"
          className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3.5 space-y-2.5"
        >
          <h3 className="text-xs font-bold text-[var(--wise-t1)]">Historique des rappels récents</h3>
          {historyBusy ? (
            <p className="text-xs text-[var(--wise-t3)]">Chargement de l’historique…</p>
          ) : historyError ? (
            <Alert variant="danger" className="text-xs">
              {historyError}
            </Alert>
          ) : historyItems.length === 0 ? (
            <p className="text-xs text-[var(--wise-t3)]">Aucune session de rappel actif enregistrée.</p>
          ) : (
            <ul className="space-y-2 list-none p-0 m-0">
              {historyItems.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s1)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={item.mode === 'feynman' ? 'purple' : 'brand'}>
                        {item.mode === 'feynman' ? 'Feynman' : 'Blurting'}
                      </Badge>
                      <span className="font-semibold text-[var(--wise-t1)] truncate">{item.topic}</span>
                    </div>
                    {item.created_at ? (
                      <p className="text-[11px] text-[var(--wise-t3)] tabular-nums">
                        {new Date(item.created_at).toLocaleDateString('fr-FR')}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5 tabular-nums">
                    <Badge variant="neutral">{Math.round(item.score_pct)} %</Badge>
                    {item.mode === 'feynman' && item.clarity_score != null ? (
                      <Badge variant="purple">Clarté {Math.round(item.clarity_score)} %</Badge>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </Card>
  );
}
