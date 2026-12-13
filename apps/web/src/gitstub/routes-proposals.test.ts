/**
 * Proposal and review round route tests.
 *
 * The real BFF client functions from `apps/web/src/github/bff-review.ts` drive
 * the gitstub fetch function, so these tests also guard against drift from the
 * Go `proposals.go` and `pulls_round.go` JSON shapes.
 */
import { describe, expect, it } from 'vitest';
import { GitstubStore, MemoryFS } from '@opendraft/git';
import type { RepoSpec } from '@opendraft/git';
import { createPullRequest } from '../github/bff-client';
import { announceRound, listProposals, proposalCommits } from '../github/bff-review';
import { pullRoutes } from './routes-pulls';
import { proposalRoutes } from './routes-proposals';
import { createGitstubFetch } from './router';
import type { GitstubFs } from './state';
import { createDefaultState, GitstubStateStore } from './state';

/** Author identity used by the seeded fixtures. */
const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };

/** Fixture spec: main advanced past the review branch fork point. */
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
      parents: ['c1'],
      message: 'Advance main',
      author: AUTHOR,
      timestamp: 1_700_000_200,
      files: { 'README.md': '# Demo\n\nMore.\n' },
    },
    {
      id: 's1',
      branch: 'od-contributor/review',
      parents: ['c1'],
      message: 'First review commit',
      author: AUTHOR,
      timestamp: 1_700_000_100,
      files: { 'manuscript/chapter1.md': 'one' },
    },
    {
      id: 's2',
      branch: 'od-contributor/review',
      parents: ['s1'],
      message: 'Second review commit',
      author: AUTHOR,
      timestamp: 1_700_000_150,
      files: { 'manuscript/chapter1.md': 'two' },
    },
  ],
};

/** Gitstub fixture with a seeded repository, a pull request and a persona. */
interface Fixture {
  /** Fetch function serving the gitstub routes. */
  fetchFn: typeof fetch;
  /** Repository store behind the routes. */
  repos: GitstubStore;
  /** Persistent state store behind the routes. */
  store: GitstubStateStore;
  /** Seeded commit oids keyed by fixture id. */
  commitOids: Record<string, string>;
}

/**
 * Seed the scenario repository and open a pull request for the review branch.
 * @returns The fetch function, stores and seeded commit oids.
 */
async function setup(): Promise<Fixture> {
  const fs = new MemoryFS();
  const repos = new GitstubStore(fs, '/repos');
  const created = await repos.create('demo-lab', 'paper', SPEC);

  const stateFs: GitstubFs = {
    readFile: (path) => fs.promises.readFile(path, { encoding: 'utf8' }) as Promise<string>,
    writeFile: (path, data) => fs.promises.writeFile(path, data),
  };
  const store = new GitstubStateStore(stateFs);
  await store.save({ ...createDefaultState(), activePersona: 'demo-contributor' });

  const fetchFn = createGitstubFetch(
    [...pullRoutes(repos), ...proposalRoutes(repos, fs)],
    store,
  ) as unknown as typeof fetch;

  await createPullRequest(
    'demo-lab',
    'paper',
    { title: 'Review session', head: 'od-contributor/review', base: 'main', body: 'Please review' },
    fetchFn,
  );

  return { fetchFn, repos, store, commitOids: created.commitOids };
}

describe('gitstub proposals', () => {
  it('lists open proposals with author, number and head sha', async () => {
    const { fetchFn, repos, commitOids } = await setup();

    const proposals = await listProposals('demo-lab', 'paper', fetchFn);

    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({
      number: 1,
      title: 'Review session',
      author: 'demo-contributor',
      headRef: 'od-contributor/review',
      headLabel: 'demo-lab:od-contributor/review',
      headSha: await repos.branchSha('demo-lab', 'paper', 'od-contributor/review'),
      url: 'https://github.com/demo-lab/paper/pull/1',
    });
    expect(proposals[0]?.headSha).toBe(commitOids.s2);
    expect(proposals[0]?.baseSha).toBe(commitOids.c1);
  });

  it('lists the commits on the pull head that are not on the base branch', async () => {
    const { fetchFn, commitOids } = await setup();

    await expect(proposalCommits('demo-lab', 'paper', 1, fetchFn)).resolves.toEqual([
      commitOids.s1,
      commitOids.s2,
    ]);
  });

  it('answers unauthenticated without an active persona', async () => {
    const { fetchFn, store } = await setup();
    await store.update((state) => {
      state.activePersona = null;
    });

    await expect(listProposals('demo-lab', 'paper', fetchFn)).rejects.toMatchObject({
      code: 'unauthenticated',
      status: 401,
    });
  });
});

describe('gitstub review rounds', () => {
  it('records the round on the pull so the next proposals read reflects it', async () => {
    const { fetchFn, store } = await setup();

    await announceRound(
      'demo-lab',
      'paper',
      1,
      { reviewers: ['demo-maintainer'], body: 'Round 2 brief' },
      fetchFn,
    );

    const state = await store.load();
    expect(state.pulls[0]).toMatchObject({
      body: 'Round 2 brief',
      reviewers: ['demo-maintainer'],
    });

    const [proposal] = await listProposals('demo-lab', 'paper', fetchFn);
    expect(proposal).toMatchObject({
      number: 1,
      body: 'Round 2 brief',
      reviewers: ['demo-maintainer'],
    });
  });

  it('rejects a reviewer that is not a GitHub login', async () => {
    const { fetchFn } = await setup();

    await expect(
      announceRound(
        'demo-lab',
        'paper',
        1,
        { reviewers: ['not a login'], body: 'brief' },
        fetchFn,
      ),
    ).rejects.toMatchObject({ code: 'invalid_request', status: 400 });
  });
});
