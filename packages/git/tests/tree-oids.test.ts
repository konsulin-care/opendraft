import { describe, it, expect } from 'vitest';
import git from 'isomorphic-git';
import type { FsClient } from 'isomorphic-git';
import { MemoryFS } from '../src/memory-fs.js';
import { gitBlobOid, readTreeOids } from '../src/tree-oids.js';

describe('tree-oids', () => {
  it('gitBlobOid matches git hash-object', async () => {
    expect(await gitBlobOid('hello\n')).toBe(
      'ce013625030ba8dba906f756967f9e9ca394464a',
    );
  });

  it('readTreeOids lists blob oids only', async () => {
    const mem = new MemoryFS();
    const fs = mem as unknown as FsClient;
    const dir = '/repo';
    await git.init({ fs, dir });
    await mem.promises.mkdir(`${dir}/dir`);
    await mem.promises.writeFile(`${dir}/a.qmd`, 'a\n');
    await mem.promises.writeFile(`${dir}/dir/b.qmd`, 'b\n');
    await git.add({ fs, dir, filepath: 'a.qmd' });
    await git.add({ fs, dir, filepath: 'dir/b.qmd' });
    const sha = await git.commit({
      fs,
      dir,
      message: 'init',
      author: { name: 't', email: 't@t', timestamp: 0, timezoneOffset: 0 },
    });
    const oids = await readTreeOids(fs, dir, sha);
    expect([...oids.keys()].sort()).toEqual(['a.qmd', 'dir/b.qmd']);
    for (const p of ['a.qmd', 'dir/b.qmd']) {
      const { oid } = await git.readBlob({ fs, dir, oid: sha, filepath: p });
      expect(oids.get(p)).toBe(oid);
    }
  });
});
