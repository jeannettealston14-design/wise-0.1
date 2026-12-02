import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  CompositionApcView,
  ConcoursStudio,
  MultiPagePhotoUpload,
} from '@/features/concours';
import type { UserSession } from '@/lib/api';

const demoSession: UserSession = {
  access_token: 'tok-b4',
  refresh_token: 'ref-b4',
  user: {
    id: 'u-b4',
    email: 'b4@lycee.cm',
    display_name: 'Kamel',
    platform_role: 'learner',
    email_verified: true,
    requires_guardian_consent: false,
    active_org_id: null,
  },
};

describe('Lot B4 — Concours Negative Marking, 8-Page Copy Upload & APC 4 Criteria', () => {
  it('renders Concours negative-marking (+1 / -0.25 / 0) and blank choice option', () => {
    render(
      <ConcoursStudio
        session={demoSession}
        questions={[{ id: 'q1', prompt: 'Résultat ?', choices: ['A', 'B', 'C'] }]}
      />
    );
    expect(screen.getByText(/Barème \+1 \/ -0,25 \/ 0/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Laisser blanc \(0 pt\)/i })).toBeInTheDocument();
  });

  it('rejects uploading more than 8 handwritten copy pages', () => {
    const { container } = render(
      <MultiPagePhotoUpload session={demoSession} compositionId="comp-1" />
    );
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const nineFiles = Array.from({ length: 9 }, (_, i) =>
      new File(['png'], `page-${i + 1}.png`, { type: 'image/png' })
    );
    fireEvent.change(input, { target: { files: nineFiles } });
    expect(screen.getByRole('alert')).toHaveTextContent(/Maximum 8 pages autorisées/i);
  });

  it('displays all 4 official APC criteria and mandatory indicative human-review banner', () => {
    render(
      <CompositionApcView
        criteria={{ pertinence: 4.5, correction: 4.0, coherence: 3.5, perfectionnement: 3.0 }}
        totalOver20={15.0}
        lowOcrConfidence={true}
      />
    );
    expect(screen.getByText(/1\. Pertinence de la production/i)).toBeInTheDocument();
    expect(screen.getByText(/2\. Correction de l’utilisation des outils/i)).toBeInTheDocument();
    expect(screen.getByText(/3\. Cohérence du raisonnement/i)).toBeInTheDocument();
    expect(screen.getByText(/4\. Critère de perfectionnement/i)).toBeInTheDocument();
    expect(screen.getByText(/Correction indicative — révision humaine recommandée/i)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/Confiance OCR faible/i);
  });
});
