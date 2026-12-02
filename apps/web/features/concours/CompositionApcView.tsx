'use client';

import React from 'react';
import { ClipboardCheck, ShieldAlert } from 'lucide-react';
import { Alert, Badge, Card } from '@/components/ui';

export interface ApcCriteriaScores {
  pertinence: number;
  correction: number;
  coherence: number;
  perfectionnement: number;
}

export interface CompositionApcViewProps {
  criteria: ApcCriteriaScores;
  totalOver20: number;
  lowOcrConfidence?: boolean;
}

const CRITERION_LABELS: Array<{ key: keyof ApcCriteriaScores; label: string }> = [
  { key: 'pertinence', label: '1. Pertinence de la production' },
  { key: 'correction', label: '2. Correction de l’utilisation des outils' },
  { key: 'coherence', label: '3. Cohérence du raisonnement' },
  { key: 'perfectionnement', label: '4. Critère de perfectionnement' },
];

export function CompositionApcView({
  criteria,
  totalOver20,
  lowOcrConfidence = false,
}: CompositionApcViewProps) {
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-emerald-500" aria-hidden="true" />
          <h3 className="text-sm font-bold text-ink">Grille officielle APC (4 critères · /20)</h3>
        </div>
        <Badge variant="warning">Correction indicative — révision humaine recommandée</Badge>
      </div>

      {lowOcrConfidence ? (
        <Alert variant="warning" className="text-xs">
          <ShieldAlert className="h-4 w-4 inline mr-1" aria-hidden="true" />
          Confiance OCR faible détectée (&lt; 0,70) : vérification manuelle par l&apos;enseignant requise.
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {CRITERION_LABELS.map((item) => (
          <div key={item.key} className="rounded-xl border border-subtle bg-surface p-3">
            <p className="text-xs font-semibold text-ink">{item.label}</p>
            <p className="text-base font-bold text-brand-700 dark:text-sky-300 mt-1">
              {criteria[item.key].toFixed(2)} / 5
            </p>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between rounded-xl border border-subtle bg-surface px-4 py-3">
        <span className="text-xs font-semibold text-muted">Note indicative globale (APC)</span>
        <span className="text-lg font-bold text-ink">{totalOver20.toFixed(2)} / 20</span>
      </div>
    </Card>
  );
}
