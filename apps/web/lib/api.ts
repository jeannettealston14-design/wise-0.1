/**
 * Typed REST + SSE client for Agent Pédagogique Multimodal v2.0 API.
 * Strictly passes Bearer JWT + credentials: 'include' for HttpOnly cookie support;
 * stores session in memory + sessionStorage (never localStorage) and transparently
 * refreshes expired access tokens via /auth/refresh.
 */

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';

const SESSION_STORAGE_KEY = 'apm_session_v2';

export interface UserSession {
  access_token: string;
  refresh_token?: string;
  user: {
    id: string;
    email: string;
    display_name: string;
    platform_role: 'learner' | 'teacher' | 'guardian' | 'admin';
    email_verified: boolean;
    requires_guardian_consent: boolean;
    active_org_id?: string | null;
  };
}

export interface CitationItem {
  id?: string;
  source_block_id: string;
  resource_id: string;
  resource_version_id: string;
  resource_title: string;
  version_no: number;
  page_number?: number | null;
  quote_text: string;
  relevance_score?: number | null;
  extraction_confidence?: number | null;
  uncertain_ocr_warning?: boolean;
  flagged_incorrect?: boolean;
}

export interface MasteryObjective {
  objective_id: string;
  course_id: string;
  course_title: string;
  objective_title: string;
  mastery_state: 'not_assessed' | 'to_review' | 'in_progress' | 'mastered' | 'revalidate';
  display_score: number | null;
  display_label: string;
  confidence_score: number;
  evidence_count: number;
  effective_evidence_weight: number;
  algorithm_version: string;
  next_review_at?: string | null;
  review_interval_days: number;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let memorySession: UserSession | null = null;
let refreshInFlight: Promise<UserSession | null> | null = null;
const sessionExpiredListeners = new Set<() => void>();
const sessionListeners = new Set<(session: UserSession | null) => void>();

export function subscribeSession(listener: (session: UserSession | null) => void): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

function notifySessionChange(session: UserSession | null): void {
  for (const listener of sessionListeners) {
    try {
      listener(session);
    } catch {
      // Ignore listener errors
    }
  }
}

export function onSessionExpired(listener: () => void): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

function notifySessionExpired(): void {
  for (const listener of sessionExpiredListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

export function getStoredSession(): UserSession | null {
  if (memorySession) return memorySession;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    memorySession = JSON.parse(raw) as UserSession;
    return memorySession;
  } catch {
    return null;
  }
}

export function saveSession(session: UserSession | null): void {
  memorySession = session;
  if (typeof window !== 'undefined') {
    try {
      // Ensure any legacy localStorage token is removed
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage access restrictions
    }
    try {
      if (!session) {
        window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHES' });
        }
        if ('caches' in window) {
          caches
            .keys()
            .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
            .catch(() => undefined);
        }
      } else {
        // Never persist refresh_token in sessionStorage; keep it in memory + HttpOnly cookie only
        const { refresh_token: _omitRefreshToken, ...persistedSession } = session;
        window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(persistedSession));
      }
    } catch {
      // Fallback to in-memory cache only
    }
  }
  notifySessionChange(session);
}

async function performRefresh(): Promise<UserSession | null> {
  const current = getStoredSession();
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          current?.refresh_token ? { refresh_token: current.refresh_token } : {}
        ),
      });
      if (!res.ok) {
        saveSession(null);
        notifySessionExpired();
        return null;
      }
      const data = (await res.json()) as Partial<UserSession>;
      const resolvedUser = data.user || current?.user;
      if (!data?.access_token || !resolvedUser) {
        saveSession(null);
        notifySessionExpired();
        return null;
      }
      const nextRefreshToken = data.refresh_token || current?.refresh_token;
      const updated: UserSession = {
        access_token: data.access_token,
        ...(nextRefreshToken ? { refresh_token: nextRefreshToken } : {}),
        user: resolvedUser,
      };
      saveSession(updated);
      return updated;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

const NO_REFRESH_PATHS = new Set([
  '/auth/refresh',
  '/auth/login',
  '/auth/register',
  '/auth/verify-email',
  '/auth/demo-login',
  '/auth/logout',
]);

export type ApiFetchOptions = RequestInit & {
  token?: string;
  orgId?: string | null;
  _retried?: boolean;
};

