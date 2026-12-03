'use client';

import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Brain,
  CalendarClock,
  FileSearch,
  GraduationCap,
  KeyRound,
  MessageSquareText,
  Palette,
  RotateCcw,
  Search,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type { ActiveTab } from '@/components/AppShell';
import {
  Alert,
  AmbientBackdrop,
  Badge,
  BentoTile,
  BlurText,
  Button,
  Card,
  Input,
  MaskReveal,
  ScrollReveal,
  SpotlightCard,
  ToneTab,
  type WiseTone,
} from '@/components/ui';
import { WiseOwlMascot } from '@/components/wise/WiseOwlMascot';
import type { MasteryObjective, UserSession } from '@/lib/api';
import { apiFetch } from '@/lib/api';
import type { BrainBriefPayload } from '@/hooks/useWorkspaceData';
import type { CourseItem, ResourceItem } from '@/features/LibraryAndViewer';

export interface DashboardWorkspaceProps {
  session: UserSession;
  courses: CourseItem[];
  resources: ResourceItem[];
  mastery: MasteryObjective[];
  brainBrief: BrainBriefPayload | null;
  loadingData: boolean;
  loadError: string | null;
  onSelectTab: (tab: ActiveTab) => void;
  onOpenCommandPalette: () => void;
  onRefresh: () => Promise<void>;
}

