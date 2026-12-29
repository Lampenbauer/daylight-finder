import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, fetchJson, rateLimitStore } from './http';

function response(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

describe('fetchJson', () => {
  beforeEach(() => {
    rateLimitStore.setState({ blockedUntil: null, sessionCost: 0, remaining: null, lastError: null });
  });

  it('records rate-limit headers', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response(200, { ok: 1 }, { 'x-ratelimit-cost': '1.6', 'x-ratelimit-remaining': '598.4', 'x-ratelimit-limit': '600' }),
    );
    await fetchJson('https://x', { fetchImpl });
    expect(rateLimitStore.getState().remaining).toBeCloseTo(598.4);
    expect(rateLimitStore.getState().sessionCost).toBeCloseTo(1.6);
  });

  it('pauses all requests after the daily limit error until UTC midnight', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response(429, { error: true, reason: 'Daily API request limit exceeded. Please try again tomorrow.' }),
    );
    await expect(fetchJson('https://x', { fetchImpl })).rejects.toMatchObject({ kind: 'daily-limit' });
    expect(rateLimitStore.getState().blockedUntil).not.toBeNull();
    await expect(fetchJson('https://x', { fetchImpl })).rejects.toBeInstanceOf(ApiError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('reports minutely rate limits without retrying when Retry-After is long', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(429, { error: true, reason: 'Too many requests' }, { 'retry-after': '60' }));
    await expect(fetchJson('https://x', { fetchImpl })).rejects.toMatchObject({ kind: 'rate-limit', retryAfter: 60 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('surfaces Open-Meteo error reasons for bad requests', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(400, { error: true, reason: 'Cannot initialize WeatherVariable' }));
    await expect(fetchJson('https://x', { fetchImpl })).rejects.toMatchObject({ kind: 'bad-request', message: 'Cannot initialize WeatherVariable' });
  });

  it('retries transient server errors', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(502, {})).mockResolvedValueOnce(response(200, { ok: 2 }));
    const p = fetchJson('https://x', { fetchImpl });
    await vi.runAllTimersAsync();
    await expect(p).resolves.toEqual({ ok: 2 });
    vi.useRealTimers();
  });
});
