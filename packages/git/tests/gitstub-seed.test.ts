import { describe, it, expect } from 'vitest';
import git from 'isomorphic-git';
import { MemoryFS } from '../src/memory-fs.js';
import { seedRepo } from '../src/gitstub/seed.js';
import type { RepoSpec } from '../src/gitstub/types.js';

const GITDIR = '/repos/demo-lab/reader-public.git';
const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };

/** Expected cumulative files at commit c1. */
const FILES_C1: Record<string, string> = {
  'README.md': '# Demo\n',
  'draft.txt': 'temporary',
  'manuscript/chapter1.md': 'one',
};

/** Expected cumulative files at commit c2. */
const FILES_C2: Record<string, string> = {
  ...FILES_C1,
  'manuscript/chapter2.md': 'two',
};

/** Expected cumulative files at commit c3, after deleting draft.txt. */
const FILES_C3: Record<string, string> = {
  'README.md': '# Demo\n',
  'manuscript/chapter1.md': 'one',
  'manuscript/chapter2.md': 'two',
};

/** Expected cumulative files at feature commit f1, branched from c2. */
const FILES_F1: Record<string, string> = {
  ...FILES_C2,
  'feature.txt': 'feature',
};

/**
 * Build the fixture repository specification.
 * @returns Repository spec with two branches, a deletion and a tag.
 */
function buildSpec(): RepoSpec {
  return {
    defaultBranch: 'main',
    commits: [
      {
        id: 'c1',
        branch: 'main',
        message: 'Initial commit',
        author: AUTHOR,
        timestamp: 1_700_000_000,
        files: {
          'README.md': '# Demo\n',
          'manuscript/chapter1.md': 'one',
          'draft.txt': 'temporary',
        },
      },
      {
        id: 'c2',
        branch: 'main',
        message: 'Add chapter 2',
        author: AUTHOR,
        timestamp: 1_700_000_100,
        files: { 'manuscript/chapter2.md': 'two' },
      },
      {
        id: 'c3',
        branch: 'main',
        message: 'Delete draft',
        author: AUTHOR,
        timestamp: 1_700_000_200,
        files: { 'draft.txt': null },
      },
      {
        id: 'f1',
        branch: 'feature',
        parents: ['c2'],
        message: 'Feature work',
        author: AUTHOR,
        timestamp: 1_700_000_300,
        files: { 'feature.txt': 'feature' },
      },
    ],
    tags: { 'v1.0.0': 'c2' },
  };
}

/**
 * Read every file reachable from a commit.
 * @param fs - Repository filesystem.
 * @param oid - Commit oid.
 * @returns Map of path to UTF-8 contents.
 */
async function filesAt(fs: MemoryFS, oid: string): Promise<Map<string, string>> {
  const filepaths = await git.listFiles({ fs, gitdir: GITDIR, ref: oid });
  const files = new Map<string, string>();
  for (const filepath of filepaths.sort()) {
    const { blob } = await git.readBlob({
      fs,
      gitdir: GITDIR,
      oid,
      filepath,
    });
    files.set(filepath, new TextDecoder().decode(blob));
  }
  return files;
}

/**
 * Assert the cumulative file contents reachable from a commit.
 * @param fs - Repository filesystem.
 * @param oid - Commit oid.
 * @param expected - Path to contents mapping.
 */
async function expectFiles(
  fs: MemoryFS,
  oid: string,
  expected: Record<string, string>,
): Promise<void> {
  expect(await filesAt(fs, oid)).toEqual(new Map(Object.entries(expected)));
}

describe('seedRepo', () => {
  it('writes branch heads with declared messages and parent order', async () => {
    const fs = new MemoryFS();
    const result = await seedRepo(fs, GITDIR, buildSpec());

    const log = await git.log({ fs, gitdir: GITDIR, ref: 'refs/heads/main' });

    expect(result.branchOids.main).toBe(result.commitOids.c3);
    expect(log.map((entry) => entry.commit.message.trim())).toEqual([
      'Delete draft',
      'Add chapter 2',
      'Initial commit',
    ]);
    expect(log[0].commit.parent).toEqual([result.commitOids.c2]);
    expect(log[1].commit.parent).toEqual([result.commitOids.c1]);
    expect(log[2].commit.parent).toEqual([]);
  });

  it('carries cumulative files across parented commits', async () => {
    const fs = new MemoryFS();
    const result = await seedRepo(fs, GITDIR, buildSpec());

    await expectFiles(fs, result.commitOids.c1, FILES_C1);
    await expectFiles(fs, result.commitOids.c2, FILES_C2);
    await expectFiles(fs, result.commitOids.c3, FILES_C3);
    await expectFiles(fs, result.commitOids.f1, FILES_F1);
  });
});

describe('seedRepo refs', () => {
  it('reports the declared common commit as merge base for two branches', async () => {
    const fs = new MemoryFS();
    const result = await seedRepo(fs, GITDIR, buildSpec());

    const bases = await git.findMergeBase({
      fs,
      gitdir: GITDIR,
      oids: [result.branchOids.main, result.branchOids.feature],
    });

    expect(bases).toEqual([result.commitOids.c2]);
  });

  it('resolves declared tags and points HEAD at the default branch', async () => {
    const fs = new MemoryFS();
    const result = await seedRepo(fs, GITDIR, buildSpec());

    const tagOid = await git.resolveRef({
      fs,
      gitdir: GITDIR,
      ref: 'refs/tags/v1.0.0',
    });
    const headOid = await git.resolveRef({ fs, gitdir: GITDIR, ref: 'HEAD' });
    const current = await git.currentBranch({ fs, gitdir: GITDIR });

    expect(tagOid).toBe(result.commitOids.c2);
    expect(headOid).toBe(result.branchOids.main);
    expect(current).toBe('main');
  });
});
