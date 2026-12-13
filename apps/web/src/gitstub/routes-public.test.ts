/**
 * Public GitHub route tests.
 *
 * The real anonymous reader clients (`github-public`, `github-compare` and
 * `github-tags`) drive the gitstub fetch, so these tests guard the GitHub API
 * JSON shapes those clients consume.
 */
import { describe, expect, it } from 'vitest';
import { GitstubStore, MemoryFS } from '@opendraft/git';
import type { RepoSpec } from '@opendraft/git';
import { compareRefs, loadPublicPull } from '../reader/github-compare';
import { listTagRefs, listTags } from '../reader/github-tags';
import { listTree, loadPublicSnapshot, resolveCommit } from '../reader/github-public';
import { createGitstubFetch } from './router';
import { publicRoutes } from './routes-public';
import type { GitstubFs, GitstubPull } from './state';
import { createDefaultState, GitstubStateStore } from './state';

/** Author identity used by the seeded fixtures. */
const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };
/** Scenario repository owner. */
const OWNER = 'demo-lab';
/** Scenario repository name. */
const REPO = 'paper';
/** Seeded pull request used by the compare reader. */
const PULL: Omit<GitstubPull, 'url'> = {
  number: 7,
  owner: OWNER,
  repo: REPO,
  title: 'Add notes',
  body: 'Adds a notes chapter.',
  head: 'feature',
  base: 'main',
  state: 'open',
  author: 'demo-contributor',
  createdAt: '2023-11-14T22:13:20Z',
};

/** Fixture spec: two commits on main, one feature commit and release tags. */
const SPEC: RepoSpec = {
  defaultBranch: 'main',
  commits: [
    {
      id: 'c1',
      branch: 'main',
      message: 'Initial commit',
      author: AUTHOR,
      timestamp: 1_700_000_000,
      files: {
        'opendraft.yml': 'schema: 1\n',
        'manuscripts/chapter one.qmd': '# One\n',
      },
    },
    {
      id: 'c2',
      branch: 'main',
      message: 'Revise chapter',
      author: AUTHOR,
      timestamp: 1_700_000_100,
      files: { 'manuscripts/chapter one.qmd': '# One\n\nMore text.\n' },
    },
    {
      id: 'f1',
      branch: 'feature',
      parents: ['c1'],
      message: 'Add notes',
      author: AUTHOR,
      timestamp: 1_700_000_200,
      files: { 'manuscripts/sub/notes.md': 'notes\n' },
    },
  ],
  tags: { 'v1.0.0': 'c1', 'v1.1.0': 'c2', 'draft-preview': 'c2' },
};

/** Gitstub fixture with a seeded repository and pull request. */
interface Fixture {
  /** Fetch function serving the public routes. */
  fetchFn: typeof fetch;
}

/**
 * Seed the scenario repository and build a fetch over the public routes.
 * @returns The fetch function and seeded commit oids.
 */
async function setup(): Promise<Fixture & { oids: Record<string, string> }> {
  const fs = new MemoryFS();
  const repos = new GitstubStore(fs, '/repos');
  const created = await repos.create(OWNER, REPO, SPEC);

  const stateFs: GitstubFs = {
    readFile: (path) => fs.promises.readFile(path, { encoding: 'utf8' }) as Promise<string>,
    writeFile: (path, data) => fs.promises.writeFile(path, data),
  };
  const stateStore = new GitstubStateStore(stateFs);
  await stateStore.save({
    ...createDefaultState(),
    activePersona: 'demo-outsider',
    pulls: [{ ...PULL, url: `https://github.com/${OWNER}/${REPO}/pull/${PULL.number}` }],
  });

  const fetchFn = createGitstubFetch(
    publicRoutes(repos, stateStore),
    stateStore,
  ) as unknown as typeof fetch;
  return { fetchFn, oids: created.commitOids };
}

describe('gitstub public reader', () => {
  it('serves the commit, recursive tree and raw file contents', async () => {
    const { fetchFn, oids } = await setup();

    const commit = await resolveCommit(OWNER, REPO, 'main', fetchFn);
    expect(commit.sha).toBe(oids.c2);

    const tree = await listTree(OWNER, REPO, commit.treeSha, fetchFn);
    expect(tree.filter((entry) => entry.type === 'blob').map((entry) => entry.path).sort()).toEqual([
      'manuscripts/chapter one.qmd',
      'opendraft.yml',
    ]);
    expect(tree.find((entry) => entry.path === 'opendraft.yml')?.sha).toBeTruthy();

    const snapshot = await loadPublicSnapshot(OWNER, REPO, 'main', fetchFn);
    expect(snapshot.sha).toBe(oids.c2);
    expect(Object.fromEntries(snapshot.files)).toEqual({
      'opendraft.yml': 'schema: 1\n',
      'manuscripts/chapter one.qmd': '# One\n\nMore text.\n',
    });
  });

  it('serves compare, pull and tag data', async () => {
    const { fetchFn, oids } = await setup();

    await expect(compareRefs(OWNER, REPO, 'main', 'feature', fetchFn)).resolves.toEqual({
      mergeBaseSha: oids.c1,
      commits: [oids.f1],
      totalCommits: 1,
      files: [{ path: 'manuscripts/sub/notes.md', status: 'added' }],
    });

    await expect(loadPublicPull(OWNER, REPO, PULL.number, fetchFn)).resolves.toEqual({
      state: 'open',
      headSha: oids.f1,
      headRef: 'feature',
      baseRef: 'main',
    });

    await expect(listTagRefs(OWNER, REPO, fetchFn)).resolves.toEqual([
      { name: 'v1.1.0', sha: oids.c2 },
      { name: 'v1.0.0', sha: oids.c1 },
    ]);
    await expect(listTags(OWNER, REPO, fetchFn)).resolves.toEqual(['v1.1.0', 'v1.0.0']);
  });
});