export function DashboardWorkspace({
  session,
  courses,
  resources,
  mastery,
  brainBrief,
  loadingData,
  loadError,
  onSelectTab,
  onOpenCommandPalette,
  onRefresh,
}: DashboardWorkspaceProps) {
  const [joinCode, setJoinCode] = useState('');
  const [joinMessage, setJoinMessage] = useState<{ text: string; variant: 'success' | 'danger' } | null>(
    null
  );
  const [bentoFilter, setBentoFilter] = useState<'all' | 'study' | 'eval' | 'tools'>('all');

  const isGuardian = session.user.platform_role === 'guardian';
  const masteredCount = mastery.filter((m) => m.mastery_state === 'mastered').length;

  const handleJoinCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    try {
      await apiFetch('/courses/join', {
        method: 'POST',
        token: session.access_token,
        body: JSON.stringify({ invite_code: joinCode.trim() }),
      });
      setJoinMessage({ text: 'Cours rejoint avec succès.', variant: 'success' });
      setJoinCode('');
      await onRefresh();
    } catch (err: unknown) {
      setJoinMessage({
        text: err instanceof Error ? err.message : 'Code invalide.',
        variant: 'danger',
      });
    }
  };

  if (isGuardian) {
    return (
      <Card className="space-y-4">
        <h1 className="text-lg font-bold text-[var(--wise-t1)] flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-[var(--wise-accent-text)]" aria-hidden="true" />
          Espace Responsable Légal
        </h1>
        <p className="text-sm text-[var(--wise-t2)]">
          Votre compte responsable est dédié à la gestion et au suivi du consentement parental (F-017).
        </p>
        <Button type="button" onClick={() => onSelectTab('parent')}>
          Ouvrir la gestion du consentement parental <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <MaskReveal delayMs={0}>
        <Card variant="focal" className="relative overflow-hidden wise-aura-top flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <AmbientBackdrop variant="aurora" />
          <div className="relative z-10 flex items-center gap-4">
            <WiseOwlMascot state={loadingData ? 'thinking' : 'idle'} size={58} />
            <div className="space-y-1">
              <p className="wise-eyebrow wise-shiny-text">
                Espace d&apos;apprentissage WISE
              </p>
              <BlurText
                as="h1"
                text={`Bonjour ${session.user.display_name}`}
                className="wise-display-title text-xl sm:text-2xl font-bold text-[var(--wise-t1)]"
              />
              <p className="text-sm text-[var(--wise-t2)] max-w-[54ch]">
                Reprenez vos supports versionnés, vérifiez votre compréhension et suivez votre maîtrise réelle.
              </p>
            </div>
          </div>
          <div className="relative z-10 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              motionFreq="high"
              onClick={onOpenCommandPalette}
              className="min-h-[44px]"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              Commandes (Ctrl+K)
            </Button>
            <Button
              type="button"
              variant="primary"
              motionFreq="medium"
              onClick={() => onSelectTab('tutor')}
              className="min-h-[48px] px-5"
            >
              Ouvrir le tuteur IA <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </Card>
      </MaskReveal>

      {loadError && (
        <Alert variant="danger" className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <span>{loadError}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void onRefresh()}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Réessayer
          </Button>
        </Alert>
      )}

      {/* Cognitive Brain Brief (live /brain/brief) */}
      {brainBrief ? (
        <ScrollReveal delayMs={50}>
          <SpotlightCard className="wise-squircle">
            <Card variant="elevated" className="relative z-10 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-[calc(var(--wise-r-control)-4px)] bg-[var(--wise-tile-violet-bg)] text-[var(--wise-tile-violet-ink)] border border-[var(--wise-tile-violet-border)]">
                    <Brain className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <h2 className="wise-display-title text-sm font-bold text-[var(--wise-t1)]">Brief cognitif du jour</h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  {brainBrief.active_course ? (
                    <Badge variant="brand">
                      {brainBrief.active_course.subject} · {brainBrief.active_course.title}
                    </Badge>
                  ) : null}
                  <Badge variant="neutral" className="tabular-nums">
                    {brainBrief.due_flashcards_count} carte(s) FSRS due(s)
                  </Badge>
                  <Badge variant={brainBrief.open_errors.length > 0 ? 'warning' : 'success'} className="tabular-nums">
                    {brainBrief.open_errors.length} erreur(s) ouverte(s)
                  </Badge>
                </div>
              </div>
              {brainBrief.weak_objectives.length > 0 ? (
                <p className="text-xs text-[var(--wise-t2)]">
                  Notions prioritaires à consolider :{' '}
                  <span className="font-semibold text-[var(--wise-t1)]">
                    {brainBrief.weak_objectives.map((o) => o.title).join(', ')}
                  </span>
                </p>
              ) : (
                <p className="text-xs text-[var(--wise-t3)]">
                  Importez ou rejoignez un cours pour personnaliser automatiquement le guidage du tuteur.
                </p>
              )}
            </Card>
          </SpotlightCard>
        </ScrollReveal>
      ) : null}

      <ScrollReveal as="section" delayMs={90} aria-label="Bento Dark Mode Elevation" className="space-y-4">
        <div
          role="group"
          aria-label="Filtrer les cartes du tableau de bord"
          className="flex flex-wrap items-center gap-2"
        >
          {(
            [
              { id: 'all', label: 'Tous', tone: 'cream' },
              { id: 'study', label: 'Étude', tone: 'lime' },
              { id: 'eval', label: 'Évaluations', tone: 'yellow' },
              { id: 'tools', label: 'Outils', tone: 'sky' },
            ] as ReadonlyArray<{ id: 'all' | 'study' | 'eval' | 'tools'; label: string; tone: WiseTone }>
          ).map((pill) => {
            const active = bentoFilter === pill.id;
            return (
              <ToneTab
                key={pill.id}
                variant="pill"
                tone={pill.tone}
                active={active}
                aria-pressed={active}
                onClick={() => setBentoFilter(pill.id)}
              >
                {pill.label}
              </ToneTab>
            );
          })}
        </div>

        <MaskReveal key={bentoFilter} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <div className="lg:col-span-6 space-y-3.5">
            {bentoFilter === 'all' || bentoFilter === 'study' ? (
              <BentoTile
                tone="lime"
                size="featured"
                sparkle
                eyebrow="Tuteur Multimodal"
                title="Expliquer un cours"
                subtitle="Tuteur sourcé, Tableau Live et appel vocal."
                icon={<MessageSquareText className="h-4 w-4" aria-hidden="true" />}
                onClick={() => onSelectTab('tutor')}
              />
            ) : null}

            {(bentoFilter === 'all' ||
              bentoFilter === 'study' ||
              bentoFilter === 'tools' ||
              bentoFilter === 'eval') ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {bentoFilter === 'all' || bentoFilter === 'study' || bentoFilter === 'tools' ? (
                  <BentoTile
                    tone="cream"
                    title="Supports versionnés indexés"
                    metric={loadingData ? '…' : loadError ? '—' : resources.length}
                    icon={<BookOpen className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => onSelectTab('library')}
                  />
                ) : null}
                {bentoFilter === 'all' || bentoFilter === 'eval' ? (
                  <BentoTile
                    tone="yellow"
                    title="Cours accessibles"
                    metric={loadingData ? '…' : loadError ? '—' : courses.length}
                    icon={<GraduationCap className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => onSelectTab('assessments')}
                  />
                ) : null}
              </div>
            ) : null}

            {bentoFilter === 'all' || bentoFilter === 'study' || bentoFilter === 'eval' ? (
              <BentoTile
                tone="mono"
                title="Objectifs maîtrisés"
                metric={
                  loadingData
                    ? '…'
                    : loadError
                    ? '—'
                    : `${masteredCount} / ${mastery.length}`
                }
                subtitle="Suivi de maîtrise réelle et révisions FSRS-6."
                icon={<TrendingUp className="h-4 w-4" aria-hidden="true" />}
                onClick={() => onSelectTab('mastery')}
              />
            ) : null}
          </div>

          <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-3.5 auto-rows-fr">
            {bentoFilter === 'all' || bentoFilter === 'eval' ? (
              <BentoTile
                tone="sky"
                sparkle
                title="Générer un quiz / Concours"
                subtitle="Barème +1 / -0,25 / 0 et grille APC."
                icon={<GraduationCap className="h-4 w-4" aria-hidden="true" />}
                onClick={() => onSelectTab('assessments')}
              />
            ) : null}
            {bentoFilter === 'all' || bentoFilter === 'study' || bentoFilter === 'tools' ? (
              <BentoTile
                tone="orange"
                sparkle
                title="Résumer un PDF"
                subtitle="Supports OCR versionnés avec preuves."
                icon={<FileSearch className="h-4 w-4" aria-hidden="true" />}
                onClick={() => onSelectTab('library')}
              />
            ) : null}
            {bentoFilter === 'all' || bentoFilter === 'study' ? (
              <BentoTile
                tone="rose"
                sparkle
                title="Planifier mes révisions"
                subtitle="Carnet d’erreurs FSRS, CAS et agenda 7 jours."
                icon={<CalendarClock className="h-4 w-4" aria-hidden="true" />}
                onClick={() => onSelectTab('mastery')}
              />
            ) : null}
            {bentoFilter === 'all' || bentoFilter === 'tools' ? (
              <BentoTile
                tone="violet"
                sparkle
                title="Apparence & Thème"
                subtitle="Mode clair/sombre, accents et studio visuel."
                icon={<Palette className="h-4 w-4" aria-hidden="true" />}
                onClick={() => onSelectTab('appearance')}
              />
            ) : null}
          </div>
        </MaskReveal>
      </ScrollReveal>

      <ScrollReveal delayMs={150}>
        <SpotlightCard className="wise-squircle">
          <Card variant="elevated" className="relative z-10 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[var(--wise-t2)]">Rejoindre un cours avec un code</p>
            <button
              type="button"
              data-motion-freq="high"
              onClick={() => onSelectTab('appearance')}
              className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-medium text-[var(--wise-accent-text)] hover:underline px-2 rounded-[var(--wise-r-control)]"
            >
              <Palette className="h-3.5 w-3.5" aria-hidden="true" />
              Personnaliser l&apos;apparence
            </button>
          </div>
          <form onSubmit={(e) => void handleJoinCourse(e)} className="flex flex-wrap items-center gap-3">
            <KeyRound className="h-5 w-5 text-[var(--wise-accent-text)] shrink-0" aria-hidden="true" />
            <Input
              id="join-course-code"
              label="Code d'invitation de cours"
              srOnlyLabel
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="Saisir un code d'invitation de cours (ex. A7K9P2QX)"
              wrapperClassName="flex-1 min-w-[220px]"
              className="uppercase font-mono"
            />
            <Button
              type="submit"
              variant="secondary"
              confirmed={joinMessage?.variant === 'success'}
            >
              Rejoindre un cours
            </Button>
            {joinMessage && (
              <Alert variant={joinMessage.variant} className="w-full text-xs py-2">
                {joinMessage.text}
              </Alert>
            )}
          </form>
        </Card>
        </SpotlightCard>
      </ScrollReveal>
    </div>
  );
}
