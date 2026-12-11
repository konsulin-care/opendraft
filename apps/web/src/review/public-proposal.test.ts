/**
 * Public proposal context tests: anonymous viewers build a proposal context
 * from the public pull and compare endpoints, and the any-viewer loader falls
 * back to that path when the BFF answers 401.
 */
import { describe, expect, it, vi } from 'vitest';

import { loadProposalContextAnyViewer, loadPublicProposalContext } from './public-proposal';

const OWNER = 'konsulin-care';
const REPO = 'citizen-science';
const HEAD = 'a'.repeat(40);
const MERGE_SHA = 'b'.repeat(40);
const COMMIT_ONE = 'c'.repeat(40);
const COMMIT_TWO = 'd'.repeat(40);

/** Build a minimal fetch Response double. */
function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    json: async () => body,
  } as unknown as Response;
}

const PULL_BODY = {
  state: 'open',
  head: { sha: HEAD, ref: 'feedback/round-1' },
  base: { ref: 'main' },
};

const COMPARE_BODY = {
  merge_base_commit: { sha: MERGE_SHA },
  commits: [{ sha: COMMIT_ONE }, { sha: COMMIT_TWO }],
  total_commits: 2,
  files: [],
};

/** Route a fetch double to the public pull and compare payloads. */
function publicFetch(pull: unknown = PULL_BODY) {
  return vi.fn(async (url: string) =>
    url.includes('/pulls/')
      ? response(pull)
      : response(COMPARE_BODY),
  ) as unknown as typeof fetch;
}

describe('loadPublicProposalContext', () => {
  it('returns head sha, merge-base sha and commit shas of an open pull request', async () => {
    const fetchFn = publicFetch();

    const context = await loadPublicProposalContext(OWNER, REPO, 12, fetchFn);

    expect(context.headSha).toBe(HEAD);
    expect(context.baseSha).toBe(MERGE_SHA);
    expect(context.commitShas).toBeInstanceOf(Set);
    expect([...context.commitShas].sort()).toEqual([COMMIT_ONE, COMMIT_TWO].sort());
  });

  it('rejects a pull request that is not open', async () => {
    const fetchFn = publicFetch({ ...PULL_BODY, state: 'closed' });

    await expect(
      loadPublicProposalContext(OWNER, REPO, 12, fetchFn),
    ).rejects.toThrow('Proposal 12 is not open');
  });
});

describe('loadProposalContextAnyViewer', () => {
  it('falls back to the public context when the BFF answers 401', async () => {
    const fetchFn = vi.fn(async (url: string) => {
      if (url.startsWith('/@api/')) {
        return response({ error: 'unauthenticated' }, 401);
      }
      return url.includes('/pulls/') ? response(PULL_BODY) : response(COMPARE_BODY);
    }) as unknown as typeof fetch;

    const context = await loadProposalContextAnyViewer(OWNER, REPO, 12, fetchFn);

    expect(context.headSha).toBe(HEAD);
    expect(context.baseSha).toBe(MERGE_SHA);
    expect([...context.commitShas].sort()).toEqual([COMMIT_ONE, COMMIT_TWO].sort());
  });
});
