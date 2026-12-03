import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Moon, Sun } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import {
  AmbientBackdrop,
  AnimatedCounter,
  BentoTile,
  BlurIconSwap,
  BlurText,
  Button,
  ElasticScrollArea,
  MaskReveal,
  MorphExpand,
  ScrollReveal,
  SpotlightCard,
  TiltCard3D,
  ToneTab,
  WISE_TONE_SEQUENCE,
} from '@/components/ui';
import { OWL_STATE_LABELS, WiseOwlMascot, type OwlState } from '@/components/wise/WiseOwlMascot';
import { WiseSplashIntro } from '@/components/wise/WiseSplashIntro';
import { DashboardWorkspace } from '@/features/dashboard/DashboardWorkspace';
import { LibraryAndViewer } from '@/features/LibraryAndViewer';
import { StudyWorkspace } from '@/features/study/StudyWorkspace';
import type { UserSession } from '@/lib/api';

const SESSION: UserSession = {
  access_token: 'tok-v31',
  refresh_token: 'ref-v31',
  user: {
    id: 'u-v31',
    email: 'v31@lycee.cm',
    display_name: 'Nadia B.',
    platform_role: 'learner',
    email_verified: true,
    requires_guardian_consent: false,
    active_org_id: 'org-1',
  },
};

