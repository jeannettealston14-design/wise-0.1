'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RotateCcw, RotateCw } from 'lucide-react';
import { Alert, Button, Card } from '@/components/ui';
import { RichPedagogicalText } from '@/components/ui/RichPedagogicalText';
import { WiseOwlMascot } from '@/components/wise/WiseOwlMascot';
import { apiFetch, type UserSession } from '@/lib/api';

export interface FlashcardItem {
  id: string;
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
  onReviewed?: (cardId: string, updated: Partial<FlashcardItem>) => void;
}

const RATINGS = [
  { rating: 1, label: 'À revoir', variant: 'danger' as const },
  { rating: 2, label: 'Difficile', variant: 'outline' as const },
  { rating: 3, label: 'Bien', variant: 'secondary' as const },
  { rating: 4, label: 'Facile', variant: 'success' as const },
];

export function FlashcardsFsrsView({ session, cards, onReviewed }: FlashcardsFsrsViewProps) {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const current = cards[index] ?? null;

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
        setIndex((i) => Math.min(cards.length, i + 1));
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Erreur lors de la révision FSRS-6.');
      } finally {
        setBusy(false);
      }
    },
    [busy, cards.length, current, onReviewed, session.access_token, session.user.active_org_id]
  );

  useEffect(() => {
    if (!current) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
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
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [current, submitRating]);

  if (!current) {
    return (
      <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <WiseOwlMascot state="celebrating" size={48} interactive={false} />
          <div>
            <p className="text-sm font-semibold text-[var(--wise-t1)]">
              Toutes les cartes FSRS-6 dues sont révisées.
            </p>
            <p className="text-xs text-[var(--wise-t3)] tabular-nums">
              {cards.length} / {cards.length} cartes complétées.
            </p>
          </div>
        </div>
        {cards.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setIndex(0);
              setRevealed(false);
              setError(null);
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Recommencer la série
          </Button>
        )}
      </Card>
    );
  }

  const progressPct = cards.length > 0 ? Math.round(((index + (revealed ? 0.5 : 0)) / cards.length) * 100) : 0;

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--wise-t1)] tabular-nums">
            Cartes FSRS-6 ({index + 1} / {cards.length})
          </h3>
          <p className="text-[11px] text-[var(--wise-t3)]">
            Raccourcis&nbsp;: <kbd className="font-mono">Espace</kbd> retourner · <kbd className="font-mono">1–4</kbd> noter
          </p>
        </div>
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

      <div className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-4 space-y-3">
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
