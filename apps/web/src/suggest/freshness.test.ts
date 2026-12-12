/**
 * Upstream freshness tests: a draft is compared against the upstream default
 * branch and reports whether the upstream moved, is unknown, or rate-limited.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ProjectSourceGitHub } from '@opendraft/workspace';
import { checkFreshness } from './freshness';
import type { FreshnessDeps } from './freshness';

const BRANCH = 'opendraft/octocat/20260102-030405';

/** Build a GitHub project source for the freshness tests. */
function source(overrides: Partial<ProjectSourceGitHub> = {}): ProjectSourceGitHub {
  return {
    kind: 'github',
    owner: 'octocat',
    repo: 'draft',
    branch: BRANCH,
    upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
    private: false,
    pushed: true,
    syncedSha: 'sync-sha',
    digest: {},
    pullNumber: null,
    ...overrides,
  };
}

/** Build compare dependencies with a single configurable double. */
function makeDeps(compare: FreshnessDeps['compare']): FreshnessDeps {
  return { compare };
}

describe('checkFreshness pushed drafts', () => {
  it('compares the upstream default branch against owner:branch and reports behind', async () => {
    const compare = vi.fn(async () => ({
      kind: 'ok' as const,
      upstreamSha: 'upstream-sha',
      behindBy: 3,
      aheadBy: 1,
      mergeBaseSha: 'merge-base-sha',
    }));
    const deps = makeDeps(compare);

    const result = await checkFreshness(source(), deps);

    expect(compare).toHaveBeenCalledWith(
      'konsulin-care',
      'draft',
      'main',
      `octocat:${BRANCH}`,
    );
    expect(result).toEqual({ state: 'behind', behindBy: 3, upstreamSha: 'upstream-sha' });
  });
});

describe('checkFreshness unpushed drafts', () => {
  it('uses forkBase as head and reports fresh when the upstream is level', async () => {
    const compare = vi.fn(async () => ({
      kind: 'ok' as const,
      upstreamSha: 'upstream-sha',
      behindBy: 0,
      aheadBy: 0,
      mergeBaseSha: 'upstream-sha',
    }));
    const deps = makeDeps(compare);

    const result = await checkFreshness(
      source({ pushed: false, forkBase: 'fork-base-sha' }),
      deps,
    );

    expect(compare).toHaveBeenCalledWith('konsulin-care', 'draft', 'main', 'fork-base-sha');
    expect(result).toEqual({ state: 'fresh', behindBy: 0, upstreamSha: 'upstream-sha' });
  });

  it('falls back to syncedSha when an unpushed draft has no forkBase', async () => {
    const compare = vi.fn(async () => ({
      kind: 'ok' as const,
      upstreamSha: 'upstream-sha',
      behindBy: 2,
      aheadBy: 0,
      mergeBaseSha: 'merge-base-sha',
    }));
    const deps = makeDeps(compare);

    const result = await checkFreshness(source({ pushed: false }), deps);

    expect(compare).toHaveBeenCalledWith('konsulin-care', 'draft', 'main', 'sync-sha');
    expect(result).toEqual({ state: 'behind', behindBy: 2, upstreamSha: 'upstream-sha' });
  });
});

describe('checkFreshness failures', () => {
  it('reports unknown when the compare call throws', async () => {
    const compare = vi.fn(async () => {
      throw new Error('network down');
    });
    const deps = makeDeps(compare);

    const result = await checkFreshness(source(), deps);

    expect(result).toEqual({ state: 'unknown' });
  });

  it('reports rate-limited with the retry delay when the compare is rate limited', async () => {
    const compare = vi.fn(async () => ({
      kind: 'rate-limited' as const,
      retryAfterMs: 90_000,
    }));
    const deps = makeDeps(compare);

    const result = await checkFreshness(source(), deps);

    expect(result).toEqual({ state: 'rate-limited', retryAfterMs: 90_000 });
  });
});
