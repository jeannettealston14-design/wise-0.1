'use client';

import React, { useState } from 'react';
import { RotateCw } from 'lucide-react';
import { Alert, Button, Card } from '@/components/ui';
import { RichPedagogicalText } from '@/components/ui/RichPedagogicalText';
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

  const submitRating = async (rating: number) => {
    if (!current || busy) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await apiFetch<Partial<FlashcardItem>>(`/flashcards/${current.id}/review`, {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({ rating }),
      });
      onReviewed?.(current.id, updated);
      setRevealed(false);
      setIndex((i) => Math.min(cards.length, i + 1));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la révision FSRS-6.');
    } finally {
      setBusy(false);
    }
  };

  if (!current) {
    return (
      <Card>
        <p className="text-sm font-semibold text-ink">Toutes les cartes FSRS-6 dues sont révisées.</p>
      </Card>
    );
  }

  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-ink">
          Cartes FSRS-6 ({index + 1} / {cards.length})
        </h3>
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

      {error ? (
        <Alert variant="danger" className="text-xs">
          {error}
        </Alert>
      ) : null}

      <div className="rounded-xl border border-subtle bg-surface p-4 space-y-3">
        <RichPedagogicalText content={current.front_md} />
        {revealed ? (
          <div className="border-t border-subtle pt-3">
            <p className="text-xs font-semibold text-muted mb-1">Réponse attendue</p>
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
