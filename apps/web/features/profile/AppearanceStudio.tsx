'use client';

import React, { useEffect, useState } from 'react';
import { Check, Moon, Palette, Play, RotateCcw, Sparkles, Sun, UserCheck } from 'lucide-react';
import { Button, Card } from '@/components/ui';
import { OWL_STATE_LABELS, WiseOwlMascot, type OwlState } from '@/components/wise/WiseOwlMascot';
import { WiseSplashIntro } from '@/components/wise/WiseSplashIntro';
import type { UserSession } from '@/lib/api';
import {
  applyAppearanceDom,
  loadAppearance,
  saveAppearance,
  toggleThemeCircularReveal,
  type WiseAccent,
  type WiseAppearanceState,
  type WiseTextScale,
  type WiseUiStyle,
} from '@/lib/wiseAppearance';

interface AppearanceStudioProps {
  session: UserSession;
  courseCount: number;
  resourceCount: number;
  masteredCount: number;
  objectiveCount: number;
}

const ACCENT_OPTIONS: { id: WiseAccent; label: string; swatchClass: string }[] = [
  { id: 'ocean', label: 'Océan', swatchClass: 'bg-[var(--wise-swatch-ocean)]' },
  { id: 'violet', label: 'Violet', swatchClass: 'bg-[var(--wise-swatch-violet)]' },
  { id: 'mint', label: 'Menthe', swatchClass: 'bg-[var(--wise-swatch-mint)]' },
  { id: 'coral', label: 'Corail', swatchClass: 'bg-[var(--wise-swatch-coral)]' },
  { id: 'amber', label: 'Ambre', swatchClass: 'bg-[var(--wise-swatch-amber)]' },
];

const SCALE_OPTIONS: { id: WiseTextScale; label: string }[] = [
  { id: 'sm', label: 'Aa Petit' },
  { id: 'md', label: 'Aa Standard' },
  { id: 'lg', label: 'Aa Confort' },
  { id: 'xl', label: 'Aa Large' },
];

const STYLE_OPTIONS: { id: WiseUiStyle; label: string; radiusHint: string }[] = [
  { id: 'crisp', label: 'Crisp', radiusHint: '8px' },
  { id: 'soft', label: 'Soft', radiusHint: '16px' },
  { id: 'rounded', label: 'Rounded', radiusHint: '24px' },
];

const ROLE_LABELS: Record<string, string> = {
  learner: 'Apprenant',
  teacher: 'Enseignant',
  guardian: 'Parent / Responsable',
  admin: 'Administrateur',
};

const OWL_STATES = Object.keys(OWL_STATE_LABELS) as OwlState[];

