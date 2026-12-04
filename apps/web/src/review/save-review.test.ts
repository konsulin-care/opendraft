import { describe, expect, it } from 'vitest';

import { serializeSession } from '@opendraft/review';

import { saveReview } from './save-review';
import type { ReviewSaveDeps, SaveReviewPlan, SaveReviewRoute } from './save-review';

/** Fixed clock used by every fixture. */
const NOW = new Date('2026-11-27T10:15:00Z');
/** Default base commit of the fixtures. */
const BASE = 'a'.repeat(40);
/** Session file written by the fixtures. */
const SESSION_PATH = 'manuscripts/paper/_review/20261127-101500-budi.yml';
/** Text commit sha returned by the fake repository. */
const TEXT_SHA = 'b'.repeat(40);
/** Session commit sha returned by the fake repository. */
const SESSION_SHA = 'c'.repeat(40);

/** Recorded dependency calls, in order. */
interface Recorded {
  writes: Map<string, string>[];
  commits: string[];
  pushes: string[];
  branches: string[];
  pulls: string[];
  clears: number;
}

/**
 * Build a valid session file content for the given text commit.
 *
 * @param commit - Text commit sha to stamp, or null for a review-only session.
 * @returns YAML session content.
 */
function sessionContent(commit: string | null): string {
  return serializeSession({
    schema: 'opendraft/review@1',
    base: BASE,
    items: [
      commit === null
        ? { id: 'budi-7k2f', comment: 'first look', at: '2026-11-27T10:15:00Z' }
        : {
            re: 'budi-7k2f',
            decision: 'accepted',
            commit,
            at: '2026-11-27T10:15:00Z',
          },
    ],
  });
}

/**
 * Build a plan whose session content follows the plan factory contract.
 *
 * @param textChanges - Text changes of the save, or null for review-only.
 * @param content - Session renderer, defaulting to {@link sessionContent}.
 * @returns A save plan fixture.
 */
function planFor(
  textChanges: Map<string, string> | null,
  content: (commit: string | null) => string = sessionContent,
): SaveReviewPlan {
  return {
    textChanges,
    sessionFor: (commit) => ({ path: SESSION_PATH, content: content(commit) }),
    login: 'budi',
  };
}

/**
 * Build recording dependencies with scripted push outcomes.
 *
 * @param outcomes - Push results in call order; `ok` when exhausted.
 * @returns The dependencies and their recorded calls.
 */
function depsFor(outcomes: ('ok' | 'protected' | 'failed')[] = []): {
  deps: ReviewSaveDeps;
  recorded: Recorded;
} {
  const recorded: Recorded = {
    writes: [],
    commits: [],
    pushes: [],
    branches: [],
    pulls: [],
    clears: 0,
  };
  const queue = [...outcomes];
  const deps: ReviewSaveDeps = {
    readPrevious: async () => null,
    writeFiles: async (files) => {
      recorded.writes.push(files);
    },
    commit: async (message) => {
      recorded.commits.push(message);
      return recorded.commits.length === 1 ? TEXT_SHA : SESSION_SHA;
    },
    push: async (ref) => {
      recorded.pushes.push(ref);
      return queue.shift() ?? 'ok';
    },
    createReviewBranch: async (name) => {
      recorded.branches.push(name);
    },
    openPullRequest: async (title) => {
      recorded.pulls.push(title);
    },
    clearDraft: async () => {
      recorded.clears += 1;
    },
  };
  return { deps, recorded };
}

/** Route fixture with text changes going to the draft branch. */
const DRAFT_ROUTE: SaveReviewRoute = {
  route: 'draft-branch',
  draftBranch: 'od-budi/paper',
  defaultBranch: 'main',
  now: NOW,
};

describe('saveReview text saves', () => {
  it('commits the text before the session, pushes once and clears the draft', async () => {
    const { deps, recorded } = depsFor();
    const textChanges = new Map([['manuscripts/paper/blocks/_intro.qmd', 'fixed']]);

    const result = await saveReview(deps, planFor(textChanges), DRAFT_ROUTE);

    expect(result.ok).toBe(true);
    expect(recorded.writes[0]).toEqual(textChanges);
    expect(recorded.commits).toEqual([
      'Apply accepted suggestions',
      'Add review session 20261127-101500-budi.yml',
    ]);
    expect(recorded.writes[1]?.get(SESSION_PATH)).toBe(sessionContent(TEXT_SHA));
    expect(recorded.pushes).toEqual(['od-budi/paper']);
    expect(recorded.clears).toBe(1);
    expect(recorded.branches).toEqual([]);
    expect(recorded.pulls).toEqual([]);
  });
});

describe('saveReview review-only saves', () => {
  it('falls back to a review branch and opens a pull request when main is protected', async () => {
    const { deps, recorded } = depsFor(['protected', 'ok']);

    const result = await saveReview(deps, planFor(null), {
      ...DRAFT_ROUTE,
      route: 'main',
    });

    expect(result.ok).toBe(true);
    expect(recorded.commits).toEqual(['Add review session 20261127-101500-budi.yml']);
    expect(recorded.pushes).toEqual(['main', 'od-budi/review-20261127-101500']);
    expect(recorded.branches).toEqual(['od-budi/review-20261127-101500']);
    expect(recorded.pulls).toHaveLength(1);
    expect(recorded.clears).toBe(1);
  });
});

describe('saveReview pre-commit validation', () => {
  it('aborts without committing when preCommitReview reports errors', async () => {
    const { deps, recorded } = depsFor();
    const plan = planFor(
      new Map([['manuscripts/paper/blocks/_intro.qmd', 'fixed']]),
      () => 'not: a review session',
    );

    const result = await saveReview(deps, plan, DRAFT_ROUTE);

    expect(result).toMatchObject({ ok: false, kind: 'invalid' });
    expect(recorded.writes).toEqual([]);
    expect(recorded.commits).toEqual([]);
    expect(recorded.pushes).toEqual([]);
    expect(recorded.clears).toBe(0);
  });
});
