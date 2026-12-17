/**
 * Pull request, fork and repository creation route tests.
 *
 * The real BFF client functions from `apps/web/src/github/bff-client.ts` and
 * `apps/web/src/github/bff-suggest.ts` drive the gitstub fetch function, so
 * these tests also guard against drift from the Go handler JSON shapes.
 */
import { describe, expect, it } from 'vitest';
import { GitstubStore, MemoryFS, RemoteGit, createGitstubHttp } from '@opendraft/git';
import type { RepoSpec } from '@opendraft/git';
import { createPullRequest, createRepo, forkRepo } from '../github/bff-client';
import { findSuggestionPull } from '../github/bff-suggest';
import { pullRoutes } from './routes-pulls';
import { createGitstubFetch } from './router';
import type { GitstubFs, GitstubPull } from './state';
import { createDefaultState, GitstubStateStore } from './state';

/** Author identity used by the seeded fixtures. */
const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };

/** Fixture spec: one main commit plus a suggestion branch. */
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
      id: 's1',
      branch: 'od-contributor/suggestion',
      parents: ['c1'],
      message: 'Add suggestion',
      author: AUTHOR,
      timestamp: 1_700_000_100,
      files: { 'manuscript/chapter1.md': 'one' },
    },
  ],
};

/** Seeded pull request with an optional review state. */
type SeededPull = GitstubPull & { reviewState?: 'changes_requested' | 'approved' | 'none' };

/** Build a seeded pull request fixture for the suggestion branch. */
function seededPull(reviewState?: 'changes_requested' | 'approved' | 'none'): SeededPull {
  return {
    number: 1,
    owner: 'demo-lab',
    repo: 'paper',
    title: 'Suggestion',
    body: 'Please review',
    head: 'od-contributor/suggestion',
    base: 'main',
    url: 'https://github.com/demo-lab/paper/pull/1',
    state: 'open',
    author: 'demo-contributor',
    createdAt: '2023-11-14T22:20:00.000Z',
    ...(reviewState ? { reviewState } : {}),
  };
}

/** Gitstub fixture with a seeded repository and an active persona. */
interface Fixture {
  /** Fetch function serving the gitstub routes. */
  fetchFn: typeof fetch;
  /** Repository store behind the routes. */
  repos: GitstubStore;
  /** Repository filesystem shared by state and repositories. */
  fs: MemoryFS;
}

/**
 * Seed the scenario repository and build a fetch over the pull routes.
 * @param activePersona - Login of the signed-in persona, or null.
 * @returns The fetch function and repository store.
 */
async function setup(
  activePersona: string | null = 'demo-contributor',
  pulls: SeededPull[] = [],
): Promise<Fixture> {
  const fs = new MemoryFS();
  const repos = new GitstubStore(fs, '/repos');
  await repos.create('demo-lab', 'paper', SPEC);

  const stateFs: GitstubFs = {
    readFile: (path) => fs.promises.readFile(path, { encoding: 'utf8' }) as Promise<string>,
    writeFile: (path, data) => fs.promises.writeFile(path, data),
  };
  const stateStore = new GitstubStateStore(stateFs);
  await stateStore.save({ ...createDefaultState(), activePersona, pulls });

  const fetchFn = createGitstubFetch(pullRoutes(repos), stateStore) as unknown as typeof fetch;
  return { fetchFn, repos, fs };
}

describe('gitstub pull requests', () => {
  it('assigns the next number and finds the pull by head branch with its head sha', async () => {
    const { fetchFn, repos } = await setup('demo-contributor');

    const first = await createPullRequest(
      'demo-lab',
      'paper',
      { title: 'Suggestion', head: 'od-contributor/suggestion', base: 'main', body: 'Please review' },
      fetchFn,
    );
    const second = await createPullRequest(
      'demo-lab',
      'paper',
      { title: 'Second suggestion', head: 'od-contributor/other', base: 'main', body: '' },
      fetchFn,
    );

    expect(first.number).toBe(1);
    expect(first.url).toBe('https://github.com/demo-lab/paper/pull/1');
    expect(second.number).toBe(2);

    const pull = await findSuggestionPull('demo-lab', 'paper', 'od-contributor/suggestion', fetchFn);
    expect(pull).toMatchObject({
      number: 1,
      url: 'https://github.com/demo-lab/paper/pull/1',
      state: 'open',
      reviewState: 'none',
      headSha: await repos.branchSha('demo-lab', 'paper', 'od-contributor/suggestion'),
    });
  });

  it('answers null for a head branch without a pull request', async () => {
    const { fetchFn } = await setup('demo-contributor');

    await expect(
      findSuggestionPull('demo-lab', 'paper', 'od-contributor/missing', fetchFn),
    ).resolves.toBeNull();
  });
});

