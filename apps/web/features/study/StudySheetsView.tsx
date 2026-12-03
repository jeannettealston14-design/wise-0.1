'use client';

import React, { useEffect, useState } from 'react';
import {
  BookText,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  Layers,
  MessageSquareText,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  Alert,
  Badge,
  BlurIconSwap,
  Button,
  Card,
  Input,
  MorphExpand,
  Select,
  ToneTab,
  type WiseTone,
} from '@/components/ui';
import { RichPedagogicalText } from '@/components/ui/RichPedagogicalText';
import type { CourseItem, ResourceItem } from '@/features/LibraryAndViewer';
import type { FlashcardItem } from '@/features/study/FlashcardsFsrsView';
import type { StudySheetItem } from '@/hooks/useWorkspaceData';
import { apiFetch, type UserSession } from '@/lib/api';

const EMPTY_COURSES: CourseItem[] = [];
const EMPTY_RESOURCES: ResourceItem[] = [];
const EMPTY_SHEETS: StudySheetItem[] = [];

export interface StudySheetsViewProps {
  session: UserSession;
  courses?: CourseItem[];
  resources?: ResourceItem[];
  initialSheets?: StudySheetItem[];
  onSheetsChange?: React.Dispatch<React.SetStateAction<StudySheetItem[]>>;
  onFlashcardsGenerated?: (cards: FlashcardItem[]) => void;
  onOpenTutor?: () => void;
}

type SheetFilterKind = 'all' | 'revision_sheet' | 'summary';

function extractGeneratedSheet(
  raw: StudySheetItem | { item?: StudySheetItem; sheet?: StudySheetItem }
): StudySheetItem {
  if ('sheet' in raw && raw.sheet) return raw.sheet;
  if ('item' in raw && raw.item) return raw.item;
  return raw as StudySheetItem;
}

