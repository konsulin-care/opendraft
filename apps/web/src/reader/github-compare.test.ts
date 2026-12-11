import { describe, expect, it, vi } from 'vitest';
import { compareRefs, loadPublicPull, RateLimitedError } from './github-compare';

const OWNER = 'konsulin-care';
const REPO = 'citizen-science';
const BASE = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const HEAD = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

const COMPARE_BODY = {
  merge_base_commit: { sha: 'base-sha' },
  commits: [{ sha: 'one' }, { sha: 'two' }],
  total_commits: 2,
  files: [
    { filename: 'manuscripts/chapter.qmd', status: 'modified' },
    { filename: 'README.md', status: 'added' },
  ],
};

const PULL_BODY = {
  state: 'open',
  head: { sha: HEAD, ref: 'feedback/round-1' },
  base: { ref: 'main' },
};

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

describe('compareRefs', () => {
  it('requests the compare endpoint and maps the response', async () => {
    const fetchFn = vi.fn(async () => jsonResponse(COMPARE_BODY));

    const result = await compareRefs(
      OWNER,
      REPO,
      BASE,
      HEAD,
      fetchFn as unknown as typeof fetch,
    );

    expect(result).toEqual({
      mergeBaseSha: 'base-sha',
      commits: ['one', 'two'],
      totalCommits: 2,
      files: [
        { path: 'manuscripts/chapter.qmd', status: 'modified' },
        { path: 'README.md', status: 'added' },
      ],
    });
    expect(fetchFn).toHaveBeenCalledWith(
      `https://api.github.com/repos/${OWNER}/${REPO}/compare/${BASE}...${HEAD}`,
      { headers: { Accept: 'application/vnd.github+json' } },
    );
  });

  it('throws RateLimitedError on a 403 with exhausted quota', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ message: 'rate limited' }, 403, { 'x-ratelimit-remaining': '0' }),
    );

    await expect(
      compareRefs(OWNER, REPO, BASE, HEAD, fetchFn as unknown as typeof fetch),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });
});

describe('loadPublicPull', () => {
  it('requests the pull endpoint and returns state and refs', async () => {
    const fetchFn = vi.fn(async () => jsonResponse(PULL_BODY));

    const pull = await loadPublicPull(OWNER, REPO, 12, fetchFn as unknown as typeof fetch);

    expect(pull).toEqual({
      state: 'open',
      headSha: HEAD,
      headRef: 'feedback/round-1',
      baseRef: 'main',
    });
    expect(fetchFn).toHaveBeenCalledWith(
      `https://api.github.com/repos/${OWNER}/${REPO}/pulls/12`,
      { headers: { Accept: 'application/vnd.github+json' } },
    );
  });

  it('throws RateLimitedError on a 403 with exhausted quota', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ message: 'rate limited' }, 403, { 'x-ratelimit-remaining': '0' }),
    );

    await expect(
      loadPublicPull(OWNER, REPO, 12, fetchFn as unknown as typeof fetch),
    ).rejects.toBeInstanceOf(RateLimitedError);
  });
});
