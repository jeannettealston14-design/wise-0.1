import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthView } from '@/components/AuthView';
import { AppShell } from '@/components/AppShell';
import type { UserSession } from '@/lib/api';

describe('Agent Pedagogique Multimodal v2.0 — Frontend Core Flows', () => {
  it('renders login and switches to validated French registration form with age_band & country', () => {
    render(<AuthView onAuthenticated={vi.fn()} />);
    expect(screen.getByText('Agent Pédagogique Multimodal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Créer un compte' }));
    expect(screen.getByLabelText("Tranche d'âge")).toBeInTheDocument();
    expect(screen.getByLabelText('Pays')).toBeInTheDocument();
  });

  it('shows minor consent banner and hides admin tab for learner role', () => {
    const minorSession: UserSession = {
      access_token: 'tok',
      refresh_token: 'ref',
      user: {
        id: 'u1',
        email: 'mineur@lycee.cm',
        display_name: 'Junior M.',
        platform_role: 'learner',
        email_verified: true,
        requires_guardian_consent: true,
      },
    };
    render(
      <AppShell
        session={minorSession}
        activeTab="dashboard"
        onSelectTab={vi.fn()}
        onLogout={vi.fn()}
        llmSimulated={true}
      >
        <div>Contenu test</div>
      </AppShell>
    );
    expect(screen.getByText(/Protection mineur/i)).toBeInTheDocument();
    expect(screen.getByText(/mock-pedagogical-v2/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Administration' })).not.toBeInTheDocument();
  });
});
