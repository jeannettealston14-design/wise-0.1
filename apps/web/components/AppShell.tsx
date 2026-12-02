'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  ShieldCheck,
  Sun,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { Alert, Button } from '@/components/ui';
import type { UserSession } from '@/lib/api';

export type ActiveTab =
  | 'dashboard'
  | 'library'
  | 'tutor'
  | 'assessments'
  | 'mastery'
  | 'teacher'
  | 'parent'
  | 'admin';

interface AppShellProps {
  session: UserSession;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onLogout: () => void;
  llmSimulated?: boolean;
  children: React.ReactNode;
}

const ROLE_LABELS: Record<string, string> = {
  learner: 'Apprenant',
  teacher: 'Enseignant',
  guardian: 'Parent / Responsable',
  admin: 'Administrateur',
};

const THEME_STORAGE_KEY = 'apm_theme';

export function AppShell({
  session,
  activeTab,
  onSelectTab,
  onLogout,
  llmSimulated,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const role = session.user.platform_role;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      const prefersDark =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const dark = saved === 'dark' || (!saved && prefersDark);
      setIsDark(dark);
      document.documentElement.classList.toggle('dark', dark);
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', next);
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light');
    } catch {
      // Ignore storage access restrictions
    }
  };

  const navItems: { id: ActiveTab; label: string; icon: React.ReactNode; visible: boolean }[] = [
    { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" />, visible: true },
    { id: 'library', label: 'Supports & OCR', icon: <BookOpen className="h-4 w-4" aria-hidden="true" />, visible: role !== 'guardian' },
    { id: 'tutor', label: 'Tuteur IA', icon: <MessageSquareText className="h-4 w-4" aria-hidden="true" />, visible: role !== 'guardian' },
    { id: 'assessments', label: 'Quiz & Diagnostic', icon: <GraduationCap className="h-4 w-4" aria-hidden="true" />, visible: role !== 'guardian' },
    { id: 'mastery', label: 'Progression & Révisions', icon: <TrendingUp className="h-4 w-4" aria-hidden="true" />, visible: role !== 'guardian' },
    { id: 'teacher', label: 'Espace Enseignant', icon: <Users className="h-4 w-4" aria-hidden="true" />, visible: role === 'teacher' || role === 'admin' },
    { id: 'parent', label: 'Consentement Parent', icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />, visible: role === 'guardian' || role === 'admin' || session.user.requires_guardian_consent },
    { id: 'admin', label: 'Administration', icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />, visible: role === 'admin' },
  ];

  const handleSelect = (tab: ActiveTab) => {
    onSelectTab(tab);
    setMobileOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-surface text-ink">
      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-subtle bg-elevated px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-lg bg-brand-600 text-white flex items-center justify-center font-bold text-sm">
            AP
          </div>
          <div>
            <p className="text-sm font-semibold text-ink leading-tight">Agent Pédagogique</p>
            <p className="text-xs text-muted">v2.0 · {ROLE_LABELS[role] || role}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label={isDark ? 'Activer le thème clair' : 'Activer le thème sombre'}
            aria-pressed={isDark}
          >
            {isDark ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label={mobileOpen ? 'Fermer le menu de navigation' : 'Ouvrir le menu de navigation'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </Button>
        </div>
      </header>

      {/* Sidebar */}
      <aside
        className={`${
          mobileOpen ? 'block' : 'hidden'
        } lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-subtle bg-elevated z-20`}
      >
        <div className="hidden lg:flex items-center justify-between gap-2 px-5 py-5 border-b border-subtle">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 shrink-0 rounded-xl bg-brand-600 text-white flex items-center justify-center font-bold">
              AP
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-ink truncate">Agent Pédagogique</h1>
              <p className="text-xs text-muted truncate">MVP v2.0 · Preuves &amp; Maîtrise</p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            title={isDark ? 'Thème clair' : 'Thème sombre'}
            aria-label={isDark ? 'Activer le thème clair' : 'Activer le thème sombre'}
            aria-pressed={isDark}
          >
            {isDark ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
          </Button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1" aria-label="Navigation principale">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-brand-50 text-brand-700 dark:bg-indigo-950/70 dark:text-indigo-200'
                      : 'text-muted hover:bg-slate-100 hover:text-ink dark:hover:bg-slate-800'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="border-t border-subtle p-4 space-y-3">
          {llmSimulated && (
            <Alert variant="warning" className="p-2.5 text-xs">
              Mode fournisseur IA simulé actif (<code className="font-mono">mock-pedagogical-v2</code>).
            </Alert>
          )}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink truncate">{session.user.display_name}</p>
              <p className="text-xs text-muted truncate">{ROLE_LABELS[role] || role}</p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={onLogout}
              title="Se déconnecter"
              aria-label="Se déconnecter"
              className="hover:text-red-700 dark:hover:text-red-400"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main id="main-content" className="flex-1 lg:pl-64">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-5">
          {!session.user.email_verified && (
            <Alert
              variant="warning"
              icon={<AlertTriangle className="h-5 w-5 text-amber-700 dark:text-amber-300" />}
            >
              <strong>Adresse e-mail non vérifiée :</strong> certaines actions (publication, adhésion à un cours partagé) restent bloquées jusqu&apos;à confirmation (F-001).
            </Alert>
          )}
          {session.user.requires_guardian_consent && (
            <Alert
              variant="info"
              icon={<ShieldCheck className="h-5 w-5 text-indigo-700 dark:text-indigo-300" />}
            >
              <strong>Protection mineur (F-017) :</strong> l&apos;accès au tuteur IA requiert un consentement parental actif et vérifié dans l&apos;onglet <em>Consentement Parent</em>.
            </Alert>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
