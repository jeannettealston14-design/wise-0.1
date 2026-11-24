/**
 * Typed REST + SSE client for Agent Pédagogique Multimodal v2.0 API.
 * Strictly passes Bearer JWT; never injects raw org_id privileges client-side.
 */

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';

export interface UserSession {
  access_token: string;
  refresh_token: string;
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

export function getStoredSession(): UserSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem('apm_session_v2');
    return raw ? (JSON.parse(raw) as UserSession) : null;
  } catch {
    return null;
  }
}

export function saveSession(session: UserSession | null): void {
  if (typeof window === 'undefined') return;
  if (!session) {
    window.localStorage.removeItem('apm_session_v2');
  } else {
    window.localStorage.setItem('apm_session_v2', JSON.stringify(session));
  }
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit & { token?: string; orgId?: string | null } = {}
): Promise<T> {
  const { token, orgId, headers, ...rest } = options;
  const h: Record<string, string> = {};
  if (!(rest.body instanceof FormData)) {
    h['Content-Type'] = 'application/json';
  }
  if (token) h['Authorization'] = `Bearer ${token}`;
  if (orgId) h['X-Org-Id'] = orgId;
  Object.assign(h, headers as Record<string, string> | undefined);

  const res = await fetch(`${API_BASE}${path}`, { ...rest, headers: h });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { detail: text };
  }
  if (!res.ok) {
    throw new ApiError(res.status, parsed?.detail || `Erreur HTTP ${res.status}`);
  }
  return parsed as T;
}

export interface StreamCallbacks {
  onMeta?: (meta: any) => void;
  onToken?: (chunk: string) => void;
  onCitations?: (payload: { citations: CitationItem[]; warnings: string[] }) => void;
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
  callbacks: StreamCallbacks
): Promise<void> {
  const res = await fetch(`${API_BASE}/conversations/${conversationId}/messages/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok || !res.body) {
    const errTxt = await res.text();
    let msg = `Erreur SSE ${res.status}`;
    try {
      msg = JSON.parse(errTxt)?.detail || msg;
    } catch {}
    throw new ApiError(res.status, msg);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let currentEvent = 'message';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() || '';

    for (const frame of frames) {
      let dataLine = '';
      currentEvent = 'message';
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) currentEvent = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      try {
        const parsed = JSON.parse(dataLine);
        if (currentEvent === 'meta') callbacks.onMeta?.(parsed);
        else if (currentEvent === 'token') callbacks.onToken?.(parsed.text || '');
        else if (currentEvent === 'citations') callbacks.onCitations?.(parsed);
        else if (currentEvent === 'done') callbacks.onDone?.();
      } catch {
        // Ignore non-JSON heartbeat frames
      }
    }
  }
}
