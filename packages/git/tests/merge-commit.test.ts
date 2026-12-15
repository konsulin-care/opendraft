import { describe, it, expect } from 'vitest';
import git from 'isomorphic-git';
import { MemoryFS } from '../src/memory-fs.js';
import { commitTree } from '../src/index.js';

const DIR = '/repo';
const AUTHOR = { name: 'Test Author', email: 'test@example.com' };
const TIMESTAMP = { timestamp: 1700000000, timezoneOffset: 0 };

/**
 * Decode file contents from a git blob.
 * @param fs - Filesystem used by the repository.
 * @param oid - Tree oid or commit oid.
 * @param filepath - File path within the repository.
 * @returns UTF-8 decoded blob contents.
 */
async function readBlob(fs: MemoryFS, oid: string, filepath: string): Promise<string> {
  const { blob } = await git.readBlob({ fs, dir: DIR, oid, filepath });
  return new TextDecoder().decode(blob);
}

/**
 * Commit all currently staged files.
 * @param fs - Filesystem used by the repository.
 * @param message - Commit message.
 * @returns The commit sha.
 */
async function commitAll(fs: MemoryFS, message: string): Promise<string> {
  const matrix = await git.statusMatrix({ fs, dir: DIR });
  for (const [filepath, , workdir] of matrix) {
    if (workdir === 1 || workdir === 2) {
      await git.add({ fs, dir: DIR, filepath });
    }
  }
  return git.commit({
    fs,
    dir: DIR,
    message,
    author: { ...AUTHOR, ...TIMESTAMP },
  });
}

/**
 * Write a file, stage it, and commit it on the current branch.
 * @param fs - Filesystem used by the repository.
 * @param filepath - Repository-relative path.
 * @param content - File contents.
 * @param message - Commit message.
 * @returns The commit sha.
 */
async function commitFile(
  fs: MemoryFS,
  filepath: string,
  content: string,
  message: string,
): Promise<string> {
  await fs.promises.writeFile(`${DIR}/${filepath}`, content);
  await git.add({ fs, dir: DIR, filepath });
  return git.commit({
    fs,
    dir: DIR,
    message,
    author: { ...AUTHOR, ...TIMESTAMP },
  });
}

/**
 * Create the local feature commit and the diverging remote main commit.
 * @param fs - Filesystem with an initialized repository.
 * @returns Local and remote commit shas.
 */
async function createDivergedCommits(
  fs: MemoryFS,
): Promise<{ local: string; remote: string }> {
  await git.branch({ fs, dir: DIR, ref: 'feature', checkout: true });
  const local = await commitFile(fs, 'feature.txt', 'feature', 'Feature work');

  await git.checkout({ fs, dir: DIR, ref: 'main' });
  const remote = await commitFile(fs, 'remote.txt', 'remote', 'Remote work');
  return { local, remote };
}

/**
 * Write several files, stage them, and commit them on the current branch.
 * @param fs - Filesystem used by the repository.
 * @param files - Repository-relative paths mapped to file contents.
 * @param message - Commit message.
 * @returns The commit sha.
 */
async function commitFiles(
  fs: MemoryFS,
  files: Map<string, string>,
  message: string,
): Promise<string> {
  for (const [filepath, content] of files) {
    const target = `${DIR}/${filepath}`;
    const parent = target.slice(0, target.lastIndexOf('/'));
    await fs.promises.mkdir(parent, { recursive: true });
    await fs.promises.writeFile(target, content);
    await git.add({ fs, dir: DIR, filepath });
  }
  return git.commit({
    fs,
    dir: DIR,
    message,
    author: { ...AUTHOR, ...TIMESTAMP },
  });
}

/**
 * Create a local feature commit and a diverging remote main commit.
 * The local commit changes a manuscript and adds a local-only file; the
 * remote commit changes a CI workflow outside the draft's file set.
 * @param fs - Filesystem with an initialized repository.
 * @returns Local and remote commit shas.
 */
async function createBaseTreeDivergedCommits(
  fs: MemoryFS,
): Promise<{ local: string; remote: string }> {
  await git.branch({ fs, dir: DIR, ref: 'feature', checkout: true });
  const local = await commitFiles(
    fs,
    new Map([
      ['manuscripts/paper/index.qmd', '# Local draft'],
      ['local-only.txt', 'local only'],
    ]),
    'Local draft work',
  );

  await git.checkout({ fs, dir: DIR, ref: 'main' });
  const remote = await commitFiles(
    fs,
    new Map([['.github/workflows/ci.yml', 'name: ci']]),
    'Remote workflow change',
  );
  return { local, remote };
}

/**
 * Initialize a repository with one committed file on main.
 * @returns Filesystem with an initialized repository.
 */
async function initRepo(): Promise<MemoryFS> {
  const fs = new MemoryFS();
  await git.init({ fs, dir: DIR, defaultBranch: 'main' });
  await fs.promises.writeFile(`${DIR}/existing.txt`, 'keep me');
  await git.add({ fs, dir: DIR, filepath: 'existing.txt' });
  await git.commit({
    fs,
    dir: DIR,
    message: 'Initial commit',
    author: { ...AUTHOR, ...TIMESTAMP },
  });
  return fs;
}