describe('gitstub seeded pull review state', () => {
  it('returns the seeded changes_requested review state', async () => {
    const { fetchFn } = await setup('demo-contributor', [seededPull('changes_requested')]);

    const pull = await findSuggestionPull('demo-lab', 'paper', 'od-contributor/suggestion', fetchFn);

    expect(pull).toMatchObject({ reviewState: 'changes_requested' });
  });

  it('matches an owner:branch query against an unqualified stored head', async () => {
    const { fetchFn, repos } = await setup('demo-contributor', [seededPull()]);

    const pull = await findSuggestionPull(
      'demo-lab',
      'paper',
      'demo-lab:od-contributor/suggestion',
      fetchFn,
    );

    expect(pull).toMatchObject({
      number: 1,
      headSha: await repos.branchSha('demo-lab', 'paper', 'od-contributor/suggestion'),
    });
  });

  it('returns reviewState none for a pull without a recorded review state', async () => {
    const { fetchFn } = await setup('demo-contributor', [seededPull()]);

    const pull = await findSuggestionPull('demo-lab', 'paper', 'od-contributor/suggestion', fetchFn);

    expect(pull).toMatchObject({ reviewState: 'none' });
  });
});

describe('gitstub forks', () => {
  it('creates a persona-owned repository that clones with the upstream history', async () => {
    const { fetchFn, repos } = await setup('demo-contributor');
    const upstreamSha = await repos.branchSha('demo-lab', 'paper', 'main');

    const fork = await forkRepo('demo-lab', 'paper', fetchFn);

    expect(fork).toEqual({ owner: 'demo-contributor', repo: 'paper', defaultBranch: 'main' });
    expect(await repos.has('demo-contributor', 'paper')).toBe(true);
    expect(await repos.branchSha('demo-contributor', 'paper', 'od-contributor/suggestion')).toBe(
      await repos.branchSha('demo-lab', 'paper', 'od-contributor/suggestion'),
    );

    const cloneFs = new MemoryFS();
    const remote = new RemoteGit({ fs: cloneFs, dir: '/clone', http: createGitstubHttp(repos) });
    const cloned = await remote.clone('https://github.com/demo-contributor/paper.git');

    expect(cloned).toEqual({ sha: upstreamSha, branch: 'main' });
  });
});

describe('gitstub repository creation', () => {
  it('creates an empty repository owned by the active persona', async () => {
    const { fetchFn, repos, fs } = await setup('demo-contributor');

    const created = await createRepo(
      { owner: 'demo-contributor', name: 'fresh-draft', visibility: 'public' },
      fetchFn,
    );

    expect(created).toEqual({
      owner: 'demo-contributor',
      name: 'fresh-draft',
      htmlUrl: 'https://github.com/demo-contributor/fresh-draft',
      defaultBranch: 'main',
    });
    expect(await repos.has('demo-contributor', 'fresh-draft')).toBe(true);
    const head = (await fs.promises.readFile(
      `${repos.gitdirFor('demo-contributor', 'fresh-draft')}/HEAD`,
      { encoding: 'utf8' },
    )) as string;
    expect(head).toBe('ref: refs/heads/main\n');
  });

  it('rejects a repository owned by another account', async () => {
    const { fetchFn } = await setup('demo-contributor');

    await expect(
      createRepo({ owner: 'demo-lab', name: 'not-mine', visibility: 'public' }, fetchFn),
    ).rejects.toMatchObject({ code: 'forbidden', status: 403 });
  });
});