describe('WISE Design Engineering v3.1 — Glassmorphism 2.0, Motion Physics, 3D Owl & ChainX Intro', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('BlurIconSwap keeps both icons mounted and smoothly switches data-active state', () => {
    function SwapHarness() {
      const [dark, setDark] = useState(false);
      return (
        <button type="button" onClick={() => setDark((d) => !d)}>
          <BlurIconSwap
            activeKey={dark ? 'sun' : 'moon'}
            items={{
              moon: <Moon data-testid="icon-moon" aria-hidden="true" />,
              sun: <Sun data-testid="icon-sun" aria-hidden="true" />,
            }}
          />
          Basculer
        </button>
      );
    }

    render(<SwapHarness />);
    const moonWrap = screen.getByTestId('icon-moon').parentElement;
    const sunWrap = screen.getByTestId('icon-sun').parentElement;
    expect(moonWrap).toHaveAttribute('data-active', 'true');
    expect(sunWrap).toHaveAttribute('data-active', 'false');

    fireEvent.click(screen.getByRole('button', { name: /Basculer/i }));
    expect(moonWrap).toHaveAttribute('data-active', 'false');
    expect(sunWrap).toHaveAttribute('data-active', 'true');
  });

  it('MorphExpand grows container in-place and toggles data-expanded + aria-hidden cleanly', () => {
    function MorphHarness() {
      const [expanded, setExpanded] = useState(false);
      return (
        <MorphExpand
          expanded={expanded}
          variant="glass"
          trigger={
            <button type="button" onClick={() => setExpanded((v) => !v)}>
              Déplier la carte
            </button>
          }
        >
          <p>Contenu détaillé FSRS</p>
        </MorphExpand>
      );
    }

    const { container } = render(<MorphHarness />);
    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveAttribute('data-expanded', 'false');
    const expandable = root.querySelector('[aria-hidden]');
    expect(expandable).toHaveAttribute('aria-hidden', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Déplier la carte' }));
    expect(root).toHaveAttribute('data-expanded', 'true');
    expect(expandable).toHaveAttribute('aria-hidden', 'false');
  });

  it('MaskReveal, ElasticScrollArea and Button expose GPU motion frequency & success confirmation hooks', () => {
    render(
      <div>
        <MaskReveal as="section" delayMs={120}>
          <ElasticScrollArea role="log" aria-label="Journal d'étude" maxBouncePx={16}>
            <p>Entrée pédagogique</p>
          </ElasticScrollArea>
        </MaskReveal>
        <Button type="button" motionFreq="high" confirmed>
          Confirmer FSRS
        </Button>
      </div>
    );

    const reveal = document.querySelector('[data-mask-reveal="true"]');
    expect(reveal).toBeTruthy();
    expect(reveal).toHaveClass('wise-mask-reveal');

    const scroll = document.querySelector('[data-elastic-scroll="true"]');
    expect(scroll).toBeTruthy();
    expect(scroll).toHaveClass('wise-win11-scroll');
    expect(screen.getByRole('log', { name: /Journal d'étude/i })).toBeInTheDocument();

    const btn = screen.getByRole('button', { name: 'Confirmer FSRS' });
    expect(btn).toHaveAttribute('data-motion-freq', 'high');
    expect(btn).toHaveAttribute('data-confirmed', 'true');
    expect(btn).toHaveClass('wise-success-pulse');
  });

  it('WiseOwlMascot renders volumetric 3D #layer-body across all 8 states with zero feGaussianBlur and zero raw hex', () => {
    const states = Object.keys(OWL_STATE_LABELS) as OwlState[];
    expect(states).toHaveLength(8);

    const { container, rerender } = render(<WiseOwlMascot state="idle" />);
    for (const state of states) {
      rerender(<WiseOwlMascot state={state} voiceAmplitude={0.75} />);
      const root = container.querySelector('[data-owl-state]') as HTMLElement;
      expect(root).toHaveAttribute('data-owl-state', state);
      expect(container.querySelector('#layer-body')).toBeTruthy();
      expect(container.innerHTML).not.toMatch(/feGaussianBlur/i);
      expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
  });

  it('WiseSplashIntro sequences 4 ChainX steps over 4s when forced and skips cleanly via Escape or button', () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();

    render(<WiseSplashIntro forceShow durationMs={4000} onComplete={onComplete} />);

    expect(screen.getByRole('dialog', { name: /Introduction WISE/i })).toBeInTheDocument();
    expect(screen.getByText('Initialisation')).toBeInTheDocument();
    expect(screen.getByText('Supports')).toBeInTheDocument();
    expect(screen.getByText('Maîtrise')).toBeInTheDocument();
    expect(screen.getByText('Prêt')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(onComplete).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(2200);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: /Introduction WISE/i })).not.toBeInTheDocument();

    const onSkip = vi.fn();
    render(<WiseSplashIntro forceShow durationMs={4000} onComplete={onSkip} />);
    fireEvent.click(screen.getByRole('button', { name: /Passer l'intro/i }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: /Introduction WISE/i })).not.toBeInTheDocument();
  });

  it('StudyWorkspace exposes 4 Hick focus pills with Vue complète active by default and switches cleanly', async () => {
    render(
      <StudyWorkspace
        session={SESSION}
        courses={[{ id: 'c1', title: 'Mathématiques' }]}
        resources={[]}
        mastery={[]}
        reviews={[]}
        flashcards={[]}
        scheduleSlots={[]}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
        onFlashcardsChange={vi.fn()}
        onScheduleSlotsChange={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalled();
    });

    const allPill = screen.getByRole('button', { name: 'Vue complète' });
    const revisePill = screen.getByRole('button', { name: 'Réviser' });
    const structurePill = screen.getByRole('button', { name: 'Structurer' });
    const analyzePill = screen.getByRole('button', { name: 'Analyser' });

    expect(allPill).toHaveAttribute('data-wise-tone', 'mono');
    expect(revisePill).toHaveAttribute('data-wise-tone', 'lime');
    expect(structurePill).toHaveAttribute('data-wise-tone', 'orange');
    expect(analyzePill).toHaveAttribute('data-wise-tone', 'violet');

    expect(allPill).toHaveAttribute('aria-pressed', 'true');
    expect(revisePill).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(structurePill);
    expect(structurePill).toHaveAttribute('aria-pressed', 'true');
    expect(allPill).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(analyzePill);
    expect(analyzePill).toHaveAttribute('aria-pressed', 'true');
  });

  it('AppShell renders mobile 5-tab quick navigation, ElasticScrollArea main region, and BlurIconSwap theme toggle', () => {
    const onSelectTab = vi.fn();
    render(
      <AppShell
        session={SESSION}
        activeTab="dashboard"
        onSelectTab={onSelectTab}
        onLogout={vi.fn()}
      >
        <div>Contenu espace</div>
      </AppShell>
    );

    const mobileNav = screen.getByTestId('mobile-bottom-nav');
    expect(mobileNav).toHaveAttribute('aria-label', 'Navigation rapide mobile');
    const mobileTabs = mobileNav.querySelectorAll('button');
    expect(mobileTabs).toHaveLength(5);
    expect(Array.from(mobileTabs).map((b) => b.getAttribute('data-wise-tone'))).toEqual([
      'sky',
      'cream',
      'orange',
      'yellow',
      'lime',
    ]);

    expect(screen.getByRole('button', { name: 'Apparence & Profil' })).toHaveAttribute(
      'data-wise-tone',
      'rose'
    );

    expect(document.querySelector('[data-elastic-scroll="true"]')).toBeTruthy();
    expect(document.querySelector('[data-scroll-progress="true"]')).toBeTruthy();
    expect(document.querySelector('[data-ambient-backdrop="dot-grid"]')).toBeTruthy();

    const themeBtns = screen.getAllByRole('button', { name: /Activer le thème/i });
    expect(themeBtns.length).toBeGreaterThanOrEqual(1);
    expect(themeBtns[0].querySelector('[data-active="true"]')).toBeTruthy();
  });

  it('ToneTab exposes all 8 matte elevated tones with zero inline purple gradient and powers LibraryAndViewer folders', () => {
    const { container } = render(
      <div>
        <div role="group" aria-label="Palette 8 tons">
          {WISE_TONE_SEQUENCE.map((tone, idx) => (
            <ToneTab key={tone} tone={tone} active={idx === 5}>
              {tone}
            </ToneTab>
          ))}
        </div>
        <LibraryAndViewer
          session={SESSION}
          courses={[
            { id: 'c-phys', title: 'Physique-Chimie' },
            { id: 'c-svt', title: 'SVT Terminale' },
          ]}
          resources={[
            {
              id: 'r-pdf',
              title: 'Annales Mécanique PDF',
              resource_type: 'pdf',
              course_id: 'c-phys',
              processing_status: 'ready',
            },
            {
              id: 'r-img',
              title: 'Schéma Synapses PNG',
              resource_type: 'png',
              course_id: 'c-svt',
              processing_status: 'ready',
            },
          ]}
          onRefresh={vi.fn().mockResolvedValue(undefined)}
        />
      </div>
    );

    expect(WISE_TONE_SEQUENCE).toHaveLength(8);
    for (const tone of WISE_TONE_SEQUENCE) {
      const btn = screen.getByRole('button', { name: tone });
      expect(btn).toHaveAttribute('data-wise-tone', tone);
      expect(btn).toHaveAttribute('data-active', tone === 'violet' ? 'true' : 'false');
    }
    expect(container.innerHTML).not.toMatch(/linear-gradient/i);

    const foldersGroup = screen.getByRole('group', { name: /Dossiers et catégories de supports/i });
    expect(foldersGroup).toBeInTheDocument();
    expect(screen.getByText('Annales Mécanique PDF')).toBeInTheDocument();
    expect(screen.getByText('Schéma Synapses PNG')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'PDF' }));
    expect(screen.getByText('Annales Mécanique PDF')).toBeInTheDocument();
    expect(screen.queryByText('Schéma Synapses PNG')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'SVT Terminale' }));
    expect(screen.getByText('Schéma Synapses PNG')).toBeInTheDocument();
    expect(screen.queryByText('Annales Mécanique PDF')).not.toBeInTheDocument();
  });

  it('BentoTile renders all 8 Dark Mode Elevation tones with circular action arrow and powers DashboardWorkspace Bento Hub', () => {
    const { container } = render(
      <div>
        <div role="group" aria-label="Tuiles Bento 8 tons">
          {WISE_TONE_SEQUENCE.map((tone) => (
            <BentoTile
              key={tone}
              tone={tone}
              sparkle
              title={`Carte ${tone}`}
              subtitle="Bloc élevé homogène"
            />
          ))}
        </div>
        <DashboardWorkspace
          session={SESSION}
          courses={[{ id: 'c1', title: 'Maths Tle' }]}
          resources={[]}
          mastery={[]}
          brainBrief={null}
          loadingData={false}
          loadError={null}
          onSelectTab={vi.fn()}
          onOpenCommandPalette={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(undefined)}
        />
      </div>
    );

    expect(container.innerHTML).not.toMatch(/linear-gradient/i);

    for (const tone of WISE_TONE_SEQUENCE) {
      const btn = screen.getByRole('button', { name: new RegExp(`Carte ${tone}`, 'i') });
      expect(btn).toHaveAttribute('data-bento-tone', tone);
      expect(btn).toHaveAttribute('data-tilt-3d', 'true');
      expect(btn.querySelector('.wise-3d-glare')).toBeTruthy();
      expect(btn.querySelector('.wise-bento-action')).toBeTruthy();
    }

    const filterGroup = screen.getByRole('group', { name: /Filtrer les cartes du tableau de bord/i });
    expect(filterGroup).toBeInTheDocument();

    const bentoNodes = container.querySelectorAll('[aria-label="Bento Dark Mode Elevation"] [data-bento-tone]');
    const hubTones = Array.from(bentoNodes).map((n) => n.getAttribute('data-bento-tone'));
    expect(hubTones).toEqual(['lime', 'cream', 'yellow', 'mono', 'sky', 'orange', 'rose', 'violet']);

    fireEvent.click(screen.getByRole('button', { name: 'Évaluations' }));
    expect(screen.getByText('Générer un quiz / Concours')).toBeInTheDocument();
    expect(screen.queryByText('Expliquer un cours')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Outils' }));
    expect(screen.getByText('Apparence & Thème')).toBeInTheDocument();
    expect(screen.queryByText('Générer un quiz / Concours')).not.toBeInTheDocument();
  });

  it('React Bits, Skiper UI & Vengeance UI primitives expose 3D tilt, spotlight, scroll-reveal, scroll-progress, blur-text & ambient backdrops cleanly', () => {
    const { container } = render(
      <div>
        <AmbientBackdrop variant="combined" />
        <BlurText as="h2" text="Apprendre avec preuves" shiny />
        <ScrollReveal delayMs={40}>
          <SpotlightCard>
            <span>Carte halo</span>
          </SpotlightCard>
        </ScrollReveal>
        <TiltCard3D>
          <span>Bloc 3D</span>
        </TiltCard3D>
        <ElasticScrollArea showScrollProgress>
          <AnimatedCounter value={42} />
        </ElasticScrollArea>
      </div>
    );

    const backdrop = container.querySelector('[data-ambient-backdrop="combined"]');
    expect(backdrop).toBeTruthy();
    expect(backdrop?.querySelector('.wise-ambient-grid')).toBeTruthy();
    expect(backdrop?.querySelector('.wise-ambient-aurora')).toBeTruthy();

    expect(screen.getByRole('heading', { name: 'Apprendre avec preuves' })).toHaveAttribute(
      'data-blur-text',
      'true'
    );

    const reveal = container.querySelector('[data-scroll-reveal="true"]');
    expect(reveal).toHaveAttribute('data-revealed', 'true');

    const spot = container.querySelector('[data-spotlight-card="true"]') as HTMLElement;
    expect(spot).toBeTruthy();
    spot.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    fireEvent(spot, new MouseEvent('pointermove', { bubbles: true, clientX: 80, clientY: 40 }));
    expect(spot.style.getPropertyValue('--spot-x')).toBe('80px');
    expect(spot.style.getPropertyValue('--spot-y')).toBe('40px');
    expect(spot.style.getPropertyValue('--spot-opacity')).toBe('1');
    fireEvent.pointerLeave(spot);
    expect(spot.style.getPropertyValue('--spot-opacity')).toBe('0');

    const tilt = container.querySelector('[data-tilt-3d="true"]') as HTMLElement;
    expect(tilt).toBeTruthy();
    expect(tilt.querySelector('.wise-3d-glare')).toBeTruthy();
    tilt.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    fireEvent(tilt, new MouseEvent('pointermove', { bubbles: true, clientX: 150, clientY: 25 }));
    expect(tilt.style.getPropertyValue('--tilt-rx')).toBe('2.50deg');
    expect(tilt.style.getPropertyValue('--tilt-ry')).toBe('2.50deg');
    fireEvent.pointerLeave(tilt);
    expect(tilt.style.getPropertyValue('--tilt-rx')).toBe('0deg');
    expect(tilt.style.getPropertyValue('--tilt-ry')).toBe('0deg');

    expect(container.querySelector('[data-scroll-progress="true"]')).toBeTruthy();
    expect(screen.getByText('42')).toHaveAttribute('data-animated-counter', 'true');
  });
});
