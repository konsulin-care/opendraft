/**
 * Pull request merge and upstream sync route tests.
 *
 * The real BFF client functions `mergePull` and `syncFork` drive the gitstub
 * fetch function, so these tests also guard against drift from the Go handler
 * JSON shapes and stable error codes.
 */
import { describe, expect, it } from 'vitest';
import { GitstubStore, MemoryFS, pushPreparedCommit } from '@opendraft/git';
import type { RepoSpec } from '@opendraft/git';
import { createPullRequest } from '../github/bff-client';
import { mergePull } from '../github/bff-review';
import { findSuggestionPull, syncFork } from '../github/bff-suggest';
import { createGitstubFetch } from './router';
import { mergeRoutes } from './routes-merge';
import { pullRoutes } from './routes-pulls';
import type { GitstubScenarioFlags, GitstubFs } from './state';
import { GitstubStateStore, createDefaultState } from './state';

const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };
const REPO = { owner: 'demo-lab', repo: 'paper' };
const HEAD_BRANCH = 'od-contributor/suggestion';

/**
 * Build a repository with one base commit and one suggestion branch.
 * @param conflict - Whether the suggestion edits the same file as main.
 * @returns Repository specification.
 */
function buildSpec(conflict = false): RepoSpec {
  const commits: RepoSpec['commits'] = [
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
      branch: HEAD_BRANCH,
      parents: ['c1'],
      message: 'Add suggestion',
      author: AUTHOR,
      timestamp: 1_700_000_100,
      files: conflict ? { 'README.md': '# Suggestion\n' } : { 'manuscript/chapter1.md': 'one' },
    },
  ];
  if (conflict) {
    commits.push({
      id: 'm1',
      branch: 'main',
      parents: ['c1'],
      message: 'Advance main',
      author: AUTHOR,
      timestamp: 1_700_000_200,
      files: { 'README.md': '# Main\n' },
    });
  }
  return { defaultBranch: 'main', commits };
}

/** Gitstub fixture with routes and a seeded repository. */
interface Fixture {
  fetchFn: typeof fetch;
  repos: GitstubStore;
  fs: MemoryFS;
  gitdir: string;
}

/**
 * Seed a repository and build a fetch over the merge routes.
 * @param conflict - Whether the fixture should produce a merge conflict.
 * @param flags - Scenario flags persisted in the state.
 * @param persona - Active persona login.
 * @returns Fixture used by the tests.
 */
async function setup(
  conflict = false,
  flags: GitstubScenarioFlags = {},
  persona = 'demo-contributor',
): Promise<Fixture> {
  const fs = new MemoryFS();
  const repos = new GitstubStore(fs, '/repos');
  await repos.create(REPO.owner, REPO.repo, buildSpec(conflict));

  const stateFs: GitstubFs = {
    readFile: (path) => fs.promises.readFile(path, { encoding: 'utf8' }) as Promise<string>,
    writeFile: (path, data) => fs.promises.writeFile(path, data),
  };
  const stateStore = new GitstubStateStore(stateFs);
  await stateStore.save({ ...createDefaultState(), activePersona: persona, flags });

  const fetchFn = createGitstubFetch(
    [...pullRoutes(repos), ...mergeRoutes(repos)],
    stateStore,
  ) as unknown as typeof fetch;
  return { fetchFn, repos, fs, gitdir: repos.gitdirFor(REPO.owner, REPO.repo) };
}

/** Create the fixture suggestion pull request and return its head sha. */
async function openSuggestion(fixture: Fixture): Promise<number> {
  await createPullRequest(
    REPO.owner,
    REPO.repo,
    { title: 'Suggestion', head: HEAD_BRANCH, base: 'main', body: '' },
    fixture.fetchFn,
  );
  const pull = await findSuggestionPull(REPO.owner, REPO.repo, HEAD_BRANCH, fixture.fetchFn);
  if (!pull?.headSha) throw new Error('fixture pull is missing a head sha');
  return pull.number;
}

describe('gitstub pull request merge', () => {
  it('creates a merge commit with two parents and marks the pull merged', async () => {
    const fixture = await setup();
    const number = await openSuggestion(fixture);
    const pull = await findSuggestionPull(REPO.owner, REPO.repo, HEAD_BRANCH, fixture.fetchFn);
    const headSha = pull?.headSha ?? '';
    const baseSha = await fixture.repos.branchSha(REPO.owner, REPO.repo, 'main');

    const result = await mergePull(REPO.owner, REPO.repo, number, headSha, fixture.fetchFn);

    expect(result.kind).toBe('merged');
    if (result.kind !== 'merged') return;
    expect(await fixture.repos.branchSha(REPO.owner, REPO.repo, 'main')).toBe(result.sha);
    expect(result.sha).not.toBe(baseSha);
    expect(result.sha).not.toBe(headSha);
    await expect(
      findSuggestionPull(REPO.owner, REPO.repo, HEAD_BRANCH, fixture.fetchFn),
    ).resolves.toMatchObject({ state: 'merged' });
  });

  it('answers head-moved when the expected sha differs from the pull head', async () => {
    const fixture = await setup();
    const number = await openSuggestion(fixture);

    await expect(
      mergePull(REPO.owner, REPO.repo, number, '0'.repeat(40), fixture.fetchFn),
    ).resolves.toEqual({ kind: 'head-moved' });
  });

  it('moves the pull head before the check under the moveHeadBeforeMerge flag', async () => {
    const fixture = await setup(false, { moveHeadBeforeMerge: true });
    const number = await openSuggestion(fixture);
    const pull = await findSuggestionPull(REPO.owner, REPO.repo, HEAD_BRANCH, fixture.fetchFn);
    const seenSha = pull?.headSha ?? '';

    await expect(
      mergePull(REPO.owner, REPO.repo, number, seenSha, fixture.fetchFn),
    ).resolves.toEqual({ kind: 'head-moved' });
  });

  it('answers not-mergeable when head and base conflict', async () => {
    const fixture = await setup(true);
    const number = await openSuggestion(fixture);
    const pull = await findSuggestionPull(REPO.owner, REPO.repo, HEAD_BRANCH, fixture.fetchFn);

    await expect(
      mergePull(REPO.owner, REPO.repo, number, pull?.headSha ?? '', fixture.fetchFn),
    ).resolves.toEqual({ kind: 'not-mergeable' });
  });
});

describe('gitstub merge-upstream', () => {
  it('brings upstream default branch commits into the fork default branch', async () => {
    const fixture = await setup();
    const upstreamBefore = await fixture.repos.branchSha(REPO.owner, REPO.repo, 'main');
    const fork = await fixture.repos.fork(REPO.owner, REPO.repo, 'demo-contributor');
    if (!fork) throw new Error('fork was not created');
    const forkBefore = await fixture.repos.branchSha('demo-contributor', REPO.repo, 'main');

    const upstreamSha = await pushPreparedCommit(
      fixture.repos,
      REPO,
      'main',
      { message: 'Upstream update', author: AUTHOR },
    );

    await syncFork('demo-contributor', REPO.repo, 'main', fixture.fetchFn);

    const forkMain = await fixture.repos.branchSha('demo-contributor', REPO.repo, 'main');
    expect(forkMain).not.toBe(upstreamBefore);
    expect(forkMain).not.toBe(forkBefore);
    expect(forkMain).not.toBe(upstreamSha);
  });
});
