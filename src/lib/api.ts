import type { CourseId, GameBest, LessonProgress, SessionEntry } from '../types';

/**
 * Same-origin client for the Keystra accounts + cloud history API.
 *
 * The static GitHub Pages build has no backend, so `apiAvailable()` lets the
 * app stay in local-only mode there without issuing doomed network requests.
 */

export interface ApiUser {
  id: string;
  email: string;
  name: string;
  createdAt: number;
  isAdmin: boolean;
}

export interface CloudProfile {
  name: string;
  activeCourse: CourseId;
  joinedAt: number;
}

export interface CloudProgress {
  userId: string;
  createdAt: number;
  updatedAt: number;
  xp: number;
  lessons: Record<string, LessonProgress>;
  sessions: SessionEntry[];
  activity: Record<string, number>;
  keyErrors: Record<string, number>;
  gameBest: Record<string, GameBest>;
  profile: CloudProfile;
}

export type CloudSnapshot = Omit<CloudProgress, 'userId' | 'createdAt' | 'updatedAt'>;

export type MeResponse =
  | { authenticated: false }
  | { authenticated: true; user: ApiUser; progress: CloudProgress };

export interface AuthResponse {
  user: ApiUser;
  progress: CloudProgress;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  name: string;
  createdAt: number | null;
  lastLoginAt: number | null;
  updatedAt: number | null;
  isAdmin: boolean;
  xp: number;
  lessonsCompleted: number;
  totalStars: number;
  sessions: number;
  bestWpm: number;
  practiceSeconds: number;
}

export interface AdminTotals {
  users: number;
  sessions: number;
  lessonsCompleted: number;
  totalXp: number;
  activeLearners: number;
}

export interface AdminOverview {
  users: AdminUserSummary[];
  totals: AdminTotals;
}

export interface AdminHistory {
  user: AdminUserSummary;
  progress: CloudProgress;
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 0, code = 'error') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }

  get unavailable(): boolean {
    return this.status === 0;
  }
}

/** Accounts and sync only exist on the canonical Vercel host (or local dev). */
export function apiAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const { protocol, hostname } = window.location;
  if (protocol !== 'http:' && protocol !== 'https:') return false;
  if (hostname === 'github.io' || hostname.endsWith('.github.io')) return false;
  return true;
}

function networkError(): ApiError {
  return new ApiError('Cloud sync is not available right now. Check your connection and try again.', 0, 'network');
}

async function request<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  let payload: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: payload,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    throw networkError();
  }

  const contentType = response.headers.get('content-type') ?? '';
  const text = await response.text();
  let data: unknown = null;
  if (contentType.toLowerCase().includes('application/json')) {
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
  }

  if (data === null || typeof data !== 'object') {
    // A static host answers unknown paths with index.html (or a 404 HTML page).
    throw new ApiError('Cloud sync is not available on this host.', 0, 'unavailable');
  }

  if (!response.ok) {
    const record = data as { error?: unknown; code?: unknown };
    const message = typeof record.error === 'string' && record.error ? record.error : 'Something went wrong. Please try again.';
    const code = typeof record.code === 'string' && record.code ? record.code : 'error';
    throw new ApiError(message, response.status, code);
  }

  return data as T;
}

export function apiMe(): Promise<MeResponse> {
  return request<MeResponse>('/api/auth/me', { method: 'GET' });
}

export function apiRegister(input: { name?: string; email: string; password: string }): Promise<AuthResponse> {
  return request<AuthResponse>('/api/auth/register', { method: 'POST', body: input });
}

export function apiLogin(input: { email: string; password: string }): Promise<AuthResponse> {
  return request<AuthResponse>('/api/auth/login', { method: 'POST', body: input });
}

export function apiLogout(): Promise<{ ok: true }> {
  return request<{ ok: true }>('/api/auth/logout', { method: 'POST', body: {} });
}

export function apiPutProgress(progress: CloudSnapshot): Promise<{ progress: CloudProgress }> {
  return request<{ progress: CloudProgress }>('/api/progress', { method: 'PUT', body: { progress } });
}

export function apiClearProgress(): Promise<{ ok: true }> {
  return request<{ ok: true }>('/api/progress', { method: 'DELETE', body: {} });
}

export function apiAdminOverview(): Promise<AdminOverview> {
  return request<AdminOverview>('/api/admin/overview', { method: 'GET' });
}

export function apiAdminHistory(userId: string): Promise<AdminHistory> {
  return request<AdminHistory>(`/api/admin/history?userId=${encodeURIComponent(userId)}`, { method: 'GET' });
}
