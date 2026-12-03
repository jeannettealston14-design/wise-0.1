import { apiFetch } from '@/lib/api';

export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
export const MAX_IMAGE_UPLOAD_BYTES = 50 * 1024 * 1024;
export const SYNC_UPLOAD_THRESHOLD_BYTES = 15 * 1024 * 1024;
const JOB_POLL_INTERVAL_MS = 1500;
const JOB_POLL_MAX_ATTEMPTS = 120;

export interface JobStatusResponse {
  id: string;
  status: string;
  progress_pct?: number | null;
  error_message?: string | null;
}

export interface UploadResourceResponse {
  resource_id?: string;
  version_id?: string;
  version_no?: number;
  job_id?: string;
  status?: string;
  async_fallback?: boolean;
  saved_to_personal_library?: boolean;
  ingestion?: { blocks_count?: number } | null;
}

export function validateUploadFileSize(file: File): string | null {
  if (file.type.startsWith('image/') && file.size > MAX_IMAGE_UPLOAD_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return `Image trop volumineuse (${sizeMb} Mo > limite 50 Mo). Veuillez compresser cette image.`;
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return `Fichier trop volumineux (${sizeMb} Mo > limite 200 Mo). Veuillez découper ou compresser ce document.`;
  }
  return null;
}

export async function pollIngestionJobUntilSettled(
  jobId: string,
  options: {
    token: string;
    orgId?: string | null;
    isCancelled?: () => boolean;
    onProgress?: (pct: number) => void;
    intervalMs?: number;
    maxAttempts?: number;
  }
): Promise<{ status: 'succeeded' | 'cancelled'; job?: JobStatusResponse }> {
  const intervalMs = options.intervalMs ?? JOB_POLL_INTERVAL_MS;
  const maxAttempts = options.maxAttempts ?? JOB_POLL_MAX_ATTEMPTS;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (options.isCancelled?.()) {
      return { status: 'cancelled' };
    }
    const job = await apiFetch<JobStatusResponse>(`/jobs/${jobId}`, {
      token: options.token,
      orgId: options.orgId,
    });
    if (options.isCancelled?.()) {
      return { status: 'cancelled' };
    }
    if (typeof job.progress_pct === 'number') {
      options.onProgress?.(job.progress_pct);
    }
    if (job.status === 'succeeded') {
      return { status: 'succeeded', job };
    }
    if (job.status === 'failed' || job.status === 'dead_lettered') {
      throw new Error(job.error_message || "Échec de l'indexation asynchrone du document.");
    }
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, intervalMs);
    });
  }

  throw new Error(
    "L'indexation en arrière-plan prend plus de temps que prévu. Le document apparaîtra dans votre bibliothèque dès qu'elle sera terminée."
  );
}