export async function apiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions = {}
): Promise<T> {
  const { token, orgId, headers, _retried, ...rest } = options;
  const h: Record<string, string> = {};
  if (!(rest.body instanceof FormData)) {
    h['Content-Type'] = 'application/json';
  }
  const activeToken = getStoredSession()?.access_token ?? token;
  if (activeToken) h['Authorization'] = `Bearer ${activeToken}`;
  if (orgId) h['X-Org-Id'] = orgId;
  Object.assign(h, headers as Record<string, string> | undefined);

  const res = await fetch(`${API_BASE}${path}`, {
    ...rest,
    credentials: 'include',
    headers: h,
  });

  if (res.status === 401 && !_retried && !NO_REFRESH_PATHS.has(path)) {
    const refreshed = await performRefresh();
    if (refreshed?.access_token) {
      return apiFetch<T>(path, {
        ...options,
        token: refreshed.access_token,
        _retried: true,
      });
    }
  }

  const text = await res.text();
  let parsed: { detail?: string } | null = null;
  try {
    parsed = text ? (JSON.parse(text) as { detail?: string }) : null;
  } catch {
    parsed = { detail: text };
  }
  if (!res.ok) {
    throw new ApiError(res.status, parsed?.detail || `Erreur HTTP ${res.status}`);
  }
  return parsed as T;
}

export async function apiDownloadBlob(path: string, token?: string, orgId?: string | null): Promise<Blob> {
  const activeToken = getStoredSession()?.access_token ?? token;
  const buildHeaders = (tok?: string) => {
    const h: Record<string, string> = {};
    if (tok) h['Authorization'] = `Bearer ${tok}`;
    if (orgId) h['X-Org-Id'] = orgId;
    return h;
  };

  let res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: buildHeaders(activeToken),
  });

  if (res.status === 401) {
    const refreshed = await performRefresh();
    if (refreshed?.access_token) {
      res = await fetch(`${API_BASE}${path}`, {
        credentials: 'include',
        headers: buildHeaders(refreshed.access_token),
      });
    }
  }

  if (!res.ok) {
    throw new ApiError(res.status, 'Téléchargement indisponible.');
  }
  return res.blob();
}

export interface StreamMeta {
  assistant_message_id?: string;
  mode_used?: string;
  decision?: string;
  evidence_score?: number;
  provider?: string;
  is_simulated?: boolean;
}

export interface StreamRetractPayload {
  message_id?: string;
  replacement?: string;
  content?: string;
  text?: string;
  reason?: string;
}

export interface StreamErrorPayload {
  detail?: string;
  message?: string;
  code?: string;
}

export interface StreamCallbacks {
  onMeta?: (meta: StreamMeta) => void;
  onToken?: (chunk: string) => void;
  onCitations?: (payload: { citations: CitationItem[]; warnings: string[] }) => void;
  onRetract?: (payload: StreamRetractPayload) => void;
  onError?: (payload: StreamErrorPayload) => void;
  onDone?: () => void;
}

export async function streamTutorMessage(
  conversationId: string,
  body: {
    content: string;
    mode: string;
    course_id?: string | null;
    resource_ids?: string[] | null;
    support_only?: boolean;
  },
  token: string,
  callbacks: StreamCallbacks,
  orgId?: string | null
): Promise<void> {
  const openStream = (bearer: string) => {
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${bearer}`,
      Accept: 'text/event-stream',
    };
    if (orgId) h['X-Org-Id'] = orgId;
    return fetch(`${API_BASE}/conversations/${conversationId}/messages/stream`, {
      method: 'POST',
      credentials: 'include',
      headers: h,
      body: JSON.stringify(body),
    });
  };

  const activeToken = getStoredSession()?.access_token ?? token;
  let res = await openStream(activeToken);
  if (res.status === 401) {
    const refreshed = await performRefresh();
    if (refreshed?.access_token) {
      res = await openStream(refreshed.access_token);
    }
  }

  if (!res.ok || !res.body) {
    const errTxt = await res.text();
    let msg = `Erreur SSE ${res.status}`;
    try {
      msg = (JSON.parse(errTxt) as { detail?: string })?.detail || msg;
    } catch {
      // Keep default status error message
    }
    throw new ApiError(res.status, msg);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const dispatchFrame = (frame: string) => {
    let dataLine = '';
    let currentEvent = 'message';
    for (const line of frame.split(/\r?\n/)) {
      if (line.startsWith('event:')) currentEvent = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
    }
    if (!dataLine) return;
    try {
      const parsed = JSON.parse(dataLine);
      if (currentEvent === 'meta') callbacks.onMeta?.(parsed as StreamMeta);
      else if (currentEvent === 'token') callbacks.onToken?.(String(parsed.text || ''));
      else if (currentEvent === 'citations') callbacks.onCitations?.(parsed);
      else if (currentEvent === 'retract') callbacks.onRetract?.(parsed as StreamRetractPayload);
      else if (currentEvent === 'error') callbacks.onError?.(parsed as StreamErrorPayload);
      else if (currentEvent === 'done') callbacks.onDone?.();
    } catch {
      // Ignore non-JSON heartbeat frames
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      if (buffer.trim()) {
        dispatchFrame(buffer);
      }
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop() || '';

    for (const frame of frames) {
      dispatchFrame(frame);
    }
  }
}
