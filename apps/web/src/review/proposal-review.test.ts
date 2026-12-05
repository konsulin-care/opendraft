/**
 * Proposal context tests: the head sha and commit shas of one proposal loaded
 * through the BFF, and the reader path that opens its review.
 */
import { describe, expect, it, vi } from 'vitest';

import { loadProposalContext, proposalReviewPath } from './proposal-review';

const HEAD = 'a'.repeat(40);
const MERGE_SHA = 'b'.repeat(40);

/** Build a minimal fetch Response double. */
function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

/** A proposal payload with number 7 and the given head sha. */
function proposalPayload() {
  return [
    {
      number: 7,
      title: 'Review session for intro',
      author: 'ada',
      headRef: 'od-ada/review-20260101-120000',
      headLabel: 'ada:od-ada/review-20260101-120000',
      headSha: HEAD,
      baseSha: MERGE_SHA,
      url: 'https://github.example/octocat/draft/pull/7',
    },
    {
      number: 9,
      title: 'Other proposal',
      author: 'budi',
      headRef: 'od-budi/review-20260102-120000',
      headLabel: 'budi:od-budi/review-20260102-120000',
      headSha: 'c'.repeat(40),
      baseSha: 'd'.repeat(40),
      url: 'https://github.example/octocat/draft/pull/9',
    },
  ];
}

describe('loadProposalContext', () => {
  it('returns the head sha, base sha and the set of proposal commit shas', async () => {
    const fetchFn = vi.fn(async (path: string) =>
      path.endsWith('/commits')
        ? response({ shas: [HEAD, MERGE_SHA] })
        : response(proposalPayload()),
    );

    const context = await loadProposalContext(
      { owner: 'octocat', repo: 'draft', fetchFn: fetchFn as unknown as typeof fetch },
      7,
    );

    expect(context.headSha).toBe(HEAD);
    expect(context.baseSha).toBe(MERGE_SHA);
    expect(context.commitShas).toBeInstanceOf(Set);
    expect([...context.commitShas].sort()).toEqual([HEAD, MERGE_SHA].sort());
    expect(fetchFn).toHaveBeenCalledWith('/@api/repos/octocat/draft/proposals', {
      credentials: 'same-origin',
    });
    expect(fetchFn).toHaveBeenCalledWith('/@api/repos/octocat/draft/proposals/7/commits', {
      credentials: 'same-origin',
    });
  });

  it('throws when the proposal is not open', async () => {
    const fetchFn = vi.fn(async (path: string) =>
      path.endsWith('/commits') ? response({ shas: [] }) : response(proposalPayload()),
    );

    await expect(
      loadProposalContext(
        { owner: 'octocat', repo: 'draft', fetchFn: fetchFn as unknown as typeof fetch },
        404,
      ),
    ).rejects.toThrow('Proposal 404 is not open');
  });
});

describe('proposalReviewPath', () => {
  it('builds the reader path of the proposal review', () => {
    expect(proposalReviewPath('o', 'r', HEAD, 7)).toBe(`/o/r/tree/${HEAD}?review=7`);
  });
});
