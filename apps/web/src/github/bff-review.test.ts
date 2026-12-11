/**
 * Review client tests: pull request merge, proposal listing and proposal
 * commits against an injectable fetch double.
 */
import { describe, expect, it, vi } from 'vitest';
import { BffError } from './bff-http';
import { announceRound, createTag, listProposals, mergePull, proposalCommits } from './bff-review';

/** Build a minimal fetch Response double. */
function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

const HEAD = 'a'.repeat(40);
const MERGE_SHA = 'b'.repeat(40);

describe('mergePull', () => {
  it('posts the head sha and returns the merge commit sha', async () => {
    const fetchFn = vi.fn(async () => response({ merged: true, sha: MERGE_SHA }));

    await expect(
      mergePull('octocat', 'draft', 7, HEAD, fetchFn as unknown as typeof fetch),
    ).resolves.toEqual({ kind: 'merged', sha: MERGE_SHA });

    expect(fetchFn).toHaveBeenCalledWith('/@api/repos/octocat/draft/pulls/7/merge', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sha: HEAD }),
    });
  });

  it('returns not-mergeable for the not_mergeable 409 code', async () => {
    const fetchFn = vi.fn(async () => response({ error: 'not_mergeable' }, 409));

    await expect(
      mergePull('octocat', 'draft', 7, HEAD, fetchFn as unknown as typeof fetch),
    ).resolves.toEqual({ kind: 'not-mergeable' });
  });

  it('returns head-moved for the head_moved 409 code', async () => {
    const fetchFn = vi.fn(async () => response({ error: 'head_moved' }, 409));

    await expect(
      mergePull('octocat', 'draft', 7, HEAD, fetchFn as unknown as typeof fetch),
    ).resolves.toEqual({ kind: 'head-moved' });
  });

  it('rethrows other BFF errors', async () => {
    const fetchFn = vi.fn(async () => response({ error: 'forbidden' }, 403));

    await expect(
      mergePull('octocat', 'draft', 7, HEAD, fetchFn as unknown as typeof fetch),
    ).rejects.toBeInstanceOf(BffError);
  });
});

describe('announceRound', () => {
  it('posts reviewers and body to the pull round endpoint', async () => {
    const fetchFn = vi.fn(async () => response({}, 201));

    await expect(
      announceRound(
        'octocat',
        'draft',
        7,
        { reviewers: ['@ada', 'Supervisor Sam'], body: 'Round 2 brief' },
        fetchFn as unknown as typeof fetch,
      ),
    ).resolves.toBeUndefined();

    expect(fetchFn).toHaveBeenCalledWith('/@api/repos/octocat/draft/pulls/7/round', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewers: ['@ada', 'Supervisor Sam'], body: 'Round 2 brief' }),
    });
  });

  it('throws BffError on a non-2xx answer', async () => {
    const fetchFn = vi.fn(async () => response({ error: 'unauthenticated' }, 401));

    await expect(
      announceRound(
        'octocat',
        'draft',
        7,
        { reviewers: ['@ada'], body: 'brief' },
        fetchFn as unknown as typeof fetch,
      ),
    ).rejects.toBeInstanceOf(BffError);
  });
});

describe('createTag', () => {
  it('posts tag, sha and message to the tags endpoint', async () => {
    const fetchFn = vi.fn(async () => response({ tag: 'v1.2.0' }, 201));

    await expect(
      createTag(
        'octocat',
        'draft',
        { tag: 'v1.2.0', sha: MERGE_SHA, message: 'Approved round 2' },
        fetchFn as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ kind: 'created' });

    expect(fetchFn).toHaveBeenCalledWith('/@api/repos/octocat/draft/tags', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag: 'v1.2.0', sha: MERGE_SHA, message: 'Approved round 2' }),
    });
  });

  it('returns kind exists on a 409 answer', async () => {
    const fetchFn = vi.fn(async () => response({ error: 'tag_exists' }, 409));

    await expect(
      createTag(
        'octocat',
        'draft',
        { tag: 'v1.2.0', sha: MERGE_SHA, message: 'Approved round 2' },
        fetchFn as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ kind: 'exists' });
  });
});

describe('listProposals', () => {
  it('maps the endpoint JSON to typed proposals', async () => {
    const payload = [
      {
        title: 'Review session',
        author: 'ada',
        headRef: 'od-ada/review-20260101-120000',
        headLabel: 'ada:od-ada/review-20260101-120000',
        headSha: HEAD,
        baseSha: MERGE_SHA,
        url: 'https://github.example/octocat/draft/pull/3',
        number: 3,
      },
    ];
    const fetchFn = vi.fn(async () => response(payload));

    await expect(
      listProposals('octocat', 'draft', fetchFn as unknown as typeof fetch),
    ).resolves.toEqual(payload);

    expect(fetchFn).toHaveBeenCalledWith('/@api/repos/octocat/draft/proposals', {
      credentials: 'same-origin',
    });
  });
});

describe('listProposals baseSha', () => {
  it('exposes the merge-base baseSha of each proposal', async () => {
    const fetchFn = vi.fn(async () =>
      response([
        {
          number: 3,
          title: 'Review session',
          author: 'ada',
          headRef: 'od-ada/review-20260101-120000',
          headLabel: 'ada:od-ada/review-20260101-120000',
          headSha: HEAD,
          baseSha: MERGE_SHA,
          url: 'https://github.example/octocat/draft/pull/3',
        },
      ]),
    );

    const proposals = await listProposals(
      'octocat',
      'draft',
      fetchFn as unknown as typeof fetch,
    );

    expect(proposals[0]?.baseSha).toBe(MERGE_SHA);
  });
});

describe('listProposals empty', () => {
  it('returns an empty list when the BFF answers nothing', async () => {
    const fetchFn = vi.fn(async () => response(undefined, 204));

    await expect(
      listProposals('octocat', 'draft', fetchFn as unknown as typeof fetch),
    ).resolves.toEqual([]);
  });
});

describe('proposalCommits', () => {
  it('maps the shas field to a string list', async () => {
    const fetchFn = vi.fn(async () => response({ shas: [HEAD, MERGE_SHA] }));

    await expect(
      proposalCommits('octocat', 'draft', 3, fetchFn as unknown as typeof fetch),
    ).resolves.toEqual([HEAD, MERGE_SHA]);

    expect(fetchFn).toHaveBeenCalledWith('/@api/repos/octocat/draft/proposals/3/commits', {
      credentials: 'same-origin',
    });
  });

  it('returns an empty list when the payload omits shas', async () => {
    const fetchFn = vi.fn(async () => response({}));

    await expect(
      proposalCommits('octocat', 'draft', 3, fetchFn as unknown as typeof fetch),
    ).resolves.toEqual([]);
  });

  it('raises BffError carrying the code of a non-2xx answer', async () => {
    const fetchFn = vi.fn(async () => response({ error: 'unauthenticated' }, 401));

    await expect(
      proposalCommits('octocat', 'draft', 3, fetchFn as unknown as typeof fetch),
    ).rejects.toMatchObject({ name: 'BffError', code: 'unauthenticated', status: 401 });
  });
});
