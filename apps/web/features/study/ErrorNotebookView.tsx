'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, Layers, Plus, RotateCcw } from 'lucide-react';
import { Alert, Badge, Button, Card, Input } from '@/components/ui';
import type { FlashcardItem } from '@/features/study/FlashcardsFsrsView';
import { apiFetch, type UserSession } from '@/lib/api';

export interface LearnerErrorEntry {
  id: string;
  course_id: string;
  fingerprint: string;
  status: 'open' | 'resolved';
  error_summary: string;
  updated_at?: string | null;
  source_block_id?: string | null;
  source_excerpt?: string | null;
  page_number?: number | null;
  resource_id?: string | null;
  resource_title?: string | null;
}

export interface ErrorNotebookViewProps {
  session: UserSession;
  courseId: string;
  initialItems?: LearnerErrorEntry[];
  autoLoad?: boolean;
  errorsRefreshKey?: number;
  onFlashcardCreated?: (card: FlashcardItem) => void;
}

const EMPTY_ERRORS: LearnerErrorEntry[] = [];

export function ErrorNotebookView({
  session,
  courseId,
  initialItems = EMPTY_ERRORS,
  autoLoad = false,
  errorsRefreshKey = 0,
  onFlashcardCreated,
}: ErrorNotebookViewProps) {
  const [items, setItems] = useState<LearnerErrorEntry[]>(initialItems);
  const [filter, setFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [summaryInput, setSummaryInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [creatingCardId, setCreatingCardId] = useState<string | null>(null);
  const [createdCardIds, setCreatedCardIds] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadErrors = useCallback(
    async (nextStatus: 'open' | 'resolved' | 'all') => {
      setFilter(nextStatus);
      setError(null);
      try {
        const res = await apiFetch<{ items: LearnerErrorEntry[] }>(
          `/errors?course_id=${encodeURIComponent(courseId)}&status=${nextStatus}`,
          { token: session.access_token, orgId: session.user.active_org_id }
        );
        setItems(res.items || []);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Impossible de charger le carnet d'erreurs.");
      }
    },
    [courseId, session.access_token, session.user.active_org_id]
  );

  useEffect(() => {
    if (autoLoad && courseId) {
      void loadErrors(filter);
    }
  }, [autoLoad, courseId, errorsRefreshKey, filter, loadErrors]);

  const addError = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = summaryInput.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await apiFetch<LearnerErrorEntry>('/errors', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          course_id: courseId,
          error_summary: clean,
          status: 'open',
        }),
      });
      setItems((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
      setSummaryInput('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Impossible d'enregistrer l'erreur.");
    } finally {
      setBusy(false);
    }
  };

  const toggleStatus = async (entry: LearnerErrorEntry) => {
    if (busy) return;
    const nextStatus = entry.status === 'open' ? 'resolved' : 'open';
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiFetch<LearnerErrorEntry>(`/errors/${entry.id}`, {
        method: 'PATCH',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({ status: nextStatus }),
      });
      setItems((prev) =>
        prev
          .map((it) => (it.id === entry.id ? { ...it, ...updated } : it))
          .filter((it) => filter === 'all' || it.status === filter)
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de mettre à jour le statut.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateFlashcard = async (entry: LearnerErrorEntry) => {
    if (creatingCardId || busy) return;
    setCreatingCardId(entry.id);
    setError(null);
    setNotice(null);
    try {
      const created = await apiFetch<FlashcardItem>('/flashcards', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          course_id: entry.course_id,
          source_block_id: entry.source_block_id || null,
          front_md: `Corriger cette erreur : ${entry.error_summary}`,
          back_md: entry.source_excerpt || entry.error_summary,
        }),
      });
      setCreatedCardIds((prev) => ({ ...prev, [entry.id]: true }));
      setNotice('Carte FSRS-6 créée depuis cette erreur.');
      onFlashcardCreated?.(created);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Impossible de créer la carte FSRS depuis cette erreur.'
      );
    } finally {
      setCreatingCardId(null);
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-[var(--wise-warning)]" aria-hidden="true" />
          <h3 className="text-sm font-bold text-[var(--wise-t1)]">Carnet d&apos;erreurs ciblées</h3>
        </div>
        <div className="flex items-center gap-1.5" role="group" aria-label="Filtre statut erreurs">
          {(['open', 'resolved', 'all'] as const).map((st) => (
            <Button
              key={st}
              type="button"
              variant={filter === st ? 'primary' : 'outline'}
              size="sm"
              onClick={() => void loadErrors(st)}
              className="min-h-[44px]"
            >
              {st === 'open' ? 'Ouvertes' : st === 'resolved' ? 'Résolues' : 'Toutes'}
            </Button>
          ))}
        </div>
      </div>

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

      <form onSubmit={(e) => void addError(e)} className="flex flex-wrap gap-2">
        <Input
          aria-label="Nouvelle erreur à consigner"
          value={summaryInput}
          onChange={(e) => setSummaryInput(e.target.value)}
          placeholder="Ex. Confusion entre prophase I et II..."
          wrapperClassName="flex-1 min-w-[200px]"
        />
        <Button type="submit" disabled={busy} className="min-h-[44px]">
          <Plus className="h-4 w-4" aria-hidden="true" />
          Consigner
        </Button>
      </form>

      <ul className="space-y-2 list-none p-0 m-0">
        {items.length === 0 ? (
          <li className="text-xs text-[var(--wise-t3)]">Aucune erreur enregistrée pour ce filtre.</li>
        ) : (
          items.map((item) => {
            const hasLinkedSource = Boolean(item.source_excerpt || item.resource_title);
            const cardCreated = Boolean(createdCardIds[item.id]);
            return (
              <li
                key={item.id}
                className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] px-3 py-2.5 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[var(--wise-t1)] font-medium flex-1 min-w-[180px]">
                    {item.error_summary}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={item.status === 'open' ? 'warning' : 'success'}>
                      {item.status === 'open' ? 'Ouverte' : 'Résolue'}
                    </Badge>
                    {cardCreated ? (
                      <Badge variant="brand">Carte FSRS ajoutée</Badge>
                    ) : null}
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      motionFreq="medium"
                      confirmed={cardCreated}
                      disabled={busy || creatingCardId === item.id}
                      isLoading={creatingCardId === item.id}
                      onClick={() => void handleCreateFlashcard(item)}
                      className="min-h-[44px]"
                    >
                      <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                      Créer carte FSRS
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      motionFreq="high"
                      confirmed={item.status === 'resolved'}
                      disabled={busy}
                      onClick={() => void toggleStatus(item)}
                      className="min-h-[44px]"
                    >
                      {item.status === 'open' ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Résoudre
                        </>
                      ) : (
                        <>
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Rouvrir
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                {hasLinkedSource ? (
                  <div className="rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s1)] p-2.5 space-y-1">
                    <p className="text-[11px] font-semibold text-[var(--wise-accent-text)] flex flex-wrap items-center gap-1.5">
                      <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Source liée (Error-Linking)</span>
                      {item.resource_title ? <span>· {item.resource_title}</span> : null}
                      {item.page_number != null ? (
                        <span className="tabular-nums">· p. {item.page_number}</span>
                      ) : null}
                    </p>
                    {item.source_excerpt ? (
                      <p className="text-[11px] text-[var(--wise-t2)] leading-relaxed">
                        {item.source_excerpt}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })
        )}
      </ul>
    </Card>
  );
}
