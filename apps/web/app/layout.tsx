import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister';

export const metadata: Metadata = {
  title: 'WISE — Agent Pédagogique Multimodal',
  description:
    'Tuteur pédagogique ancré dans vos supports de cours versionnés, citations SourceBlock vérifiables et maîtrise mesurée.',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: '#081028',
  width: 'device-width',
  initialScale: 1,
};

const THEME_INIT_SCRIPT = `(function(){try{var d=document.documentElement;var t=localStorage.getItem('apm_theme');var dark=t!=='light';d.classList.toggle('dark',dark);d.dataset.theme=dark?'dark':'light';d.dataset.accent=localStorage.getItem('wise_accent')||'ocean';d.dataset.textScale=localStorage.getItem('wise_text_scale')||'md';d.dataset.uiStyle=localStorage.getItem('wise_ui_style')||'rounded';}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-[var(--wise-s0)] text-[var(--wise-t1)]">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded-lg focus:bg-[var(--wise-accent)] focus:px-4 focus:py-2 focus:text-[var(--wise-on-accent)]"
        >
          Aller au contenu principal
        </a>
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
