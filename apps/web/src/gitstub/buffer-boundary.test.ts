// @vitest-environment jsdom
/**
 * Gitstub Buffer boundary guard: the factory must install the Buffer polyfill
 * so any caller seeding repositories without a host Buffer global succeeds.
 */
import { describe, expect, it } from 'vitest';
import type { Gitstub } from './index';

/** Minimal repository spec used to exercise seeding. */
const SPEC = {
  defaultBranch: 'main',
  commits: [
    {
      id: 'initial',
      branch: 'main',
      message: 'Initial commit',
      author: { name: 'Test Author', email: 'test@example.com' },
      timestamp: 1_700_000_000,
      files: { 'README.md': '# Demo\n' },
    },
  ],
};

describe('createGitstub Buffer polyfill', () => {
  it('installs globalThis.Buffer and seeds a repository with no host Buffer', async () => {
    const target = globalThis as { Buffer?: unknown };
    const original = target.Buffer;
    delete target.Buffer;
    try {
      const { MemoryFS } = await import('@opendraft/git');
      const { createGitstub } = await import('./index');
      const gitstub: Gitstub = createGitstub({ fs: new MemoryFS() });
      const created = await gitstub.repos.create('demo-lab', 'paper', SPEC);
      expect(target.Buffer).toBeDefined();
      expect(created.gitdir).toBe('/repos/demo-lab/paper.git');
      expect(await gitstub.repos.has('demo-lab', 'paper')).toBe(true);
    } finally {
      target.Buffer = original;
    }
  });
});
