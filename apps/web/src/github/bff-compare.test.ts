/**
 * Compare client tests: upstream freshness lookup with ETag caching and
 * rate-limit mapping against an injectable fetch double.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCompareCache, fetchCompare } from './bff-compare';

/** Build a minimal fetch Response double carrying optional headers. */
function response(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  } as unknown as Response;
}

/** Cast a Vitest mock to the fetch signature expected by fetchCompare. */
function asFetch(fn: ReturnType<typeof vi.fn>): typeof fetch {
  return fn as unknown as typeof fetch;
}

const OK = {
  upstreamSha: 'upstream111',
  behindBy: 3,
  aheadBy: 1,
  mergeBaseSha: 'base222',
};

describe('fetchCompare requests', () => {
  beforeEach(() => {
    clearCompareCache();
  });

  it('requests the encoded compare path and returns the ok result', async () => {
    const fetchFn = vi.fn(async () => response(OK));

    await expect(fetchCompare('octo cat', 'dra/ft', 'main', 'octocat:od/ada', asFetch(fetchFn))).resolves.toEqual({
      kind: 'ok',
      ...OK,
    });

    expect(fetchFn).toHaveBeenCalledWith(
      '/@api/repos/octo%20cat/dra%2Fft/compare?base=main&head=octocat%3Aod%2Fada',
      { credentials: 'same-origin', cache: 'no-store' },
    );
  });

  it('sends the stored ETag and returns the cached result on a 304 answer', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(response(OK, 200, { etag: '"abc123"' }))
      .mockResolvedValueOnce(response(undefined, 304));

    const first = await fetchCompare('octocat', 'draft', 'main', 'abc', asFetch(fetchFn));
    const second = await fetchCompare('octocat', 'draft', 'main', 'abc', asFetch(fetchFn));

    expect(second).toEqual(first);
    expect(fetchFn).toHaveBeenLastCalledWith('/@api/repos/octocat/draft/compare?base=main&head=abc', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'If-None-Match': '"abc123"' },
    });
  });
});

describe('fetchCompare rate limiting and errors', () => {
  beforeEach(() => {
    clearCompareCache();
  });

  it('returns rate-limited with retryAfterMs from the Retry-After header', async () => {
    const fetchFn = vi.fn(async () => response({ error: 'rate_limited' }, 429, { 'retry-after': '42' }));

    await expect(fetchCompare('octocat', 'draft', 'main', 'abc', asFetch(fetchFn))).resolves.toEqual({
      kind: 'rate-limited',
      retryAfterMs: 42000,
    });
  });

  it('defaults the retry delay to 60 seconds when Retry-After is missing', async () => {
    const fetchFn = vi.fn(async () => response({ error: 'rate_limited' }, 429));

    await expect(fetchCompare('octocat', 'draft', 'main', 'abc', asFetch(fetchFn))).resolves.toEqual({
      kind: 'rate-limited',
      retryAfterMs: 60000,
    });
  });

  it('raises BffError for other non-2xx answers', async () => {
    const fetchFn = vi.fn(async () => response({ error: 'forbidden' }, 403));

    await expect(fetchCompare('octocat', 'draft', 'main', 'abc', asFetch(fetchFn))).rejects.toMatchObject({
      name: 'BffError',
      code: 'forbidden',
      status: 403,
    });
  });
});
