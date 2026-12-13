import { webcrypto } from 'node:crypto';
import { gitBlobOid } from '@opendraft/git';
import { beforeAll, describe, expect, it } from 'vitest';
import { rescanChanges } from './change-scan';
import { createChangeTracker } from './change-tracker';

function ws(files: Record<string, string>, hang = false) {
  return {
    listAll: async () => Object.keys(files),
    readFile: (p: string) =>
      hang ? new Promise<string | null>(() => undefined) : Promise.resolve(files[p] ?? null),
  };
}

describe('rescanChanges', () => {
  beforeAll(() => {
    if (!globalThis.crypto?.subtle) {
      Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
    }
  });

  it('skips large files unless full', async () => {
    const t = createChangeTracker({ baseOids: new Map(), syncedOids: new Map(), isCommittable: () => true });
    const w = ws({ 'big.qmd': 'x'.repeat(100 * 1024 + 1) });
    expect(await rescanChanges(t, w)).toBe('done');
    expect(t.changed('base')).toEqual([]);
    await rescanChanges(t, w, { full: true });
    expect(t.changed('base')).toEqual(['big.qmd']);
  });

  it('reports missing base path', async () => {
    const oid = await gitBlobOid('a');
    const t = createChangeTracker({ baseOids: new Map([['gone.qmd', oid]]), syncedOids: new Map(), isCommittable: () => true });
    expect(await rescanChanges(t, ws({}), { knownPaths: ['gone.qmd'] })).toBe('done');
    expect(t.changed('base')).toEqual(['gone.qmd']);
  });

  it('times out', async () => {
    const t = createChangeTracker({ baseOids: new Map(), syncedOids: new Map(), isCommittable: () => true });
    expect(await rescanChanges(t, ws({ 'a.qmd': 'a' }, true), { timeoutMs: 20 })).toBe('timeout');
  });
});
