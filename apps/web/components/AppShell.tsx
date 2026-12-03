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
  Palette,
  Search,
  ShieldCheck,
  Sun,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { Alert, Button } from '@/components/ui';
import { StudyTimerChip } from '@/components/wise/StudyTimerChip';
import { WiseOwlMascot } from '@/components/wise/WiseOwlMascot';
import type { UserSession } from '@/lib/api';
import {
  applyAppearanceDom,
  loadAppearance,
  saveAppearance,
  toggleThemeCircularReveal,
  type WiseAppearanceState,
} from '@/lib/wiseAppearance';

export type ActiveTab =
  | 'dashboard'
  | 'library'
  | 'tutor'
  | 'assessments'
  | 'mastery'
  | 'appearance'
  | 'teacher'
  | 'parent'
  | 'admin';

interface AppShellProps {
  session: UserSession;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onLogout: () => void;
  onOpenCommandPalette?: () => void;
  llmSimulated?: boolean;
  children: React.ReactNode;
}

const ROLE_LABELS: Record<string, string> = {
  learner: 'Apprenant',
  teacher: 'Enseignant',
  guardian: 'Parent / Responsable',
  admin: 'Administrateur',
};

export function AppShell({
  session,
  activeTab,
  onSelectTab,
  onLogout,
  onOpenCommandPalette,
  llmSimulated,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [appearance, setAppearance] = useState<WiseAppearanceState>({
    theme: 'light',
    accent: 'ocean',
    textScale: 'md',
    uiStyle: 'rounded',
  });
  const role = session.user.platform_role;

  useEffect(() => {
    const sync = () => {
      const loaded = loadAppearance();
      setAppearance(loaded);
      applyAppearanceDom(loaded);
    };
    sync();
    window.addEventListener('wise-appearance-change', sync);
    return () => window.removeEventListener('wise-appearance-change', sync);
  }, []);

  const isDark = appearance.theme === 'dark';

  const toggleTheme = (e: React.MouseEvent<HTMLButtonElement>) => {
    const nextTheme = isDark ? 'light' : 'dark';
    const current = loadAppearance();
    const nextState: WiseAppearanceState = { ...current, theme: nextTheme };
    setAppearance(nextState);
    void toggleThemeCircularReveal(
      nextTheme,
      () => saveAppearance(nextState),
      { x: e.clientX || undefined, y: e.clientY || undefined }
    );
  };

  const navItems: { id: ActiveTab; label: string; icon: React.ReactNode; visible: boolean }[] = [
    { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" />, visible: true },
    { id: 'library', label: 'Supports & OCR', icon: <BookOpen className="h-4 w-4" aria-hidden="true" />, visible: role !== 'guardian' },
    { id: 'tutor', label: 'Tuteur IA', icon: <MessageSquareText className="h-4 w-4" aria-hidden="true" />, visible: role !== 'guardian' },
    { id: 'assessments', label: 'Quiz & Diagnostic', icon: <GraduationCap className="h-4 w-4" aria-hidden="true" />, visible: role !== 'guardian' },
    { id: 'mastery', label: 'Progression & Révisions', icon: <TrendingUp className="h-4 w-4" aria-hidden="true" />, visible: role !== 'guardian' },
    { id: 'appearance', label: 'Apparence & Profil', icon: <Palette className="h-4 w-4" aria-hidden="true" />, visible: true },
    { id: 'teacher', label: 'Espace Enseignant', icon: <Users className="h-4 w-4" aria-hidden="true" />, visible: role === 'teacher' || role === 'admin' },
    { id: 'parent', label: 'Consentement Parent', icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />, visible: role === 'guardian' || role === 'admin' || session.user.requires_guardian_consent },
    { id: 'admin', label: 'Administration', icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />, visible: role === 'admin' },
  ];

  const handleSelect = (tab: ActiveTab) => {
    onSelectTab(tab);
    setMobileOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[var(--wise-s0)] text-[var(--wise-t1)]">
      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-[var(--wise-b1)] bg-[var(--wise-s1)] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <WiseOwlMascot state="idle" size={32} interactive={false} />
          <div>
            <p className="text-sm font-bold text-[var(--wise-t1)] leading-tight">WISE</p>
            <p className="text-xs text-[var(--wise-t3)]">v2.2 · {ROLE_LABELS[role] || role}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {onOpenCommandPalette ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={onOpenCommandPalette}
              aria-label="Ouvrir la palette de commandes (Ctrl+K)"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : null}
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
        } lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[var(--wise-b1)] bg-[var(--wise-s1)] z-20`}
      >
        <div className="hidden lg:flex items-center justify-between gap-2 px-4 py-4 border-b border-[var(--wise-b1)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <WiseOwlMascot state="idle" size={34} interactive={false} />
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--wise-t1)] truncate">WISE</p>
              <p className="text-xs text-[var(--wise-t3)] truncate">Preuves &amp; Maîtrise</p>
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
          {onOpenCommandPalette ? (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="w-full min-h-[40px] mb-2 flex items-center justify-between gap-2 rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] px-3 py-1.5 text-xs font-medium text-[var(--wise-t2)] hover:border-[var(--wise-accent)] hover:text-[var(--wise-t1)] transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Search className="h-3.5 w-3.5 text-[var(--wise-accent-text)]" aria-hidden="true" />
                Rechercher…
              </span>
              <kbd className="rounded bg-[var(--wise-s1)] border border-[var(--wise-b1)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--wise-t3)]">
                Ctrl+K
              </kbd>
            </button>
          ) : null}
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
                  className={`w-full min-h-[42px] flex items-center gap-3 rounded-[var(--wise-r-control)] px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[var(--wise-accent-subtle)] text-[var(--wise-accent-text)] border border-[var(--wise-b2)]'
                      : 'text-[var(--wise-t2)] hover:bg-[var(--wise-s2)] hover:text-[var(--wise-t1)]'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="border-t border-[var(--wise-b1)] p-4 space-y-3">
          {role !== 'guardian' ? <StudyTimerChip /> : null}
          {llmSimulated && (
            <Alert variant="warning" className="p-2.5 text-xs">
              Mode fournisseur IA simulé actif (<code className="font-mono">mock-pedagogical-v2</code>).
            </Alert>
          )}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--wise-t1)] truncate">{session.user.display_name}</p>
              <p className="text-xs text-[var(--wise-t3)] truncate">{ROLE_LABELS[role] || role}</p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={onLogout}
              title="Se déconnecter"
              aria-label="Se déconnecter"
              className="hover:text-[var(--wise-danger)]"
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
              icon={<AlertTriangle className="h-5 w-5" />}
            >
              <strong>Adresse e-mail non vérifiée :</strong> certaines actions (publication, adhésion à un cours partagé) restent bloquées jusqu&apos;à confirmation (F-001).
            </Alert>
          )}
          {session.user.requires_guardian_consent && (
            <Alert
              variant="info"
              icon={<ShieldCheck className="h-5 w-5" />}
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
