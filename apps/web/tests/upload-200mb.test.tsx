import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LibraryAndViewer } from '@/features/LibraryAndViewer';
import type { UserSession } from '@/lib/api';

const LEARNER_SESSION: UserSession = {
  access_token: 'tok-upload-200',
  refresh_token: 'ref-upload-200',
  user: {
    id: 'u-upload-1',
    email: 'eleve@lycee.cm',
    display_name: 'Kamel B.',
    platform_role: 'learner',
    email_verified: true,
    requires_guardian_consent: false,
    active_org_id: 'org-1',
  },
};

describe('Upload 200 Mo & Async Job Polling in LibraryAndViewer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('displays 200 Mo and 1 000 pages limits in the upload instructions', () => {
    render(
      <LibraryAndViewer
        session={LEARNER_SESSION}
        courses={[{ id: 'c1', title: 'Physique' }]}
        resources={[]}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />
    );

    expect(screen.getByText(/PDF \(≤ 1 000 p\. \/ 200 Mo\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Word DOCX, PowerPoint PPTX, Excel XLSX, TXT\/Markdown\/CSV \(≤ 200 Mo\)/i)).toBeInTheDocument();
  });

  it('rejects files exceeding 200 Mo client-side without calling fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(
      <LibraryAndViewer
        session={LEARNER_SESSION}
        courses={[{ id: 'c1', title: 'Physique' }]}
        resources={[]}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />
    );

    const input = screen.getByLabelText(/Fichier à importer/i) as HTMLInputElement;
    const oversizedFile = new File(['x'], 'manuel_geometrie.pdf', { type: 'application/pdf' });
    Object.defineProperty(oversizedFile, 'size', { value: 205 * 1024 * 1024 });

    fireEvent.change(input, { target: { files: [oversizedFile] } });
    fireEvent.submit(screen.getByRole('button', { name: /Importer et indexer/i }).closest('form')!);

    expect(await screen.findByText(/Fichier trop volumineux \(205\.0 Mo > limite 200 Mo\)/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('switches uploads over 15 Mo to process_sync=false and polls /jobs/{id} until succeeded', async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    let uploadedProcessSync = '';

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/resources/upload')) {
        const fd = init?.body as FormData;
        uploadedProcessSync = String(fd.get('process_sync'));
        return Promise.resolve(
          new Response(
            JSON.stringify({
              resource_id: 'res-25mb',
              version_no: 1,
              job_id: 'job-25mb',
              status: 'queued',
              async_fallback: true,
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (target.endsWith('/jobs/job-25mb')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ id: 'job-25mb', status: 'succeeded', progress_pct: 100 }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <LibraryAndViewer
        session={LEARNER_SESSION}
        courses={[{ id: 'c1', title: 'Physique' }]}
        resources={[]}
        onRefresh={onRefresh}
      />
    );

    const input = screen.getByLabelText(/Fichier à importer/i) as HTMLInputElement;
    const largeFile = new File(['%PDF-1.7'], 'grand_cours.pdf', { type: 'application/pdf' });
    Object.defineProperty(largeFile, 'size', { value: 25 * 1024 * 1024 });

    fireEvent.change(input, { target: { files: [largeFile] } });
    fireEvent.submit(screen.getByRole('button', { name: /Importer et indexer/i }).closest('form')!);

    await waitFor(() => {
      expect(uploadedProcessSync).toBe('false');
      expect(onRefresh).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText(/Support importé et indexé \(v1\)/i)).toBeInTheDocument();
  });
});
