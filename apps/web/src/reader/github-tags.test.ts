import { describe, expect, it, vi } from 'vitest';
import { listTagRefs, listTags, RateLimitedError } from './github-tags';

const OWNER = 'konsulin-care';
const REPO = 'citizen-science';

/**
 * Build a minimal fetch Response double.
 *
 * @param body - JSON body returned by `json()`.
 * @param status - HTTP status.
 * @param headers - Optional response headers.
 * @returns The response double.
 */
function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    json: async () => body,
  } as unknown as Response;
}

const TAGS_BODY = [
  { name: 'v1.2.0', commit: { sha: 'sha-120' } },
  { name: 'draft-preview', commit: { sha: 'sha-draft' } },
  { name: 'v1.1.0', commit: { sha: 'sha-110' } },
  { name: 'v1.0.0', commit: { sha: 'sha-100' } },
];

describe('listTagRefs', () => {
  it('returns the name and commit sha of every version tag, newest first', async () => {
    const fetchFn = vi.fn(async () => jsonResponse(TAGS_BODY));

    const tags = await listTagRefs(OWNER, REPO, fetchFn as unknown as typeof fetch);

    expect(tags).toEqual([
      { name: 'v1.2.0', sha: 'sha-120' },
      { name: 'v1.1.0', sha: 'sha-110' },
      { name: 'v1.0.0', sha: 'sha-100' },
    ]);
    expect(fetchFn).toHaveBeenCalledWith(
      `https://api.github.com/repos/${OWNER}/${REPO}/tags?per_page=100`,
      { headers: { Accept: 'application/vnd.github+json' } },
    );
  });

  it('throws RateLimitedError when the anonymous limit is exhausted', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ message: 'rate limited' }, 403, { 'x-ratelimit-remaining': '0' }),
    );

    await expect(
      listTagRefs(OWNER, REPO, fetchFn as unknown as typeof fetch),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });
});

describe('listTags', () => {
  it('returns the version tag names from the tags API', async () => {
    const fetchFn = vi.fn(async () => jsonResponse(TAGS_BODY));

    const tags = await listTags(OWNER, REPO, fetchFn as unknown as typeof fetch);

    expect(tags).toEqual(['v1.2.0', 'v1.1.0', 'v1.0.0']);
  });

  it('throws RateLimitedError when the anonymous limit is exhausted', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ message: 'rate limited' }, 403, { 'x-ratelimit-remaining': '0' }),
    );

    await expect(
      listTags(OWNER, REPO, fetchFn as unknown as typeof fetch),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });
});
