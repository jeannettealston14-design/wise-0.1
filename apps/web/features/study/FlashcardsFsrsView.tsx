'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, RotateCcw, RotateCw, Trash2 } from 'lucide-react';
import { Alert, Badge, Button, Card, Input, Select, Textarea, ToneTab } from '@/components/ui';
import { RichPedagogicalText } from '@/components/ui/RichPedagogicalText';
import { WiseOwlMascot } from '@/components/wise/WiseOwlMascot';
import { apiFetch, type UserSession } from '@/lib/api';

export interface FlashcardItem {
  id: string;
  course_id?: string;
  front_md: string;
  back_md: string;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  due_at: string;
}

export interface FlashcardsFsrsViewProps {
  session: UserSession;
  cards: FlashcardItem[];
  courses?: Array<{ id: string; title: string }>;
  onReviewed?: (cardId: string, updated: Partial<FlashcardItem>) => void;
  onCardCreated?: (card: FlashcardItem) => void;
  onCardDeleted?: (cardId: string) => void;
}

const RATINGS = [
  { rating: 1, label: 'À revoir', variant: 'danger' as const },
  { rating: 2, label: 'Difficile', variant: 'outline' as const },
  { rating: 3, label: 'Bien', variant: 'secondary' as const },
  { rating: 4, label: 'Facile', variant: 'success' as const },
];

const EMPTY_COURSES: Array<{ id: string; title: string }> = [];

