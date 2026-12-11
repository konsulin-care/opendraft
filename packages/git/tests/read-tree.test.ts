import { describe, it, expect } from 'vitest';
import git from 'isomorphic-git';
import { MemoryFS } from '../src/memory-fs.js';
import { readCommitFiles, listPathAuthors } from '../src/index.js';

const DIR = '/repo';
const TIMESTAMP = { timestamp: 1700000000, timezoneOffset: 0 };

/** Options describing a file to commit. */
interface CommitFileOptions {
  fs: MemoryFS;
  filepath: string;
  content: string;
  message: string;
  name: string;
  timestamp: number;
}

/**
 * Write a file, stage it, and commit it on the current branch.
 * @param opts - Filesystem, file, commit message and author details.
 * @returns The commit sha.
 */
async function commitFile(opts: CommitFileOptions): Promise<string> {
  await opts.fs.promises.writeFile(`${DIR}/${opts.filepath}`, opts.content);
  await git.add({ fs: opts.fs, dir: DIR, filepath: opts.filepath });
  return git.commit({
    fs: opts.fs,
    dir: DIR,
    message: opts.message,
    author: {
      name: opts.name,
      email: `${opts.name.toLowerCase()}@example.com`,
      timestamp: opts.timestamp,
      timezoneOffset: 0,
    },
  });
}

/**
 * Initialize a repository with one committed file on main.
 * @returns Filesystem with an initialized repository.
 */
async function initRepo(): Promise<MemoryFS> {
  const fs = new MemoryFS();
  await git.init({ fs, dir: DIR, defaultBranch: 'main' });
  await fs.promises.writeFile(`${DIR}/README.md`, 'readme');
  await git.add({ fs, dir: DIR, filepath: 'README.md' });
  await git.commit({
    fs,
    dir: DIR,
    message: 'Initial commit',
    author: { ...TIMESTAMP, name: 'Base Author', email: 'base@example.com' },
  });
  return fs;
}

describe('readCommitFiles', () => {
  it('returns only the commit files that pass the filter', async () => {
    const fs = await initRepo();
    await fs.promises.writeFile(`${DIR}/opendraft.yml`, 'title: Paper');
    await fs.promises.writeFile(`${DIR}/manuscripts/paper/index.qmd`, '# Paper');
    await fs.promises.writeFile(`${DIR}/notes.txt`, 'notes');
    for (const filepath of ['opendraft.yml', 'manuscripts/paper/index.qmd', 'notes.txt']) {
      await git.add({ fs, dir: DIR, filepath });
    }
    const sha = await git.commit({
      fs,
      dir: DIR,
      message: 'Add project files',
      author: { ...TIMESTAMP, name: 'Test Author', email: 'test@example.com' },
    });

    const files = await readCommitFiles(
      fs,
      DIR,
      sha,
      (path) => path === 'opendraft.yml' || path.startsWith('manuscripts/'),
    );

    expect([...files.keys()].sort()).toEqual([
      'manuscripts/paper/index.qmd',
      'opendraft.yml',
    ]);
    expect(files.get('opendraft.yml')).toBe('title: Paper');
    expect(files.get('manuscripts/paper/index.qmd')).toBe('# Paper');
    expect(files.has('notes.txt')).toBe(false);
    expect(files.has('README.md')).toBe(false);
  });
});

describe('listPathAuthors', () => {
  it('returns distinct authors of commits after base that touched the path, newest first', async () => {
    const fs = await initRepo();
    const base = await git.resolveRef({ fs, dir: DIR, ref: 'HEAD' });

    await commitFile({
      fs,
      filepath: 'manuscripts/a.qmd',
      content: 'v1',
      message: 'Bob edit 1',
      name: 'Bob',
      timestamp: 1700000100,
    });
    await commitFile({
      fs,
      filepath: 'other.txt',
      content: 'other',
      message: 'Carol unrelated',
      name: 'Carol',
      timestamp: 1700000200,
    });
    await commitFile({
      fs,
      filepath: 'manuscripts/a.qmd',
      content: 'v2',
      message: 'Carol edit',
      name: 'Carol',
      timestamp: 1700000300,
    });
    const tip = await commitFile({
      fs,
      filepath: 'manuscripts/a.qmd',
      content: 'v3',
      message: 'Bob edit 2',
      name: 'Bob',
      timestamp: 1700000400,
    });

    const authors = await listPathAuthors(fs, DIR, {
      base,
      tip,
      path: 'manuscripts/a.qmd',
    });

    expect(authors).toEqual([
      { name: 'Bob', timestamp: 1700000400 },
      { name: 'Carol', timestamp: 1700000300 },
    ]);
  });
});
