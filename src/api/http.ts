/**
 * Thin fetch wrapper: abort support, bounded retries with backoff for transient failures,
 * Open-Meteo error objects, 429 / daily-limit handling and rate-limit header tracking.
 */
import { createStore } from 'zustand/vanilla';

export type ApiErrorKind =
  | 'rate-limit'
  | 'daily-limit'
  | 'bad-request'
  | 'not-found'
  | 'server'
  | 'network'
  | 'validation'
  | 'aborted';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  readonly retryAfter: number | null;

  constructor(kind: ApiErrorKind, message: string, status: number | null = null, retryAfter: number | null = null) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export interface RateLimitState {
  /** Remaining weighted calls in the current window, if reported. */
  remaining: number | null;
  limit: number | null;
  /** Unix seconds when the current window resets. */
  resetAt: number | null;
  windowSeconds: number | null;
  /** Total weighted cost spent in this browser session. */
  sessionCost: number;
  /** Set when the API reported the daily limit; requests are paused until this time. */
  blockedUntil: number | null;
  lastError: string | null;
}

export const rateLimitStore = createStore<RateLimitState>(() => ({
  remaining: null,
  limit: null,
  resetAt: null,
  windowSeconds: null,
  sessionCost: 0,
  blockedUntil: null,
  lastError: null,
}));

function readNumberHeader(headers: Headers, name: string): number | null {
  const v = headers.get(name);
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function recordRateLimit(headers: Headers): void {
  const cost = readNumberHeader(headers, 'x-ratelimit-cost');
  const remaining = readNumberHeader(headers, 'x-ratelimit-remaining');
  const limit = readNumberHeader(headers, 'x-ratelimit-limit');
  const resetAt = readNumberHeader(headers, 'x-ratelimit-reset');
  const windowSeconds = readNumberHeader(headers, 'x-ratelimit-window');
  if (cost === null && remaining === null) return;
  rateLimitStore.setState((s) => ({
    remaining: remaining ?? s.remaining,
    limit: limit ?? s.limit,
    resetAt: resetAt ?? s.resetAt,
    windowSeconds: windowSeconds ?? s.windowSeconds,
    sessionCost: s.sessionCost + (cost ?? 0),
  }));
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ApiError('aborted', 'Request aborted'));
      return;
    }
    const id = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(id);
        reject(new ApiError('aborted', 'Request aborted'));
      },
      { once: true },
    );
  });
}

function nextUtcMidnight(nowSec: number): number {
  return Math.ceil(nowSec / 86400) * 86400;
}

export interface FetchOptions {
  signal?: AbortSignal;
  /** Retries for network / 5xx errors (default 2). */
  retries?: number;
  /** Whether Open-Meteo rate-limit headers should be tracked (default true). */
  trackRateLimit?: boolean;
  fetchImpl?: typeof fetch;
}

export async function fetchJson(url: string, options: FetchOptions = {}): Promise<unknown> {
  const { signal, retries = 2, trackRateLimit = true, fetchImpl = fetch } = options;
  const blockedUntil = rateLimitStore.getState().blockedUntil;
  if (trackRateLimit && blockedUntil !== null && Date.now() / 1000 < blockedUntil) {
    throw new ApiError('daily-limit', 'Daily API request limit reached; paused until it resets.', 429);
  }

  let attempt = 0;
  for (;;) {
    let response: Response;
    try {
      response = await fetchImpl(url, { signal, headers: { Accept: 'application/json' } });
    } catch (err) {
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new ApiError('aborted', 'Request aborted');
      }
      if (attempt < retries) {
        await sleep(600 * 2 ** attempt, signal);
        attempt++;
        continue;
      }
      throw new ApiError('network', err instanceof Error ? err.message : 'Network error');
    }

    if (trackRateLimit) recordRateLimit(response.headers);

    if (response.ok) {
      try {
        return await response.json();
      } catch {
        throw new ApiError('validation', 'Response was not valid JSON', response.status);
      }
    }

    let reason = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { reason?: unknown };
      if (body && typeof body.reason === 'string') reason = body.reason;
    } catch {
      /* body was not JSON */
    }

    if (response.status === 429) {
      const retryAfter = readNumberHeader(response.headers, 'retry-after');
      if (/daily/i.test(reason)) {
        rateLimitStore.setState({ blockedUntil: nextUtcMidnight(Date.now() / 1000), lastError: reason });
        throw new ApiError('daily-limit', reason, 429, retryAfter);
      }
      rateLimitStore.setState({ lastError: reason });
      if (attempt < retries && retryAfter !== null && retryAfter <= 20) {
        await sleep(retryAfter * 1000, signal);
        attempt++;
        continue;
      }
      throw new ApiError('rate-limit', reason, 429, retryAfter);
    }
    if (response.status >= 500 && attempt < retries) {
      await sleep(800 * 2 ** attempt, signal);
      attempt++;
      continue;
    }
    if (response.status === 404) throw new ApiError('not-found', reason, 404);
    if (response.status >= 500) throw new ApiError('server', reason, response.status);
    throw new ApiError('bad-request', reason, response.status);
  }
}
