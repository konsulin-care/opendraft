import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { FsClient } from 'isomorphic-git';
import { openProjectFs } from '../src/indexeddb-fs.js';
import { GitstubStore } from '../src/gitstub/store.js';
import type { RepoSpec } from '../src/gitstub/types.js';

const AUTHOR = { name: 'Demo Author', email: 'demo@example.com' };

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
  ],
};

interface DeactivatableFs {
  promises: { _deactivate(): Promise<void> };
}

describe('fork on the project filesystem', () => {
  it('creates the missing target owner directory before copying objects', async () => {
    const fs = openProjectFs('gitstub-fork');
    try {
      const store = new GitstubStore(fs as unknown as FsClient);
      await store.create('demo-lab', 'paper', SPEC);
      const sourceSha = await store.branchSha('demo-lab', 'paper', 'main');

      const fork = await store.fork('demo-lab', 'paper', 'demo-outsider');

      expect(fork).toMatchObject({
        owner: 'demo-outsider',
        repo: 'paper',
        defaultBranch: 'main',
      });
      expect(await store.has('demo-outsider', 'paper')).toBe(true);
      expect(await store.branchSha('demo-outsider', 'paper', 'main')).toBe(sourceSha);
    } finally {
      await (fs as unknown as DeactivatableFs).promises._deactivate();
    }
  }, 30000);
});
