import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister';

export const metadata: Metadata = {
  title: 'Agent Pédagogique Multimodal v2.0',
  description:
    'Tuteur pédagogique ancré dans vos supports de cours versionnés, citations SourceBlock vérifiables et maîtrise mesurée.',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: '#3730a3',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body className="min-h-screen bg-surface text-ink">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-brand-600 focus:px-4 focus:py-2 focus:text-white"
        >
          Aller au contenu principal
        </a>
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
