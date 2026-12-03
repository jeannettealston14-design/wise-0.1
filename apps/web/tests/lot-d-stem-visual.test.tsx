import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CasVerifierPanel } from '@/features/study/CasVerifierPanel';
import { InteractiveStemLab } from '@/features/tutor/InteractiveStemLab';
import { LiveWhiteboardPanel } from '@/features/tutor/LiveWhiteboardPanel';
import type { UserSession } from '@/lib/api';

const SESSION: UserSession = {
  access_token: 'tok-lot-d',
  refresh_token: 'ref-lot-d',
  user: {
    id: 'u-lot-d',
    email: 'lotd@lycee.cm',
    display_name: 'Salma K.',
    platform_role: 'learner',
    email_verified: true,
    requires_guardian_consent: false,
    active_org_id: 'org-cm-1',
  },
};

describe('Lot D — Interactive STEM Lab, Animagraffs Layers, Image Occlusion & CAS Solve', () => {
  const originalPhetEnv = process.env.NEXT_PUBLIC_ENABLE_PHET_EMBED;

  afterEach(() => {
    if (originalPhetEnv === undefined) {
      delete process.env.NEXT_PUBLIC_ENABLE_PHET_EMBED;
    } else {
      process.env.NEXT_PUBLIC_ENABLE_PHET_EMBED = originalPhetEnv;
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('InteractiveStemLab switches across all 4 native STEM labs, evaluates Predict challenges, and updates calculations', () => {
    render(<InteractiveStemLab session={SESSION} initialSubject="Chimie" />);

    // 1. Titration lab default
    expect(screen.getAllByText(/Veq = 20\.0 mL/i).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: 'pH = 7,0 (neutre)' }));
    expect(screen.getByText(/Exact ! Entre un acide fort et une base forte/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Concentration Ca/i), { target: { value: '0.15' } });
    expect(screen.getAllByText(/Veq = 30\.0 mL/i).length).toBeGreaterThanOrEqual(1);

    // 2. Ohm's Law lab
    fireEvent.click(screen.getByRole('tab', { name: /Loi d'Ohm/i }));
    expect(screen.getAllByText(/I = 0\.30 A/i).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: /divisée par 2/i }));
    expect(screen.getByText(/inversement proportionnelle à R/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Tension U/i), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText(/Résistance R/i), { target: { value: '10' } });
    expect(screen.getAllByText(/I = 2\.00 A/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/P = 40\.00 W/i).length).toBeGreaterThanOrEqual(1);

    // 3. Ballistics lab
    fireEvent.click(screen.getByRole('tab', { name: /Balistique/i }));
    fireEvent.click(screen.getByRole('button', { name: 'θ = 45°' }));
    expect(screen.getByText(/sin\(2θ\) = 1/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Vitesse initiale/i), { target: { value: '30' } });
    expect(screen.getAllByText(/Portée R = 91\.7/i).length).toBeGreaterThanOrEqual(1);

    // 4. Parabola & Derivative lab
    fireEvent.click(screen.getByRole('tab', { name: /Parabole/i }));
    expect(screen.getAllByText(/Δ = 16\.00/i).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: '2 racines réelles distinctes' }));
    expect(screen.getByText(/coupe l’axe des abscisses/i)).toBeInTheDocument();
    expect(screen.getByText(/x₁ = -1\.00 ; x₂ = 3\.00/i)).toBeInTheDocument();
  });

  it('InteractiveStemLab handles missing session gracefully and loads PhET FR catalog with CC BY-NC 4.0 and iframe gating', async () => {
    delete process.env.NEXT_PUBLIC_ENABLE_PHET_EMBED;

    // Missing session shows clean message
    const { unmount } = render(<InteractiveStemLab initialSubject="Physique" />);
    fireEvent.click(screen.getByRole('tab', { name: /Simulations PhET/i }));
    expect(screen.getByText(/Aucune session active/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Licence CC BY-NC 4\.0 — PhET Interactive Simulations, University of Colorado Boulder/i)
    ).toBeInTheDocument();
    unmount();

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [
            {
              id: 'phet-ohm',
              title: "Loi d'Ohm (PhET FR)",
              subject: 'Physique',
              level: 'Lycée',
              description: 'Explorez la relation U = R·I en direct.',
              url: 'https://phet.colorado.edu/sims/html/ohms-law/latest/ohms-law_fr.html',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = render(<InteractiveStemLab session={SESSION} initialSubject="Physique" />);

    fireEvent.click(screen.getByRole('tab', { name: /Simulations PhET/i }));

    await waitFor(() => {
      expect(screen.getByText("Loi d'Ohm (PhET FR)")).toBeInTheDocument();
    });

    expect(
      screen.getByText(/Licence CC BY-NC 4\.0 — PhET Interactive Simulations, University of Colorado Boulder/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Usage strictement non commercial/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ouvrir sur PhET/i })).toHaveAttribute(
      'href',
      'https://phet.colorado.edu/sims/html/ohms-law/latest/ohms-law_fr.html'
    );
    expect(document.querySelector('iframe')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Charger dans le cadre interactif/i })).not.toBeInTheDocument();

    // Enable NEXT_PUBLIC_ENABLE_PHET_EMBED -> button appears and mounts sandboxed iframe on click
    process.env.NEXT_PUBLIC_ENABLE_PHET_EMBED = 'true';
    rerender(<InteractiveStemLab session={SESSION} initialSubject="Physique" />);

    const embedBtn = screen.getByRole('button', { name: /Charger dans le cadre interactif/i });
    fireEvent.click(embedBtn);

    const iframe = document.querySelector('iframe');
    expect(iframe).toBeInTheDocument();
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin');
    expect(iframe).toHaveAttribute(
      'src',
      'https://phet.colorado.edu/sims/html/ohms-law/latest/ohms-law_fr.html'
    );
  });

  it('LiveWhiteboardPanel supports Image Occlusion, progressive Animagraffs layers, FSRS conversion, and Labo STEM tab', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const target = String(url);
      if (target.includes('/diagrams/generate')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              kind: 'process_flow',
              title: 'Circuit RC',
              caption: 'Charge du condensateur',
              nodes: [
                { id: 'n1', label: 'Générateur E', detail: 'Impose une tension constante' },
                { id: 'n2', label: 'Résistance R', detail: 'Limite le courant i(t)' },
                { id: 'n3', label: 'Condensateur C', detail: 'Stocke la charge q(t)' },
              ],
              layers: [
                { id: 'l1', label: 'Couche 1 : Source', description: 'Alimentation', node_ids: ['n1'] },
                { id: 'l2', label: 'Couche 2 : Dipôles', description: 'Charge RC', node_ids: ['n2', 'n3'] },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (target.endsWith('/flashcards')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              id: 'fc-diag-1',
              course_id: 'c1',
              front_md: 'Schéma',
              back_md: 'Réponse',
              stability: 1.0,
              difficulty: 5.0,
              reps: 0,
              lapses: 0,
              due_at: '2026-12-03T10:00:00Z',
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const onFlashcardsCreated = vi.fn();

    render(
      <LiveWhiteboardPanel
        open={true}
        session={SESSION}
        courseId="c1"
        subject="Physique"
        courseTitle="Électricité Terminale"
        onFlashcardsCreated={onFlashcardsCreated}
        onClose={vi.fn()}
      />
    );

    // 1. Image Occlusion on adaptive fallback diagram (3 nodes)
    fireEvent.click(screen.getByRole('button', { name: /Masquer les légendes/i }));
    expect(screen.getByText('0 / 3 révélées')).toBeInTheDocument();
    const maskedNodes = screen.getAllByText('[ ? · cliquer ]');
    expect(maskedNodes).toHaveLength(3);

    fireEvent.click(maskedNodes[0]);
    expect(screen.getByText('1 / 3 révélées')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tout révéler/i }));
    expect(screen.getByText('3 / 3 révélées')).toBeInTheDocument();

    // Turn occlusion off and generate a dynamic diagram with Animagraffs layers
    fireEvent.click(screen.getByRole('button', { name: /Masquer les légendes/i }));
    fireEvent.change(screen.getByLabelText('Sujet du schéma dynamique'), {
      target: { value: 'Circuit RC' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Générer un schéma/i }));

    await waitFor(() => {
      expect(screen.getByText('Circuit RC')).toBeInTheDocument();
    });

    // Dynamic diagram also supports Image Occlusion
    fireEvent.click(screen.getByRole('button', { name: /Masquer les légendes/i }));
    expect(screen.getByText('0 / 3 révélées')).toBeInTheDocument();
    fireEvent.click(screen.getAllByText('[ ? · cliquer ]')[0]);
    expect(screen.getByText('1 / 3 révélées')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Masquer les légendes/i }));

    // Layer filtering dims inactive nodes with opacity-35
    fireEvent.click(screen.getByRole('button', { name: 'Couche 1 : Source' }));
    const inactiveNodeText = screen.getByText('Condensateur C');
    expect(inactiveNodeText.closest('g')).toHaveClass('opacity-35');
    const activeNodeText = screen.getByText('Générateur E');
    expect(activeNodeText.closest('g')).not.toHaveClass('opacity-35');

    // Convert diagram nodes into FSRS cards
    fireEvent.click(screen.getByRole('button', { name: /Convertir en cartes FSRS/i }));
    await waitFor(() => {
      expect(onFlashcardsCreated).toHaveBeenCalledTimes(1);
    });
    expect(onFlashcardsCreated.mock.calls[0][0]).toHaveLength(3);
    expect(screen.getByText(/3 carte\(s\) FSRS créée\(s\)/i)).toBeInTheDocument();

    // 3rd tab renders InteractiveStemLab
    fireEvent.click(screen.getByRole('tab', { name: /Labo STEM & PhET/i }));
    expect(screen.getByTestId('interactive-stem-lab')).toBeInTheDocument();
  });

  it('CasVerifierPanel supports step-by-step CAG solving via POST /cas/solve and switching back to verify mode', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          expression: 'x^2 - 5x + 6 = 0',
          mode: 'quadratic',
          steps: [
            'Identifier a = 1, b = -5, c = 6.',
            { title: 'Discriminant', description: 'Calculer Δ = (-5)² - 4·1·6 = 1', expression: 'Δ = 1 > 0' },
            'Calculer x₁ = (5 - 1)/2 = 2 et x₂ = (5 + 1)/2 = 3.',
          ],
          final_result: 'x ∈ {2 ; 3}',
          unit_dimension: 'L / T',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<CasVerifierPanel session={SESSION} />);

    fireEvent.click(screen.getByRole('button', { name: /Résoudre pas-à-pas \(CAG\)/i }));
    fireEvent.click(screen.getByRole('button', { name: 'x^2 - 5x + 6 = 0' }));
    fireEvent.click(screen.getByRole('button', { name: /^Résoudre pas-à-pas$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Résultat final : x ∈ \{2 ; 3\}/i)).toBeInTheDocument();
    });

    expect(String(fetchMock.mock.calls[0][0])).toContain('/cas/solve');
    expect(screen.getByText(/Identifier a = 1, b = -5, c = 6\./i)).toBeInTheDocument();
    expect(screen.getByText(/Calculer Δ = \(-5\)² - 4·1·6 = 1/i)).toBeInTheDocument();
    expect(screen.getByText(/Dimension SI : L \/ T/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Vérifier équivalence/i }));
    expect(screen.getByRole('button', { name: /Vérifier l’équivalence/i })).toBeInTheDocument();
  });
});