export function StudySheetsView({
  session,
  courses = EMPTY_COURSES,
  resources = EMPTY_RESOURCES,
  initialSheets = EMPTY_SHEETS,
  onSheetsChange,
  onFlashcardsGenerated,
  onOpenTutor,
}: StudySheetsViewProps) {
  const [sheets, setSheets] = useState<StudySheetItem[]>(initialSheets);
  const [sheetKind, setSheetKind] = useState<'revision_sheet' | 'summary'>('revision_sheet');
  const [courseId, setCourseId] = useState<string>(courses[0]?.id || '');
  const [resourceId, setResourceId] = useState<string>(resources[0]?.id || '');
  const [topic, setTopic] = useState<string>('');
  const [filterKind, setFilterKind] = useState<SheetFilterKind>('all');
  const [busy, setBusy] = useState<boolean>(false);
  const [flashBusyId, setFlashBusyId] = useState<string | null>(null);
  const [flashConfirmedId, setFlashConfirmedId] = useState<string | null>(null);
  const [expandedSheetIds, setExpandedSheetIds] = useState<Record<string, boolean>>({});
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [speakingSheetId, setSpeakingSheetId] = useState<string | null>(null);
  const [speechRate, setSpeechRate] = useState<number>(1);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setSheets(initialSheets);
  }, [initialSheets]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && typeof window.speechSynthesis?.cancel === 'function') {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (!courseId && courses[0]?.id) {
      setCourseId(courses[0].id);
    }
  }, [courses, courseId]);

  useEffect(() => {
    if (!resourceId && resources[0]?.id) {
      setResourceId(resources[0].id);
    }
  }, [resources, resourceId]);

  const updateSheets = (updater: (prev: StudySheetItem[]) => StudySheetItem[]) => {
    setSheets(updater);
    onSheetsChange?.(updater);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!topic.trim() && !courseId && !resourceId) {
      setError('Précisez un thème ou sélectionnez un cours / support source.');
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const raw = await apiFetch<StudySheetItem | { item?: StudySheetItem; sheet?: StudySheetItem }>(
        '/study-sheets/generate',
        {
          method: 'POST',
          token: session.access_token,
          orgId: session.user.active_org_id,
          body: JSON.stringify({
            course_id: courseId || null,
            resource_id: resourceId || null,
            sheet_kind: sheetKind,
            topic: topic.trim() || null,
          }),
        }
      );
      const created = extractGeneratedSheet(raw);
      updateSheets((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      setTopic('');
      setNotice(
        `${created.sheet_kind === 'summary' ? 'Résumé de cours' : 'Fiche de révision'} « ${created.title} » généré(e).`
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Impossible de générer la fiche ou le résumé.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleToFlashcards = async (sheet: StudySheetItem) => {
    if (flashBusyId || busy) return;
    setFlashBusyId(sheet.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<
        FlashcardItem[] | { items?: FlashcardItem[]; flashcards?: FlashcardItem[]; created?: FlashcardItem[] }
      >(`/study-sheets/${sheet.id}/to-flashcards`, {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          course_id: sheet.course_id || courseId || courses[0]?.id || null,
        }),
      });
      const createdCards = Array.isArray(res)
        ? res
        : res.items || res.flashcards || res.created || [];
      onFlashcardsGenerated?.(createdCards);
      setFlashConfirmedId(sheet.id);
      setNotice(
        `${createdCards.length} carte(s) FSRS ajoutée(s) depuis « ${sheet.title} ».`
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de convertir cette fiche en flashcards FSRS.'
      );
    } finally {
      setFlashBusyId(null);
    }
  };

  const handleToggleSpeech = (sheet: StudySheetItem) => {
    setAudioNotice(null);
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;

    if (speakingSheetId === sheet.id) {
      if (synth && typeof synth.cancel === 'function') {
        synth.cancel();
      }
      setSpeakingSheetId(null);
      return;
    }

    if (!synth || typeof synth.speak !== 'function') {
      setAudioNotice(
        "La synthèse vocale (SpeechSynthesis) n'est pas disponible sur ce navigateur."
      );
      return;
    }

    const plainBody = sheet.content_md.replace(/[#*`$]/g, ' ').replace(/\s+/g, ' ').trim();
    const keyPointsText =
      sheet.key_points_json && sheet.key_points_json.length > 0
        ? `Points clés : ${sheet.key_points_json.join('. ')}`
        : '';
    const speechText = [sheet.title, plainBody, keyPointsText].filter(Boolean).join('. ');

    const UtteranceCtor =
      typeof window !== 'undefined' && typeof window.SpeechSynthesisUtterance === 'function'
        ? window.SpeechSynthesisUtterance
        : typeof SpeechSynthesisUtterance === 'function'
          ? SpeechSynthesisUtterance
          : null;

    const utterance = UtteranceCtor
      ? new UtteranceCtor(speechText)
      : ({
          text: speechText,
          lang: 'fr-FR',
          rate: speechRate,
          onend: null,
          onerror: null,
        } as unknown as SpeechSynthesisUtterance);

    utterance.lang = 'fr-FR';
    utterance.rate = speechRate;
    utterance.onend = () => {
      setSpeakingSheetId((current) => (current === sheet.id ? null : current));
    };
    utterance.onerror = () => {
      setSpeakingSheetId((current) => (current === sheet.id ? null : current));
    };

    if (typeof synth.cancel === 'function') {
      synth.cancel();
    }
    setSpeakingSheetId(sheet.id);
    synth.speak(utterance);
  };

  const handleDelete = async (sheet: StudySheetItem) => {
    if (deletingId || busy) return;
    if (speakingSheetId === sheet.id) {
      if (typeof window !== 'undefined' && typeof window.speechSynthesis?.cancel === 'function') {
        window.speechSynthesis.cancel();
      }
      setSpeakingSheetId(null);
    }
    setDeletingId(sheet.id);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/study-sheets/${sheet.id}`, {
        method: 'DELETE',
        token: session.access_token,
        orgId: session.user.active_org_id,
      });
      updateSheets((prev) => prev.filter((s) => s.id !== sheet.id));
      setNotice(`Document « ${sheet.title} » supprimé.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer ce document.');
    } finally {
      setDeletingId(null);
    }
  };

  const visibleSheets = sheets.filter(
    (s) => filterKind === 'all' || s.sheet_kind === filterKind
  );

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-sm font-bold text-[var(--wise-t1)] flex items-center gap-2">
            <BookText className="h-4 w-4 text-[var(--wise-accent-text)]" aria-hidden="true" />
            Fiches de révision &amp; Résumés sourcés
          </h2>
          <p className="text-xs text-[var(--wise-t3)]">
            Générez une fiche synthétique ou un résumé structuré depuis vos cours, puis transformez-les en cartes FSRS-6 en un clic.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer les fiches et résumés">
          {(
            [
              { id: 'all', label: 'Tous', tone: 'cream' },
              { id: 'revision_sheet', label: 'Fiches de révision', tone: 'yellow' },
              { id: 'summary', label: 'Résumés de cours', tone: 'sky' },
            ] as ReadonlyArray<{ id: SheetFilterKind; label: string; tone: WiseTone }>
          ).map((tab) => {
            const active = filterKind === tab.id;
            return (
              <ToneTab
                key={tab.id}
                variant="pill"
                tone={tab.tone}
                active={active}
                aria-pressed={active}
                onClick={() => setFilterKind(tab.id)}
              >
                {tab.label}
              </ToneTab>
            );
          })}
        </div>
      </div>

      <form
        onSubmit={(e) => void handleGenerate(e)}
        className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3.5 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <Select
            label="Format"
            value={sheetKind}
            onChange={(e) => setSheetKind(e.target.value as 'revision_sheet' | 'summary')}
          >
            <option value="revision_sheet">Fiche de révision</option>
            <option value="summary">Résumé de cours</option>
          </Select>

          <Select
            label="Cours associé"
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
            label="Support source"
            value={resourceId}
            onChange={(e) => setResourceId(e.target.value)}
          >
            <option value="">Tous les supports</option>
            {resources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </Select>

          <Input
            label="Thème ou chapitre"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Ex. Méiose cellulaire, Titrage..."
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-[var(--wise-t3)] tabular-nums">
            {sheets.length} document{sheets.length > 1 ? 's' : ''} enregistré{sheets.length > 1 ? 's' : ''}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenTutor ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenTutor}
                className="min-h-[44px]"
              >
                <MessageSquareText className="h-4 w-4" aria-hidden="true" />
                Demander au Tuteur IA
              </Button>
            ) : null}
            <Button type="submit" disabled={busy} isLoading={busy} className="min-h-[44px]">
              <FilePlus2 className="h-4 w-4" aria-hidden="true" />
              {sheetKind === 'summary' ? 'Générer le résumé' : 'Générer la fiche'}
            </Button>
          </div>
        </div>
      </form>

      {error ? (
        <Alert variant="danger" className="text-xs">
          {error}
        </Alert>
      ) : null}

      {notice ? (
        <Alert variant="success" className="text-xs">
          {notice}
        </Alert>
      ) : null}

      {audioNotice ? (
        <Alert variant="warning" className="text-xs">
          {audioNotice}
        </Alert>
      ) : null}

      {visibleSheets.length === 0 ? (
        <p className="text-xs text-[var(--wise-t3)]">
          Aucune fiche ou résumé pour ce filtre. Générez votre première fiche ci-dessus depuis vos supports de cours.
        </p>
      ) : (
        <div className="space-y-4">
          {visibleSheets.map((sheet) => {
            const linkedCourse = courses.find((c) => c.id === sheet.course_id);
            const linkedResource = resources.find((r) => r.id === sheet.resource_id);
            const isSpeaking = speakingSheetId === sheet.id;
            return (
              <article
                key={sheet.id}
                className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={sheet.sheet_kind === 'summary' ? 'purple' : 'brand'}>
                        {sheet.sheet_kind === 'summary' ? 'Résumé de cours' : 'Fiche de révision'}
                      </Badge>
                      {linkedCourse ? <Badge variant="neutral">{linkedCourse.title}</Badge> : null}
                      {linkedResource ? <Badge variant="neutral">{linkedResource.title}</Badge> : null}
                      {sheet.source_block_ids?.length > 0 ? (
                        <Badge variant="success" className="tabular-nums">
                          {sheet.source_block_ids.length} SourceBlock{sheet.source_block_ids.length > 1 ? 's' : ''}
                        </Badge>
                      ) : null}
                      {sheet.is_simulated ? (
                        <Badge variant="warning">Génération simulée</Badge>
                      ) : null}
                    </div>
                    <h3 className="text-sm font-bold text-[var(--wise-t1)]">{sheet.title}</h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label={`Vitesse de lecture audio — ${sheet.title}`}
                      value={String(speechRate)}
                      onChange={(e) => setSpeechRate(Number.parseFloat(e.target.value))}
                      className="min-h-[44px] rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] px-2.5 py-1.5 text-xs font-semibold text-[var(--wise-t1)] focus:border-[var(--wise-accent)]"
                    >
                      <option value="1">1×</option>
                      <option value="1.25">1.25×</option>
                      <option value="1.5">1.5×</option>
                    </select>
                    <Button
                      type="button"
                      variant={isSpeaking ? 'danger' : 'outline'}
                      size="sm"
                      motionFreq="high"
                      aria-pressed={isSpeaking}
                      onClick={() => handleToggleSpeech(sheet)}
                      className="min-h-[44px]"
                    >
                      <BlurIconSwap
                        activeKey={isSpeaking ? 'speaking' : 'idle'}
                        items={{
                          speaking: <Square className="h-3.5 w-3.5" aria-hidden="true" />,
                          idle: <Volume2 className="h-4 w-4" aria-hidden="true" />,
                        }}
                      />
                      {isSpeaking ? "Arrêter l'audio" : 'Écouter (Podcast)'}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      motionFreq="medium"
                      confirmed={flashConfirmedId === sheet.id}
                      disabled={flashBusyId === sheet.id}
                      isLoading={flashBusyId === sheet.id}
                      onClick={() => void handleToFlashcards(sheet)}
                      className="min-h-[44px]"
                    >
                      <Layers className="h-4 w-4" aria-hidden="true" />
                      Créer des flashcards FSRS
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      motionFreq="high"
                      aria-label={`Supprimer la fiche ${sheet.title}`}
                      disabled={deletingId === sheet.id}
                      onClick={() => void handleDelete(sheet)}
                      className="min-h-[44px] min-w-[44px] hover:text-[var(--wise-danger)]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                <MorphExpand
                  expanded={expandedSheetIds[sheet.id] ?? true}
                  variant="elevated"
                  trigger={
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--wise-t2)]">
                        Contenu structuré &amp; synthèse
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        motionFreq="high"
                        aria-expanded={expandedSheetIds[sheet.id] ?? true}
                        onClick={() =>
                          setExpandedSheetIds((prev) => ({
                            ...prev,
                            [sheet.id]: !(prev[sheet.id] ?? true),
                          }))
                        }
                        className="min-h-[44px]"
                      >
                        <BlurIconSwap
                          activeKey={(expandedSheetIds[sheet.id] ?? true) ? 'open' : 'closed'}
                          items={{
                            open: <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />,
                            closed: <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />,
                          }}
                        />
                        {(expandedSheetIds[sheet.id] ?? true) ? 'Replier' : 'Déplier'}
                      </Button>
                    </div>
                  }
                >
                  <div className="space-y-3 pt-1">
                    <div className="rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s1)] p-3.5 max-w-[65ch]">
                      <RichPedagogicalText content={sheet.content_md} />
                    </div>

                    {sheet.key_points_json && sheet.key_points_json.length > 0 ? (
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-[var(--wise-t2)] flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-[var(--wise-accent-text)]" aria-hidden="true" />
                          Points clés à retenir
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {sheet.key_points_json.map((point, idx) => (
                            <span
                              key={`${sheet.id}-kp-${idx}`}
                              className="inline-flex items-center rounded-[var(--wise-r-pill)] border border-[var(--wise-b2)] bg-[var(--wise-accent-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--wise-accent-text)]"
                            >
                              {point}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </MorphExpand>
              </article>
            );
          })}
        </div>
      )}
    </Card>
  );
}
