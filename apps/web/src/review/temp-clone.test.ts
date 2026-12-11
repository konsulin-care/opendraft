/**
 * Tests for delivering a reader review save through a temporary clone.
 */

import { describe, expect, it } from 'vitest';
import type { FsClient } from '../../../../packages/git/node_modules/isomorphic-git/index.js';
import type { BffSession, PullRequestInput } from '../github/bff-client';
import type { PushOutcome, ReviewSaveDeps } from './save-review';
import { createTransientReviewDeps } from './temp-clone';
import type { TransientGit, TransientRepo } from './temp-clone';

/** Session fixture of the saving reader. */
const SESSION: BffSession = {
  login: 'budi',
  id: 42,
  name: 'Budi Santoso',
  expiresAt: '2026-11-27T10:15:00Z',
};

/** Recorded calls of the injected git functions. */
interface Recorded {
  fsCreated: number;
  clones: { url: string; ref?: string }[];
  commits: { changes: Map<string, string | null>; message: string; who: { name: string; email: string } }[];
  pushes: { url: string; ref: string }[];
  branches: string[];
  pulls: { owner: string; repo: string; input: PullRequestInput }[];
}

/**
 * Build a fake repository class recording clone, commit and push calls.
 *
 * @param recorded - Recorder shared with the fake git functions.
 * @returns Repository class assignable to the injected constructor.
 */
function repoClass(recorded: Recorded): new (fs: FsClient, dir: string) => TransientRepo {
  return class FakeRepo implements TransientRepo {
    async cloneShallow(opts: { url: string; ref?: string }): Promise<{ sha: string; branch: string }> {
      recorded.clones.push({ url: opts.url, ref: opts.ref });
      return { sha: 'abc123', branch: opts.ref ?? 'main' };
    }

    async commitFiles(
      changes: Map<string, string | null>,
      message: string,
      who: { name: string; email: string },
    ): Promise<string | null> {
      recorded.commits.push({ changes, message, who });
      return `sha${recorded.commits.length}`;
    }

    async push(opts: { url: string; ref: string }): Promise<void> {
      recorded.pushes.push({ url: opts.url, ref: opts.ref });
    }
  };
}

/**
 * Build the injected git functions over a recorder.
 *
 * @param recorded - Recorder receiving every call.
 * @returns Git functions for `createTransientReviewDeps`.
 */
function gitFor(recorded: Recorded): TransientGit {
  return {
    createFs: () => {
      recorded.fsCreated += 1;
      return {} as FsClient;
    },
    LocalRepo: repoClass(recorded),
    relayUrl: (owner, repo) => `https://relay.test/${owner}/${repo}.git`,
    createPullRequest: async (owner, repo, input) => {
      recorded.pulls.push({ owner, repo, input });
      return { number: 7, url: `https://github.test/${owner}/${repo}/pull/7` };
    },
    ensureBranch: async (_fs, _dir, name) => {
      recorded.branches.push(name);
    },
  };
}

/** Empty recorder. */
function recorder(): Recorded {
  return { fsCreated: 0, clones: [], commits: [], pushes: [], branches: [], pulls: [] };
}

/**
 * Build review save dependencies over the fake git functions.
 *
 * @param recorded - Recorder receiving every call.
 * @returns Dependencies for a reader save.
 */
function makeDeps(recorded: Recorded): ReviewSaveDeps {
  return createTransientReviewDeps({
    session: SESSION,
    owner: 'konsulin',
    repo: 'paper',
    defaultBranch: 'main',
    git: gitFor(recorded),
  });
}

describe('createTransientReviewDeps', () => {
  it('clones the default branch only on the first dependency call', async () => {
    const recorded = recorder();
    const deps = makeDeps(recorded);

    await deps.writeFiles(new Map([['_review/session.yml', 'content']]));
    await deps.commit('Add review session');
    await deps.push('main');
    await deps.openPullRequest('Add review session');

    expect(recorded.fsCreated).toBe(1);
    expect(recorded.clones).toEqual([
      { url: 'https://relay.test/konsulin/paper.git', ref: 'main' },
    ]);
  });

  it('commits the pending session files as one commit on the cloned branch', async () => {
    const recorded = recorder();
    const deps = makeDeps(recorded);
    const files = new Map([
      ['_review/20261127-101500-budi.yml', 'sessions'],
      ['manuscripts/paper/index.qmd', 'text'],
    ]);

    await deps.writeFiles(files);
    const sha = await deps.commit('Add review session');

    expect(sha).toBe('sha1');
    expect(recorded.commits).toHaveLength(1);
    expect(recorded.commits[0].changes).toEqual(files);
    expect(recorded.commits[0].message).toBe('Add review session');
    expect(recorded.commits[0].who.name).toBe('Budi Santoso');
  });
});

describe('createTransientReviewDeps delivery', () => {
  it('pushes through LocalRepo.push and opens a pull request against the default branch', async () => {
    const recorded = recorder();
    const deps = makeDeps(recorded);

    await deps.createReviewBranch('od-budi/review-1');
    await deps.writeFiles(new Map([['_review/a.yml', 'content']]));
    await deps.commit('Add review session');
    const outcome: PushOutcome = await deps.push('od-budi/review-1');
    await deps.openPullRequest('Review from budi');

    expect(outcome).toBe('ok');
    expect(recorded.branches).toEqual(['od-budi/review-1']);
    expect(recorded.pushes).toEqual([
      { url: 'https://relay.test/konsulin/paper.git', ref: 'od-budi/review-1' },
    ]);
    expect(recorded.pulls[0]).toEqual({
      owner: 'konsulin',
      repo: 'paper',
      input: {
        title: 'Review from budi',
        head: 'od-budi/review-1',
        base: 'main',
        body: '',
      },
    });
  });
});