export function AppearanceStudio({
  session,
  courseCount,
  resourceCount,
  masteredCount,
  objectiveCount,
}: AppearanceStudioProps) {
  const [saved, setSaved] = useState<WiseAppearanceState>(() => loadAppearance());
  const [draft, setDraft] = useState<WiseAppearanceState>(() => loadAppearance());
  const [owlState, setOwlState] = useState<OwlState>('idle');
  const [status, setStatus] = useState<string | null>(null);
  const [replayIntro, setReplayIntro] = useState<boolean>(false);

  useEffect(() => {
    const current = loadAppearance();
    setSaved(current);
    setDraft(current);
    applyAppearanceDom(current);
  }, []);

  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(null), 2200);
    return () => window.clearTimeout(timer);
  }, [status]);

  const updateDraft = (patch: Partial<WiseAppearanceState>, origin?: { x?: number; y?: number }) => {
    const next = { ...draft, ...patch };
    setStatus(null);
    setDraft(next);
    if (patch.theme && patch.theme !== draft.theme) {
      void toggleThemeCircularReveal(patch.theme, () => applyAppearanceDom(next), origin);
    } else {
      applyAppearanceDom(next);
    }
  };

  const diffCount =
    (draft.theme !== saved.theme ? 1 : 0) +
    (draft.accent !== saved.accent ? 1 : 0) +
    (draft.textScale !== saved.textScale ? 1 : 0) +
    (draft.uiStyle !== saved.uiStyle ? 1 : 0);

  const handleCancel = () => {
    setStatus(null);
    setDraft(saved);
    applyAppearanceDom(saved);
  };

  const handleApply = () => {
    saveAppearance(draft);
    setSaved(draft);
    setStatus('Apparence synchronisée avec vos préférences.');
  };

  return (
    <div className="space-y-6 pb-20 wise-fade-slide">
      {replayIntro ? (
        <WiseSplashIntro forceShow={replayIntro} onComplete={() => setReplayIntro(false)} />
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[var(--wise-t1)]">
            Apparence &amp; Profil WISE
          </h2>
          <p className="text-sm text-[var(--wise-t2)]">
            Testez les réglages en direct sur l&apos;aperçu avant d&apos;appliquer.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setReplayIntro(true)}
          className="min-h-[44px]"
        >
          <Play className="h-3.5 w-3.5 text-[var(--wise-accent-text)]" aria-hidden="true" />
          Rejouer l&apos;intro cinématique (4 s)
        </Button>
      </div>

      {/* Ce que WISE sait de toi */}
      <Card>
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-[var(--wise-r-control)] bg-[var(--wise-accent-subtle)] text-[var(--wise-accent-text)]">
            <UserCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="flex-1 space-y-3">
            <div>
              <h3 className="text-base font-semibold text-[var(--wise-t1)]">
                Ce que WISE sait de toi
              </h3>
              <p className="text-xs text-[var(--wise-t3)]">
                {session.user.display_name} · {ROLE_LABELS[session.user.platform_role] || session.user.platform_role} ·{' '}
                {session.user.email}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s2)] p-3">
                <p className="text-xs text-[var(--wise-t3)]">Cours actifs</p>
                <p className="text-lg font-bold text-[var(--wise-t1)] tabular-nums">{courseCount}</p>
              </div>
              <div className="rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s2)] p-3">
                <p className="text-xs text-[var(--wise-t3)]">Supports indexés</p>
                <p className="text-lg font-bold text-[var(--wise-t1)] tabular-nums">{resourceCount}</p>
              </div>
              <div className="rounded-[var(--wise-r-control)] border border-[var(--wise-b1)] bg-[var(--wise-s2)] p-3">
                <p className="text-xs text-[var(--wise-t3)]">Objectifs maîtrisés</p>
                <p className="text-lg font-bold text-[var(--wise-t1)] tabular-nums">
                  {masteredCount} / {objectiveCount}
                </p>
              </div>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Controls */}
        <Card className="lg:col-span-7 space-y-5">
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-[var(--wise-accent-text)]" aria-hidden="true" />
            <h3 className="text-base font-semibold text-[var(--wise-t1)]">Réglages d&apos;apparence</h3>
          </div>

          {/* Mode Clair / Sombre */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-[var(--wise-t2)]">Thème de surface</legend>
            <div className="grid grid-cols-2 gap-2.5">
              <Button
                type="button"
                variant={draft.theme === 'dark' ? 'primary' : 'outline'}
                aria-pressed={draft.theme === 'dark'}
                onClick={(e) =>
                  updateDraft({ theme: 'dark' }, { x: e.clientX || undefined, y: e.clientY || undefined })
                }
              >
                <Moon className="h-4 w-4" aria-hidden="true" />
                Sombre (Dark-First)
              </Button>
              <Button
                type="button"
                variant={draft.theme === 'light' ? 'primary' : 'outline'}
                aria-pressed={draft.theme === 'light'}
                onClick={(e) =>
                  updateDraft({ theme: 'light' }, { x: e.clientX || undefined, y: e.clientY || undefined })
                }
              >
                <Sun className="h-4 w-4" aria-hidden="true" />
                Clair académique
              </Button>
            </div>
          </fieldset>

          {/* 5 Accents */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-[var(--wise-t2)]">Accent actif (1 seul à la fois)</legend>
            <div className="flex flex-wrap gap-2">
              {ACCENT_OPTIONS.map((opt) => {
                const active = draft.accent === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateDraft({ accent: opt.id })}
                    className={`min-h-[44px] inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-[var(--wise-r-control)] border transition-colors ${
                      active
                        ? 'border-[var(--wise-accent)] bg-[var(--wise-accent-subtle)] text-[var(--wise-t1)]'
                        : 'border-[var(--wise-b2)] bg-[var(--wise-s2)] text-[var(--wise-t2)] hover:text-[var(--wise-t1)]'
                    }`}
                  >
                    <span className={`h-3 w-3 rounded-full ${opt.swatchClass}`} aria-hidden="true" />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Taille de texte Aa */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-[var(--wise-t2)]">Taille de lecture (Aa)</legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SCALE_OPTIONS.map((opt) => {
                const active = draft.textScale === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateDraft({ textScale: opt.id })}
                    className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-[var(--wise-r-control)] border transition-colors ${
                      active
                        ? 'border-[var(--wise-accent)] bg-[var(--wise-accent)] text-[var(--wise-on-accent)]'
                        : 'border-[var(--wise-b2)] bg-[var(--wise-s2)] text-[var(--wise-t2)] hover:text-[var(--wise-t1)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Style de coins */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-[var(--wise-t2)]">Rayons de bordure</legend>
            <div className="grid grid-cols-3 gap-2">
              {STYLE_OPTIONS.map((opt) => {
                const active = draft.uiStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateDraft({ uiStyle: opt.id })}
                    className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-[var(--wise-r-control)] border transition-colors ${
                      active
                        ? 'border-[var(--wise-accent)] bg-[var(--wise-accent)] text-[var(--wise-on-accent)]'
                        : 'border-[var(--wise-b2)] bg-[var(--wise-s2)] text-[var(--wise-t2)] hover:text-[var(--wise-t1)]'
                    }`}
                  >
                    {opt.label} ({opt.radiusHint})
                  </button>
                );
              })}
            </div>
          </fieldset>
        </Card>

        {/* Mini-aperçu en direct + 8 états du Hibou */}
        <Card className="lg:col-span-5 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--wise-t1)] flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[var(--wise-accent-text)]" aria-hidden="true" />
                Aperçu en direct
              </h3>
              <span className="text-xs font-medium text-[var(--wise-t3)]">
                Hibou&nbsp;: {OWL_STATE_LABELS[owlState]}
              </span>
            </div>

            <div className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b1)] bg-[var(--wise-s0)] p-4 space-y-3">
              <div className="flex items-center gap-3">
                <WiseOwlMascot state={owlState} size={52} />
                <div className="text-xs text-[var(--wise-t2)] max-w-[40ch]">
                  <p className="font-semibold text-[var(--wise-t1)]">Conversation WISE</p>
                  <p>Tu veux revoir la formule du titrage page 4 de ton cours&nbsp;?</p>
                </div>
              </div>
              <div className="flex justify-end">
                <div className="rounded-[var(--wise-r-control)] bg-[var(--wise-accent)] text-[var(--wise-on-accent)] px-3 py-2 text-xs font-medium max-w-[34ch]">
                  Oui, montre-moi l&apos;étape d&apos;équivalence.
                </div>
              </div>
              <div className="rounded-[var(--wise-r-control)] border border-[var(--wise-b2)] bg-[var(--wise-s1)] p-3 text-xs text-[var(--wise-t1)] max-w-[65ch]">
                À l&apos;équivalence&nbsp;: <span className="font-mono">CA · VA = CB · VB,E</span> (source vérifiée p.&nbsp;4).
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--wise-t2)]">Tester les 8 états du Hibou WISE</p>
            <div className="flex flex-wrap gap-1.5">
              {OWL_STATES.map((st) => (
                <button
                  key={st}
                  type="button"
                  aria-pressed={owlState === st}
                  onClick={() => setOwlState(st)}
                  className={`min-h-[36px] px-2.5 py-1 text-xs font-medium rounded-[var(--wise-r-control)] border transition-colors ${
                    owlState === st
                      ? 'border-[var(--wise-accent)] bg-[var(--wise-accent-subtle)] text-[var(--wise-accent-text)]'
                      : 'border-[var(--wise-b1)] bg-[var(--wise-s2)] text-[var(--wise-t2)] hover:text-[var(--wise-t1)]'
                  }`}
                >
                  {OWL_STATE_LABELS[st]}
                </button>
              ))}
            </div>
          </div>
        </Card>
      </div>

      {/* Barre flottante Annuler / Appliquer */}
      <div
        role="status"
        aria-live="polite"
        className="sticky bottom-4 z-20 wise-liquid-glass rounded-[var(--wise-r-outer)] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <p className="text-xs font-medium text-[var(--wise-t1)] tabular-nums">
          {diffCount === 0
            ? status ?? 'Apparence synchronisée avec vos préférences.'
            : `${diffCount} changement${diffCount > 1 ? 's' : ''} en aperçu non enregistré${diffCount > 1 ? 's' : ''}`}
        </p>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleCancel} disabled={diffCount === 0}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Annuler
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            confirmed={Boolean(status)}
            onClick={handleApply}
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            Appliquer
          </Button>
        </div>
      </div>
    </div>
  );
}
