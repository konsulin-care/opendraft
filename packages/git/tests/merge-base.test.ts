import { describe, it, expect, vi, afterEach } from 'vitest';
import git from 'isomorphic-git';
import { MemoryFS } from '../src/memory-fs.js';
import { findMergeBaseDeepening } from '../src/index.js';

const DIR = '/repo';
const AUTHOR = {
  name: 'Test Author',
  email: 'test@example.com',
  timestamp: 1_700_000_000,
  timezoneOffset: 0,
};

/**
 * Commit a single file change.
 * @param fs - In-memory repository filesystem.
 * @param content - File content.
 * @param message - Commit message.
 * @returns The new commit oid.
 */
async function commitFile(
  fs: MemoryFS,
  content: string,
  message: string,
): Promise<string> {
  await fs.promises.writeFile(`${DIR}/file.txt`, content);
  await git.add({ fs, dir: DIR, filepath: 'file.txt' });
  return git.commit({ fs, dir: DIR, message, author: AUTHOR });
}

/**
 * Initialize a repository with two commits on main.
 * @returns Filesystem, first commit, and second commit.
 */
async function initRepo(): Promise<{
  fs: MemoryFS;
  first: string;
  second: string;
}> {
  const fs = new MemoryFS();
  await git.init({ fs, dir: DIR, defaultBranch: 'main' });
  const first = await commitFile(fs, 'one', 'first');
  const second = await commitFile(fs, 'two', 'second');
  return { fs, first, second };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('findMergeBaseDeepening', () => {
  it('returns the merge base without deepening when both commits share local history', async () => {
    const { fs, first, second } = await initRepo();
    const deepen = vi.fn(async () => {});

    const base = await findMergeBaseDeepening(fs, DIR, first, second, deepen);

    expect(base).toBe(first);
    expect(deepen).not.toHaveBeenCalled();
  });

  it('calls deepen until the merge base becomes reachable in a shallow clone', async () => {
    const { fs, first, second } = await initRepo();
    let depth = 0;
    vi.spyOn(git, 'findMergeBase').mockImplementation(async () =>
      depth >= 2 ? [first] : [],
    );
    const deepen = vi.fn(async () => {
      depth += 1;
    });

    const base = await findMergeBaseDeepening(fs, DIR, first, second, deepen);

    expect(base).toBe(first);
    expect(deepen).toHaveBeenCalledTimes(2);
    expect(deepen).toHaveBeenNthCalledWith(1, 0);
    expect(deepen).toHaveBeenNthCalledWith(2, 1);
  });

  it('throws MergeBaseNotFoundError after maxRounds without a merge base', async () => {
    const { fs, first, second } = await initRepo();
    vi.spyOn(git, 'findMergeBase').mockResolvedValue([]);
    const deepen = vi.fn(async () => {});

    await expect(
      findMergeBaseDeepening(fs, DIR, first, second, deepen, 3),
    ).rejects.toMatchObject({ name: 'MergeBaseNotFoundError' });
    expect(deepen).toHaveBeenCalledTimes(3);
  });
});
