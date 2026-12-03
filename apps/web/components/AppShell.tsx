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
import {
  Alert,
  AmbientBackdrop,
  BlurIconSwap,
  Button,
  ElasticScrollArea,
  ToneTab,
  type WiseTone,
} from '@/components/ui';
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

  const navItems: {
    id: ActiveTab;
    label: string;
    shortLabel: string;
    group: 'study' | 'manage';
    tone: WiseTone;
    icon: React.ReactNode;
    visible: boolean;
  }[] = [
    { id: 'dashboard', label: 'Tableau de bord', shortLabel: 'Accueil', group: 'study', tone: 'sky', icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" />, visible: true },
    { id: 'library', label: 'Supports & OCR', shortLabel: 'Supports', group: 'study', tone: 'cream', icon: <BookOpen className="h-4 w-4" aria-hidden="true" />, visible: role !== 'guardian' },
    { id: 'tutor', label: 'Tuteur IA', shortLabel: 'Tuteur', group: 'study', tone: 'orange', icon: <MessageSquareText className="h-4 w-4" aria-hidden="true" />, visible: role !== 'guardian' },
    { id: 'assessments', label: 'Quiz & Diagnostic', shortLabel: 'Quiz', group: 'study', tone: 'yellow', icon: <GraduationCap className="h-4 w-4" aria-hidden="true" />, visible: role !== 'guardian' },
    { id: 'mastery', label: 'Progression & Révisions', shortLabel: 'Révisions', group: 'study', tone: 'lime', icon: <TrendingUp className="h-4 w-4" aria-hidden="true" />, visible: role !== 'guardian' },
    { id: 'appearance', label: 'Apparence & Profil', shortLabel: 'Profil', group: 'manage', tone: 'rose', icon: <Palette className="h-4 w-4" aria-hidden="true" />, visible: true },
    { id: 'teacher', label: 'Espace Enseignant', shortLabel: 'Enseignant', group: 'manage', tone: 'violet', icon: <Users className="h-4 w-4" aria-hidden="true" />, visible: role === 'teacher' || role === 'admin' },
    { id: 'parent', label: 'Consentement Parent', shortLabel: 'Parent', group: 'manage', tone: 'sky', icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />, visible: role === 'guardian' || role === 'admin' || session.user.requires_guardian_consent },
    { id: 'admin', label: 'Administration', shortLabel: 'Admin', group: 'manage', tone: 'mono', icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />, visible: role === 'admin' },
  ];

  const studyNavItems = navItems.filter((item) => item.visible && item.group === 'study');
  const manageNavItems = navItems.filter((item) => item.visible && item.group === 'manage');
  const mobileDockItems =
    role === 'guardian'
      ? navItems.filter((item) => item.visible && (item.id === 'parent' || item.id === 'appearance')).slice(0, 5)
      : studyNavItems.slice(0, 5);

  const handleSelect = (tab: ActiveTab) => {
    onSelectTab(tab);
    setMobileOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[var(--wise-s0)] text-[var(--wise-t1)]">
      {/* Mobile Header (Glassmorphism 2.0 — 1 surface floutée max par viewport) */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-[var(--wise-b2)] wise-liquid-glass rounded-none px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <WiseOwlMascot state="idle" size={32} interactive={false} />
          <div>
            <p className="text-sm font-bold text-[var(--wise-t1)] leading-tight">WISE</p>
            <p className="text-xs text-[var(--wise-t3)]">v2.5 · {ROLE_LABELS[role] || role}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {onOpenCommandPalette ? (
            <Button
              variant="ghost"
              size="icon"
              motionFreq="high"
              onClick={onOpenCommandPalette}
              aria-label="Ouvrir la palette de commandes (Ctrl+K)"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            motionFreq="high"
            onClick={toggleTheme}
            aria-label={isDark ? 'Activer le thème clair' : 'Activer le thème sombre'}
            aria-pressed={isDark}
          >
            <BlurIconSwap
              activeKey={isDark ? 'sun' : 'moon'}
              items={{
                sun: <Sun className="h-4 w-4" aria-hidden="true" />,
                moon: <Moon className="h-4 w-4" aria-hidden="true" />,
              }}
            />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            motionFreq="high"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label={mobileOpen ? 'Fermer le menu de navigation' : 'Ouvrir le menu de navigation'}
            aria-expanded={mobileOpen}
          >
            <BlurIconSwap
              activeKey={mobileOpen ? 'close' : 'menu'}
              items={{
                close: <X className="h-5 w-5" aria-hidden="true" />,
                menu: <Menu className="h-5 w-5" aria-hidden="true" />,
              }}
            />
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
            motionFreq="high"
            onClick={toggleTheme}
            title={isDark ? 'Thème clair' : 'Thème sombre'}
            aria-label={isDark ? 'Activer le thème clair' : 'Activer le thème sombre'}
            aria-pressed={isDark}
          >
            <BlurIconSwap
              activeKey={isDark ? 'sun' : 'moon'}
              items={{
                sun: <Sun className="h-4 w-4" aria-hidden="true" />,
                moon: <Moon className="h-4 w-4" aria-hidden="true" />,
              }}
            />
          </Button>
        </div>

        <nav className="flex-1 overflow-y-auto wise-win11-scroll px-3 py-4 space-y-4" aria-label="Navigation principale">
          {onOpenCommandPalette ? (
            <button
              type="button"
              data-motion-freq="high"
              onClick={onOpenCommandPalette}
              className="w-full min-h-[44px] flex items-center justify-between gap-2 rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] px-3 py-2 text-xs font-medium text-[var(--wise-t2)] hover:border-[var(--wise-accent)] hover:text-[var(--wise-t1)] transition-colors"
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

          {studyNavItems.length > 0 ? (
            <div className="space-y-1">
              <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--wise-t3)]">
                Étude
              </p>
              {studyNavItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <ToneTab
                    key={item.id}
                    variant="sidebar"
                    tone={item.tone}
                    active={active}
                    icon={item.icon}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => handleSelect(item.id)}
                  >
                    {item.label}
                  </ToneTab>
                );
              })}
            </div>
          ) : null}

          {manageNavItems.length > 0 ? (
            <div className="space-y-1.5 pt-2.5 border-t border-[var(--wise-b1)]">
              <p className="wise-eyebrow px-3 text-[var(--wise-t3)]">
                Profil &amp; Pilotage
              </p>
              {manageNavItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <ToneTab
                    key={item.id}
                    variant="sidebar"
                    tone={item.tone}
                    active={active}
                    icon={item.icon}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => handleSelect(item.id)}
                  >
                    {item.label}
                  </ToneTab>
                );
              })}
            </div>
          ) : null}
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
              motionFreq="high"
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

      {/* Main Content with Ambient Backdrop & Windows 11 Fluent Elastic Scroll */}
      <main id="main-content" className="relative overflow-hidden flex-1 lg:pl-64 flex flex-col min-w-0">
        <AmbientBackdrop variant="dot-grid" />
        <ElasticScrollArea className="relative z-10 flex-1 min-h-screen" showScrollProgress>
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-8 space-y-5">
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
        </ElasticScrollArea>
      </main>

      {/* Mobile Bottom Navigation Bar (Fitts + Hick : 5 onglets max + indicateur actif 4px en haut) */}
      <nav
        aria-label="Navigation rapide mobile"
        data-testid="mobile-bottom-nav"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--wise-b2)] bg-[var(--wise-s1)]/95 shadow-[var(--wise-shadow-2)] px-2 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="flex items-stretch justify-around gap-1 max-w-lg mx-auto">
          {mobileDockItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <ToneTab
                key={`dock-${item.id}`}
                variant="dock"
                tone={item.tone}
                active={active}
                icon={item.icon}
                aria-current={active ? 'page' : undefined}
                aria-label={`Aller à ${item.shortLabel}`}
                onClick={() => handleSelect(item.id)}
              >
                {item.shortLabel}
              </ToneTab>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