describe('commitTree with two parents', () => {
  it('with two parents creates a commit whose parents are exactly those shas and whose tree holds the given files', async () => {
    const fs = await initRepo();
    const base = await git.resolveRef({ fs, dir: DIR, ref: 'HEAD' });
    const { local, remote } = await createDivergedCommits(fs);

    expect(base).toBeTruthy();
    expect(local).not.toBe(remote);

    const sha = await commitTree(fs, DIR, {
      branch: 'feature',
      parents: [local, remote],
      files: new Map([
        ['merged.txt', 'merged content'],
        ['manuscripts/paper/index.qmd', '# Merged'],
      ]),
      message: 'Merge remote draft',
      author: AUTHOR,
    });

    const { commit } = await git.readCommit({ fs, dir: DIR, oid: sha });
    expect(commit.parent).toEqual([local, remote]);
    expect(await git.resolveRef({ fs, dir: DIR, ref: 'refs/heads/feature' })).toBe(sha);
    expect(await git.currentBranch({ fs, dir: DIR })).toBe('feature');

    expect(await readBlob(fs, sha, 'merged.txt')).toBe('merged content');
    expect(await readBlob(fs, sha, 'manuscripts/paper/index.qmd')).toBe('# Merged');
    expect(await readBlob(fs, sha, 'existing.txt')).toBe('keep me');
    expect(await readBlob(fs, sha, 'feature.txt')).toBe('feature');
  });
});

describe('commitTree with baseTree', () => {
  it('keeps baseTree content for paths absent from files and applies files', async () => {
    const fs = await initRepo();
    const { local, remote } = await createBaseTreeDivergedCommits(fs);

    const sha = await commitTree(fs, DIR, {
      branch: 'feature',
      parents: [local, remote],
      baseTree: remote,
      files: new Map([['manuscripts/paper/index.qmd', '# Updated draft']]),
      message: 'Merge upstream default',
      author: AUTHOR,
    });

    const { commit } = await git.readCommit({ fs, dir: DIR, oid: sha });
    expect(commit.parent).toEqual([local, remote]);
    expect(await git.currentBranch({ fs, dir: DIR })).toBe('feature');
    expect(
      await git.resolveRef({ fs, dir: DIR, ref: 'refs/heads/feature' }),
    ).toBe(sha);

    expect(await readBlob(fs, sha, '.github/workflows/ci.yml')).toBe(
      'name: ci',
    );
    expect(await readBlob(fs, sha, 'manuscripts/paper/index.qmd')).toBe(
      '# Updated draft',
    );
    expect(await readBlob(fs, sha, 'existing.txt')).toBe('keep me');
  });

  it('drops a local-only path absent from files', async () => {
    const fs = await initRepo();
    const { local, remote } = await createBaseTreeDivergedCommits(fs);

    const sha = await commitTree(fs, DIR, {
      branch: 'feature',
      parents: [local, remote],
      baseTree: remote,
      files: new Map([['manuscripts/paper/index.qmd', '# Updated draft']]),
      message: 'Merge upstream default',
      author: AUTHOR,
    });

    await expect(readBlob(fs, sha, 'local-only.txt')).rejects.toThrow();
  });
});

describe('commitTree with one parent', () => {
  it('with one parent creates a linear commit on the branch', async () => {
    const fs = await initRepo();
    const head = await git.resolveRef({ fs, dir: DIR, ref: 'HEAD' });

    const sha = await commitTree(fs, DIR, {
      branch: 'main',
      parents: [head],
      files: new Map([['linear.txt', 'linear content']]),
      message: 'Linear commit',
      author: AUTHOR,
    });

    const { commit } = await git.readCommit({ fs, dir: DIR, oid: sha });
    expect(commit.parent).toEqual([head]);
    expect(await git.resolveRef({ fs, dir: DIR, ref: 'HEAD' })).toBe(sha);
    expect(await git.currentBranch({ fs, dir: DIR })).toBe('main');
    expect(await readBlob(fs, sha, 'linear.txt')).toBe('linear content');
    expect(await readBlob(fs, sha, 'existing.txt')).toBe('keep me');
  });
});

describe('commitTree deletions', () => {
  it('removes files mapped to null from the commit tree and the worktree', async () => {
    const fs = await initRepo();
    await fs.promises.writeFile(`${DIR}/obsolete.txt`, 'old content');
    await fs.promises.writeFile(`${DIR}/kept.txt`, 'kept content');
    await git.add({ fs, dir: DIR, filepath: 'obsolete.txt' });
    await git.add({ fs, dir: DIR, filepath: 'kept.txt' });
    const head = await commitAll(fs, 'Add files');

    expect(await readBlob(fs, head, 'obsolete.txt')).toBe('old content');

    const sha = await commitTree(fs, DIR, {
      branch: 'main',
      parents: [head],
      files: new Map<string, string | null>([
        ['obsolete.txt', null],
        ['kept.txt', 'updated content'],
      ]),
      message: 'Remove obsolete file',
      author: AUTHOR,
    });

    await expect(readBlob(fs, sha, 'obsolete.txt')).rejects.toThrow();
    await expect(fs.promises.readFile(`${DIR}/obsolete.txt`)).rejects.toThrow();
    expect(await readBlob(fs, sha, 'kept.txt')).toBe('updated content');
    expect(await readBlob(fs, sha, 'existing.txt')).toBe('keep me');
    expect(
      new TextDecoder().decode(
        (await fs.promises.readFile(`${DIR}/kept.txt`)) as Uint8Array,
      ),
    ).toBe('updated content');
  });
});
