'use client';

import React, { useState } from 'react';
import {
  BookOpen,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  ShieldCheck,
  TrendingUp,
  Users,
  X,
  AlertTriangle,
} from 'lucide-react';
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

export function AppShell({
  session,
  activeTab,
  onSelectTab,
  onLogout,
  llmSimulated,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const role = session.user.platform_role;

  const navItems: { id: ActiveTab; label: string; icon: React.ReactNode; visible: boolean }[] = [
    { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="h-4 w-4" />, visible: true },
    { id: 'library', label: 'Supports & OCR', icon: <BookOpen className="h-4 w-4" />, visible: role !== 'guardian' },
    { id: 'tutor', label: 'Tuteur IA', icon: <MessageSquareText className="h-4 w-4" />, visible: role !== 'guardian' },
    { id: 'assessments', label: 'Quiz & Diagnostic', icon: <GraduationCap className="h-4 w-4" />, visible: role !== 'guardian' },
    { id: 'mastery', label: 'Progression & Révisions', icon: <TrendingUp className="h-4 w-4" />, visible: role !== 'guardian' },
    { id: 'teacher', label: 'Espace Enseignant', icon: <Users className="h-4 w-4" />, visible: role === 'teacher' || role === 'admin' },
    { id: 'parent', label: 'Consentement Parent', icon: <ShieldCheck className="h-4 w-4" />, visible: role === 'guardian' || role === 'admin' || session.user.requires_guardian_consent },
    { id: 'admin', label: 'Administration', icon: <ShieldCheck className="h-4 w-4" />, visible: role === 'admin' },
  ];

  const handleSelect = (tab: ActiveTab) => {
    onSelectTab(tab);
    setMobileOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-surface">
      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-lg bg-brand-600 text-white flex items-center justify-center font-bold text-sm">
            AP
          </div>
          <div>
            <p className="text-sm font-semibold text-ink leading-tight">Agent Pédagogique</p>
            <p className="text-xs text-slate-500">v2.0 · {ROLE_LABELS[role] || role}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label="Ouvrir le menu de navigation"
          className="rounded-lg p-2 text-slate-700 hover:bg-slate-100"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>

      {/* Sidebar */}
      <aside
        className={`${
          mobileOpen ? 'block' : 'hidden'
        } lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white z-20`}
      >
        <div className="hidden lg:flex items-center gap-3 px-5 py-5 border-b border-slate-100">
          <div className="h-9 w-9 rounded-xl bg-brand-600 text-white flex items-center justify-center font-bold">
            AP
          </div>
          <div>
            <h1 className="text-sm font-bold text-ink">Agent Pédagogique</h1>
            <p className="text-xs text-slate-500">MVP v2.0 · Preuves & Maîtrise</p>
          </div>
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
                  className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-brand-50 text-brand-700'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-ink'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="border-t border-slate-100 p-4 space-y-3">
          {llmSimulated && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-800">
              Mode fournisseur IA simulé actif (<code className="font-mono">mock-pedagogical-v2</code>).
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink truncate">{session.user.display_name}</p>
              <p className="text-xs text-slate-500 truncate">{ROLE_LABELS[role] || role}</p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Se déconnecter"
              aria-label="Se déconnecter"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-red-600"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main id="main-content" className="flex-1 lg:pl-64">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-5">
          {!session.user.email_verified && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex items-start gap-3 text-sm text-amber-900">
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>Adresse e-mail non vérifiée :</strong> certaines actions (publication, adhésion à un cours partagé) restent bloquées jusqu&apos;à confirmation (F-001).
              </div>
            </div>
          )}
          {session.user.requires_guardian_consent && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3.5 flex items-start gap-3 text-sm text-indigo-900">
              <ShieldCheck className="h-5 w-5 text-indigo-600 shrink-0 mt-0.5" />
              <div>
                <strong>Protection mineur (F-017) :</strong> l&apos;accès au tuteur IA requiert un consentement parental actif et vérifié dans l&apos;onglet <em>Consentement Parent</em>.
              </div>
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
