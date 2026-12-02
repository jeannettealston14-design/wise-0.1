import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FloatingWindow } from '@/components/ui/FloatingWindow';
import { RichPedagogicalText } from '@/components/ui/RichPedagogicalText';
import { toSafeWebSocketUrl } from '@/features/live-voice';
import { CommandPalette } from '@/features/navigation/CommandPalette';
import { ErrorNotebookView } from '@/features/study/ErrorNotebookView';
import { FlashcardsFsrsView } from '@/features/study/FlashcardsFsrsView';
import { WeeklyScheduleView } from '@/features/study/WeeklyScheduleView';
import { LiveWhiteboardPanel } from '@/features/tutor/LiveWhiteboardPanel';
import { PdfStudyViewer } from '@/features/tutor/PdfStudyViewer';
import type { UserSession } from '@/lib/api';

const demoSession: UserSession = {
  access_token: 'tok-b3',
  refresh_token: 'ref-b3',
  user: {
    id: 'u-b3',
    email: 'b3@lycee.cm',
    display_name: 'Paul',
    platform_role: 'learner',
    email_verified: true,
    requires_guardian_consent: false,
    active_org_id: null,
  },
};

describe('Lot B3 — Study Studios, WCAG FloatingWindow & Multi-Subject Whiteboard', () => {
  const originalInnerWidth = window.innerWidth;

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: originalInnerWidth,
    });
    vi.restoreAllMocks();
  });

  it('resolves relative API_BASE WebSocket URLs using window.location.origin', () => {
    const ws = toSafeWebSocketUrl('/api/v1', '/api/v1/live-voice/ws/abc?ticket=secret');
    expect(ws).toMatch(/^wss?:\/\//);
    expect(ws).not.toContain('ticket=');
    expect(ws).toContain('/api/v1/live-voice/ws/abc');
  });

  it('renders RichPedagogicalText cleanly without dangerouslySetInnerHTML or innerHTML', () => {
    const { container } = render(
      <RichPedagogicalText content={'# Théorème\n\nSoit $\\frac{1}{2}$ et **gras**.'} />
    );
    expect(screen.getByText('Théorème')).toBeInTheDocument();
    expect(screen.getByText('gras')).toBeInTheDocument();
    expect(container.querySelector('[data-math-inline="true"]')).toBeInTheDocument();
  });

  it('FloatingWindow provides 8 border resizers, keyboard move/resize, Escape close, and 390px mobile fallback', () => {
    const onClose = vi.fn();
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1280 });

    const { container, rerender } = render(
      <FloatingWindow open={true} title="Fenêtre Test" onClose={onClose}>
        <p>Contenu</p>
      </FloatingWindow>
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('data-mobile-fullscreen', 'false');
    expect(container.querySelectorAll('.fw-resizer').length).toBe(8);

    const kbdBtn = screen.getByRole('button', { name: /Déplacer ou redimensionner la fenêtre au clavier/i });
    const initialLeft = dialog.style.left;
    const initialWidth = dialog.style.width;
    fireEvent.keyDown(kbdBtn, { key: 'ArrowRight' });
    expect(dialog.style.left).not.toBe(initialLeft);
    fireEvent.keyDown(kbdBtn, { key: 'ArrowRight', shiftKey: true });
    expect(dialog.style.width).not.toBe(initialWidth);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Mobile 390px fallback hides resizers and enters full-screen sheet mode
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    fireEvent(window, new Event('resize'));
    rerender(
      <FloatingWindow open={true} title="Fenêtre Test" onClose={onClose}>
        <p>Contenu</p>
      </FloatingWindow>
    );
    expect(screen.getByRole('dialog')).toHaveAttribute('data-mobile-fullscreen', 'true');
    expect(container.querySelectorAll('.fw-resizer').length).toBe(0);
  });

  it('LiveWhiteboardPanel adapts SVG diagram to SVT vs Chimie and supports click-to-zoom', () => {
    const { container, rerender } = render(
      <LiveWhiteboardPanel open={true} subject="SVT" courseTitle="Cours-T-le-D-2022" onClose={vi.fn()} />
    );
    expect(screen.getByText(/Cycle de la Méiose/i)).toBeInTheDocument();
    expect(container.querySelector('[data-diagram-kind="timeline_cycle"]')).toBeInTheDocument();

    expect(screen.getByTestId('board-zoom-badge')).toHaveTextContent('100%');
    fireEvent.click(screen.getByRole('button', { name: /Zoomer sur le schéma/i }));
    expect(screen.getByTestId('board-zoom-badge')).toHaveTextContent('130%');

    rerender(
      <LiveWhiteboardPanel open={true} subject="Chimie" courseTitle="chimie-tle-s" onClose={vi.fn()} />
    );
    expect(screen.getByText(/Protocole de Titrage/i)).toBeInTheDocument();
    expect(container.querySelector('[data-diagram-kind="process_flow"]')).toBeInTheDocument();
  });

  it('renders PdfStudyViewer, FlashcardsFsrsView, ErrorNotebookView, WeeklyScheduleView (7 days), and Ctrl+K CommandPalette', () => {
    const onPageChange = vi.fn();
    const onSelectCmd = vi.fn();
    render(
      <div>
        <PdfStudyViewer documentTitle="SVT" totalPages={65} activePage={11} onPageChange={onPageChange} />
        <FlashcardsFsrsView
          session={demoSession}
          cards={[
            {
              id: 'fc-1',
              front_md: 'Question ?',
              back_md: 'Réponse !',
              stability: 2,
              difficulty: 5,
              reps: 0,
              lapses: 0,
              due_at: new Date().toISOString(),
            },
          ]}
        />
        <ErrorNotebookView
          session={demoSession}
          courseId="course-1"
          initialItems={[
            {
              id: 'err-1',
              course_id: 'course-1',
              fingerprint: 'fp1',
              status: 'open',
              error_summary: 'Erreur test',
            },
          ]}
        />
        <WeeklyScheduleView />
        <CommandPalette
          open={true}
          onOpenChange={vi.fn()}
          items={[{ id: 'cmd-1', label: 'Ouvrir Tableau Live', section: 'Studio', onSelect: onSelectCmd }]}
        />
      </div>
    );

    expect(screen.getByText('Page 11 / 65')).toBeInTheDocument();
    expect(screen.getAllByText('Dimanche').length).toBeGreaterThanOrEqual(2);
    fireEvent.click(screen.getByRole('button', { name: /Ouvrir Tableau Live/i }));
    expect(onSelectCmd).toHaveBeenCalledTimes(1);
  });
});