export function FlashcardsFsrsView({
  session,
  cards,
  courses = EMPTY_COURSES,
  onReviewed,
  onCardCreated,
  onCardDeleted,
}: FlashcardsFsrsViewProps) {
  const [deckFilter, setDeckFilter] = useState<'all' | 'goldlist'>('all');
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [newCourseId, setNewCourseId] = useState(courses[0]?.id || '');
  const [frontInput, setFrontInput] = useState('');
  const [backInput, setBackInput] = useState('');
  const cardRef = useRef<HTMLDivElement | null>(null);

  const goldlistCards = useMemo(
    () => cards.filter((c) => c.lapses >= 2 || c.difficulty >= 7),
    [cards]
  );
  const activeCards = deckFilter === 'goldlist' ? goldlistCards : cards;

  useEffect(() => {
    if (!newCourseId && courses[0]?.id) {
      setNewCourseId(courses[0].id);
    }
  }, [courses, newCourseId]);

  useEffect(() => {
    if (index > activeCards.length) {
      setIndex(activeCards.length);
    }
  }, [activeCards.length, index]);

  const current = activeCards[index] ?? null;

  const handleSelectFilter = (nextFilter: 'all' | 'goldlist') => {
    setDeckFilter(nextFilter);
    setIndex(0);
    setRevealed(false);
    setError(null);
  };

  const submitRating = useCallback(
    async (rating: number) => {
      if (!current || busy) return;
      setBusy(true);
      setError(null);
      try {
        if (current.id.startsWith('demo-')) {
          onReviewed?.(current.id, { reps: current.reps + 1 });
        } else {
          const updated = await apiFetch<Partial<FlashcardItem>>(`/flashcards/${current.id}/review`, {
            method: 'POST',
            token: session.access_token,
            orgId: session.user.active_org_id,
            body: JSON.stringify({ rating }),
          });
          onReviewed?.(current.id, updated);
        }
        setRevealed(false);
        setIndex((i) => Math.min(activeCards.length, i + 1));
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Erreur lors de la révision FSRS-6.');
      } finally {
        setBusy(false);
      }
    },
    [activeCards.length, busy, current, onReviewed, session.access_token, session.user.active_org_id]
  );

  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCourseId = newCourseId || courses[0]?.id;
    if (!targetCourseId || !frontInput.trim() || !backInput.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await apiFetch<FlashcardItem>('/flashcards', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          course_id: targetCourseId,
          front_md: frontInput.trim(),
          back_md: backInput.trim(),
        }),
      });
      onCardCreated?.(created);
      setFrontInput('');
      setBackInput('');
      setShowCreate(false);
      setIndex(0);
      setRevealed(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de créer la carte FSRS-6.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCurrent = async () => {
    if (!current || current.id.startsWith('demo-') || busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/flashcards/${current.id}`, {
        method: 'DELETE',
        token: session.access_token,
        orgId: session.user.active_org_id,
      });
      onCardDeleted?.(current.id);
      setRevealed(false);
      setIndex((i) => Math.max(0, Math.min(i, Math.max(0, activeCards.length - 2))));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer la carte.');
    } finally {
      setBusy(false);
    }
  };

  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!current || showCreate) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.tagName === 'BUTTON' ||
        target.tagName === 'A' ||
        target.isContentEditable ||
        Boolean(target.closest('button, a, input, textarea, select, [contenteditable="true"]')))
    ) {
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      setRevealed((v) => !v);
    } else if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
      e.preventDefault();
      void submitRating(Number(e.key));
    }
  };

  const filterBar = (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtre des cartes FSRS-6">
        <ToneTab
          variant="pill"
          tone="lime"
          active={deckFilter === 'all'}
          aria-pressed={deckFilter === 'all'}
          onClick={() => handleSelectFilter('all')}
          badge={
            <Badge variant="neutral" className="tabular-nums">
              {cards.length}
            </Badge>
          }
        >
          Toutes
        </ToneTab>
        <ToneTab
          variant="pill"
          tone="yellow"
          active={deckFilter === 'goldlist'}
          aria-pressed={deckFilter === 'goldlist'}
          onClick={() => handleSelectFilter('goldlist')}
          badge={
            <Badge variant="warning" className="tabular-nums">
              {goldlistCards.length}
            </Badge>
          }
        >
          Distillation Goldlist (difficiles)
        </ToneTab>
      </div>
      <p className="text-[11px] text-[var(--wise-t3)]">
        Distillation Goldlist (J+14) : isole les cartes difficiles (≥ 2 oublis ou difficulté ≥ 7) pour une révision distillée à J+14.
      </p>
    </div>
  );

  const createForm =
    showCreate && courses.length > 0 ? (
      <form
        onSubmit={(e) => void handleCreateCard(e)}
        className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3.5 space-y-3"
      >
        <Select
          label="Cours associé"
          value={newCourseId}
          onChange={(e) => setNewCourseId(e.target.value)}
        >
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </Select>
        <Input
          label="Question (recto)"
          value={frontInput}
          onChange={(e) => setFrontInput(e.target.value)}
          placeholder="Ex. Quelle est la formule à l'équivalence ?"
          required
        />
        <Textarea
          label="Réponse attendue (verso)"
          rows={2}
          value={backInput}
          onChange={(e) => setBackInput(e.target.value)}
          placeholder="Ex. CA · VA = CB · VB,E"
          required
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={busy} className="min-h-[44px]">
            Enregistrer la carte
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowCreate(false)}
            className="min-h-[44px]"
          >
            Annuler
          </Button>
        </div>
      </form>
    ) : null;

  if (!current) {
    return (
      <Card className="space-y-4">
        {filterBar}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <WiseOwlMascot state="celebrating" size={48} interactive={false} />
            <div>
              <p className="text-sm font-semibold text-[var(--wise-t1)]">
                {activeCards.length > 0
                  ? 'Toutes les cartes FSRS-6 dues sont révisées.'
                  : deckFilter === 'goldlist'
                    ? 'Aucune carte difficile à distiller pour le moment.'
                    : 'Aucune carte FSRS-6 enregistrée pour le moment.'}
              </p>
              <p className="text-xs text-[var(--wise-t3)] tabular-nums">
                {activeCards.length > 0
                  ? `${activeCards.length} / ${activeCards.length} cartes complétées.`
                  : deckFilter === 'goldlist'
                    ? 'Les cartes avec ≥ 2 oublis (lapses) ou difficulté ≥ 7 seront distillées ici à J+14.'
                    : 'Créez votre première carte à partir d’un cours pour activer les rappels espacés.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {courses.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowCreate((v) => !v)}
                className="min-h-[44px]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Nouvelle carte FSRS
              </Button>
            )}
            {activeCards.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setIndex(0);
                  setRevealed(false);
                  setError(null);
                }}
                className="min-h-[44px]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Recommencer la série
              </Button>
            )}
          </div>
        </div>
        {error ? (
          <Alert variant="danger" className="text-xs">
            {error}
          </Alert>
        ) : null}
        {createForm}
      </Card>
    );
  }

  const progressPct =
    activeCards.length > 0 ? Math.round(((index + (revealed ? 0.5 : 0)) / activeCards.length) * 100) : 0;

  return (
    <Card className="space-y-4">
      {filterBar}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--wise-t1)] tabular-nums">
            Cartes FSRS-6 ({index + 1} / {activeCards.length})
          </h3>
          <p className="text-[11px] text-[var(--wise-t3)]">
            Raccourcis&nbsp;: <kbd className="font-mono">Espace</kbd> retourner · <kbd className="font-mono">1–4</kbd> noter
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {courses.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowCreate((v) => !v)}
              className="min-h-[44px]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Nouvelle carte FSRS
            </Button>
          )}
          {!current.id.startsWith('demo-') && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Supprimer cette carte"
              onClick={() => void handleDeleteCurrent()}
              disabled={busy}
              className="min-h-[44px] min-w-[44px]"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRevealed((v) => !v)}
            className="min-h-[44px]"
          >
            <RotateCw className="h-4 w-4" aria-hidden="true" />
            {revealed ? 'Masquer la réponse' : 'Afficher la réponse'}
          </Button>
        </div>
      </div>

      <div className="h-1.5 w-full rounded-full bg-[var(--wise-s2)] overflow-hidden" aria-hidden="true">
        <div
          className="h-full bg-[var(--wise-accent)] transition-all duration-200"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {error ? (
        <Alert variant="danger" className="text-xs">
          {error}
        </Alert>
      ) : null}

      {createForm}

      {/* Scoped keyboard-operable flashcard region (WCAG 2.1.4) */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={cardRef}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        role="region"
        aria-label="Carte FSRS-6 active — Espace pour retourner, 1 à 4 pour noter"
        onKeyDown={handleCardKeyDown}
        className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-4 space-y-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wise-accent-text)]"
      >
        <RichPedagogicalText content={current.front_md} />
        {revealed ? (
          <div className="border-t border-[var(--wise-b1)] pt-3">
            <p className="text-xs font-semibold text-[var(--wise-t3)] mb-1">Réponse attendue</p>
            <RichPedagogicalText content={current.back_md} />
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Évaluation FSRS-6">
        {RATINGS.map((item) => (
          <Button
            key={item.rating}
            type="button"
            variant={item.variant}
            disabled={busy}
            onClick={() => void submitRating(item.rating)}
            className="min-h-[44px]"
          >
            {item.rating}. {item.label}
          </Button>
        ))}
      </div>
    </Card>
  );
}
