/**
 * Compare, tag and branch route tests.
 *
 * The real BFF client functions from `apps/web/src/github/bff-compare.ts`,
 * `bff-review.ts` and `bff-suggest.ts` drive the gitstub fetch function, so
 * these tests also guard against drift from the Go handler JSON shapes.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { GitstubStore, MemoryFS } from '@opendraft/git';
import type { RepoSpec } from '@opendraft/git';
import { clearCompareCache, fetchCompare } from '../github/bff-compare';
import { createTag } from '../github/bff-review';
import { deleteSuggestionBranch, listSuggestionBranches } from '../github/bff-suggest';
import { refRoutes } from './routes-refs';
import { createGitstubFetch } from './router';
import type { GitstubFs } from './state';
import { createDefaultState, GitstubStateStore } from './state';

/** Author identity used by the seeded fixtures. */
const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };

/** Suggestion branch name used by the fixtures. */
const BRANCH = 'od-demo-contributor/suggestion';

/** Fixture spec: main history plus a suggestion branch from the first commit. */
const SPEC: RepoSpec = {
  defaultBranch: 'main',
  commits: [
    {
      id: 'c1',
      branch: 'main',
      message: 'Initial commit',
      author: AUTHOR,
      timestamp: 1_700_000_000,
      files: { 'README.md': '# Demo\n' },
    },
    {
      id: 'c2',
      branch: 'main',
      message: 'Upstream change',
      author: AUTHOR,
      timestamp: 1_700_000_100,
      files: { 'README.md': '# Demo\n\nMore text.\n' },
    },
    {
      id: 's1',
      branch: BRANCH,
      parents: ['c1'],
      message: 'Add suggestion',
      author: AUTHOR,
      timestamp: 1_700_000_200,
      files: { 'manuscript/chapter1.md': 'one' },
    },
  ],
};

/** Gitstub fixture with a seeded repository and an active persona. */
interface Fixture {
  /** Fetch function serving the gitstub routes. */
  fetchFn: typeof fetch;
  /** Repository store behind the routes. */
  repos: GitstubStore;
  /** Repository filesystem shared by state and repositories. */
  fs: MemoryFS;
  /** Seeded commit oid map. */
  oids: Record<string, string>;
}

/**
 * Seed the scenario repository and build a fetch over the ref routes.
 * @param activePersona - Login of the signed-in persona, or null.
 * @returns The fetch function and repository store.
 */
async function setup(activePersona: string | null = 'demo-contributor'): Promise<Fixture> {
  const fs = new MemoryFS();
  const repos = new GitstubStore(fs, '/repos');
  const created = await repos.create('demo-lab', 'paper', SPEC);

  const stateFs: GitstubFs = {
    readFile: (path) => fs.promises.readFile(path, { encoding: 'utf8' }) as Promise<string>,
    writeFile: (path, data) => fs.promises.writeFile(path, data),
  };
  const stateStore = new GitstubStateStore(stateFs);
  await stateStore.save({ ...createDefaultState(), activePersona });

  const fetchFn = createGitstubFetch(refRoutes(repos), stateStore) as unknown as typeof fetch;
  return { fetchFn, repos, fs, oids: created.commitOids };
}

beforeEach(() => {
  clearCompareCache();
});

describe('gitstub compare', () => {
  it('reports ahead and behind counts and status between two refs', async () => {
    const { fetchFn, oids } = await setup();

    const result = await fetchCompare('demo-lab', 'paper', 'main', BRANCH, fetchFn);

    expect(result).toEqual({
      kind: 'ok',
      upstreamSha: oids.c2,
      mergeBaseSha: oids.c1,
      behindBy: 1,
      aheadBy: 1,
    });
  });

  it('answers 304 with an ETag for an unchanged comparison', async () => {
    const { fetchFn } = await setup();

    const first = await fetchCompare('demo-lab', 'paper', 'main', BRANCH, fetchFn);
    const second = await fetchCompare('demo-lab', 'paper', 'main', BRANCH, fetchFn);

    expect(second).toEqual(first);
  });

  it('reports identical refs when base and head point at the same commit', async () => {
    const { fetchFn, oids } = await setup();

    const result = await fetchCompare('demo-lab', 'paper', 'main', oids.c2, fetchFn);

    expect(result).toEqual({
      kind: 'ok',
      upstreamSha: oids.c2,
      mergeBaseSha: oids.c2,
      behindBy: 0,
      aheadBy: 0,
    });
  });
});

describe('gitstub tags', () => {
  it('creates a tag ref at the given commit and reports an existing tag', async () => {
    const { fetchFn, repos, fs, oids } = await setup();

    await expect(
      createTag('demo-lab', 'paper', { tag: 'v1.0.0', sha: oids.c2, message: 'Release' }, fetchFn),
    ).resolves.toEqual({ kind: 'created' });

    const ref = (await fs.promises.readFile(
      `${repos.gitdirFor('demo-lab', 'paper')}/refs/tags/v1.0.0`,
      { encoding: 'utf8' },
    )) as string;
    expect(ref.trim()).toBe(oids.c2);

    await expect(
      createTag('demo-lab', 'paper', { tag: 'v1.0.0', sha: oids.c2, message: 'Again' }, fetchFn),
    ).resolves.toEqual({ kind: 'exists' });
  });
});

describe('gitstub branches', () => {
  it('lists every matching branch head', async () => {
    const { fetchFn, oids } = await setup();

    const branches = await listSuggestionBranches(
      'demo-lab',
      'paper',
      'od-demo-contributor/',
      fetchFn,
    );

    expect(branches).toEqual([{ name: BRANCH, sha: oids.s1 }]);
  });

  it('deletes a suggestion branch so the branches list no longer contains it', async () => {
    const { fetchFn, repos } = await setup();

    await deleteSuggestionBranch('demo-lab', 'paper', BRANCH, fetchFn);

    expect(await repos.branchSha('demo-lab', 'paper', BRANCH)).toBeNull();
    await expect(
      listSuggestionBranches('demo-lab', 'paper', 'od-demo-contributor/', fetchFn),
    ).resolves.toEqual([]);
  });

  it('rejects deleting a branch outside the viewer namespace', async () => {
    const { fetchFn } = await setup();

    await expect(
      deleteSuggestionBranch('demo-lab', 'paper', 'od-someone-else/suggestion', fetchFn),
    ).rejects.toMatchObject({ code: 'invalid_request', status: 400 });
  });
});
