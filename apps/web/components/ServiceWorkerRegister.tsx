'use client';

import { useEffect } from 'react';

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      process.env.NODE_ENV !== 'production' ||
      typeof (globalThis as Record<string, unknown>).vitest !== 'undefined'
    ) {
      return;
    }
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore registration failures in restricted browser contexts
    });
  }, []);

  return null;
}
