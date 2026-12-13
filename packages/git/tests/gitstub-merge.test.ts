import { describe, expect, it } from 'vitest';
import git from 'isomorphic-git';
import { MemoryFS } from '../src/memory-fs.js';
import { GitstubStore, mergeBranches } from '../src/index.js';
import type { RepoSpec } from '../src/gitstub/types.js';

const AUTHOR = { name: 'Demo Maintainer', email: 'demo-maintainer@example.com' };
const REPO = { owner: 'demo-lab', repo: 'paper' };

/**
 * Build a repository whose feature branch and main branch diverged.
 * @param conflict - Whether both branches edit the same file.
 * @returns Repository specification.
 */
function buildSpec(conflict = false): RepoSpec {
  return {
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
        id: 'f1',
        branch: 'feature',
        parents: ['c1'],
        message: 'Add feature',
        author: AUTHOR,
        timestamp: 1_700_000_100,
        files: conflict ? { 'README.md': '# Feature\n' } : { 'feature.txt': 'feature' },
      },
      {
        id: 'm1',
        branch: 'main',
        parents: ['c1'],
        message: 'Advance main',
        author: AUTHOR,
        timestamp: 1_700_000_200,
        files: conflict ? { 'README.md': '# Main\n' } : { 'main.txt': 'main' },
      },
    ],
  };
}

/** Create a store with one seeded repository. */
async function setup(conflict = false): Promise<{
  fs: MemoryFS;
  store: GitstubStore;
  gitdir: string;
}> {
  const fs = new MemoryFS();
  const store = new GitstubStore(fs, '/repos');
  await store.create(REPO.owner, REPO.repo, buildSpec(conflict));
  return { fs, store, gitdir: store.gitdirFor(REPO.owner, REPO.repo) };
}

describe('mergeBranches', () => {
  it('creates a merge commit with two parents on the base branch', async () => {
    const { fs, store, gitdir } = await setup();
    const feature = await store.branchSha(REPO.owner, REPO.repo, 'feature');
    const main = await store.branchSha(REPO.owner, REPO.repo, 'main');

    const result = await mergeBranches(store, REPO, {
      base: 'main',
      head: 'feature',
      message: 'Merge feature',
      author: AUTHOR,
    });

    expect(result.kind).toBe('merged');
    if (result.kind !== 'merged') return;
    expect(await store.branchSha(REPO.owner, REPO.repo, 'main')).toBe(result.sha);

    const { commit } = await git.readCommit({ fs, gitdir, oid: result.sha });
    expect(commit.parent).toHaveLength(2);
    expect(commit.parent).toEqual(expect.arrayContaining([feature, main]));
  });

  it('answers conflict when head and base edit the same file', async () => {
    const { store } = await setup(true);

    const result = await mergeBranches(store, REPO, {
      base: 'main',
      head: 'feature',
      message: 'Merge feature',
      author: AUTHOR,
    });

    expect(result).toEqual({ kind: 'conflict' });
  });
});
