'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button, Card } from '@/components/ui';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main
      id="main-content"
      className="min-h-screen flex items-center justify-center bg-surface text-ink p-4"
    >
      <Card padding="lg" className="w-full max-w-md space-y-4 text-center">
        <AlertTriangle className="h-10 w-10 text-red-700 dark:text-red-400 mx-auto" aria-hidden="true" />
        <h1 className="text-lg font-bold text-ink">Une erreur inattendue est survenue</h1>
        <p className="text-sm text-muted">
          {error?.message || "L'interface a rencontré un problème temporaire. Vous pouvez réessayer."}
        </p>
        <Button type="button" onClick={reset} className="w-full">
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Réessayer
        </Button>
      </Card>
    </main>
  );
}
