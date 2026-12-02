import React from 'react';
import Link from 'next/link';
import { BookOpenCheck } from 'lucide-react';

export default function NotFound() {
  return (
    <main
      id="main-content"
      className="min-h-screen flex items-center justify-center bg-surface text-ink p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-subtle bg-elevated p-6 text-center space-y-4 shadow-sm">
        <BookOpenCheck className="h-10 w-10 text-brand-600 dark:text-indigo-400 mx-auto" aria-hidden="true" />
        <h1 className="text-xl font-bold text-ink">Page introuvable (404)</h1>
        <p className="text-sm text-muted">
          La ressource ou la page demandée n&apos;existe pas ou a été déplacée.
        </p>
        <Link
          href="/"
          className="inline-flex items-center justify-center rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 transition-colors"
        >
          Retour à l&apos;accueil
        </Link>
      </div>
    </main>
  );
}
