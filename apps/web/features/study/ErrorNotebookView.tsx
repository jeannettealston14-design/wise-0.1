'use client';

import React, { useState } from 'react';
import { AlertTriangle, Plus } from 'lucide-react';
import { Alert, Badge, Button, Card, Input } from '@/components/ui';
import { apiFetch, type UserSession } from '@/lib/api';

export interface LearnerErrorEntry {
  id: string;
  course_id: string;
  fingerprint: string;
  status: 'open' | 'resolved';
  error_summary: string;
  updated_at?: string | null;
}

export interface ErrorNotebookViewProps {
  session: UserSession;
  courseId: string;
  initialItems?: LearnerErrorEntry[];
}

export function ErrorNotebookView({ session, courseId, initialItems = [] }: ErrorNotebookViewProps) {
  const [items, setItems] = useState<LearnerErrorEntry[]>(initialItems);
  const [filter, setFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [summaryInput, setSummaryInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadErrors = async (nextStatus: 'open' | 'resolved' | 'all') => {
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
  };

  const addError = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = summaryInput.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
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

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-500" aria-hidden="true" />
          <h3 className="text-sm font-bold text-ink">Carnet d&apos;erreurs ciblées</h3>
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

      <form onSubmit={(e) => void addError(e)} className="flex flex-wrap gap-2">
        <Input
          aria-label="Nouvelle erreur à consigner"
          value={summaryInput}
          onChange={(e) => setSummaryInput(e.target.value)}
          placeholder="Ex. Confusion entre prophase I et II..."
          className="flex-1 min-w-[200px]"
        />
        <Button type="submit" disabled={busy} className="min-h-[44px]">
          <Plus className="h-4 w-4" aria-hidden="true" />
          Consigner
        </Button>
      </form>

      <ul className="space-y-2 list-none p-0 m-0">
        {items.length === 0 ? (
          <li className="text-xs text-muted">Aucune erreur enregistrée pour ce filtre.</li>
        ) : (
          items.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-3 py-2 text-xs"
            >
              <span className="text-ink">{item.error_summary}</span>
              <Badge variant={item.status === 'open' ? 'warning' : 'success'}>
                {item.status === 'open' ? 'Ouverte' : 'Résolue'}
              </Badge>
            </li>
          ))
        )}
      </ul>
    </Card>
  );
}
