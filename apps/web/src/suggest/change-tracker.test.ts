import { webcrypto } from 'node:crypto';
import { gitBlobOid } from '@opendraft/git';
import { beforeAll, describe, expect, it } from 'vitest';
import { createChangeTracker } from './change-tracker';

const P = 'manuscripts/a/blocks/x.qmd';

async function maps() {
  const oid = await gitBlobOid('hello');
  return { baseOids: new Map([[P, oid]]), syncedOids: new Map([[P, oid]]) };
}

describe('createChangeTracker', () => {
  beforeAll(() => {
    if (!globalThis.crypto?.subtle) {
      Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
    }
  });

  it('marks edits changed and clears on revert', async () => {
    const t = createChangeTracker({ ...(await maps()), isCommittable: () => true });
    let n = 0;
    t.subscribe(() => n++);
    await t.record(P, 'edited');
    expect(t.changed('base')).toEqual([P]);
    await t.record(P, 'hello');
    expect(t.changed('base')).toEqual([]);
    expect(n).toBe(2);
  });

  it('null marks removed; non-committable never reported', async () => {
    const t = createChangeTracker({
      ...(await maps()),
      isCommittable: (p) => !p.endsWith('.png'),
    });
    await t.record(P, null);
    await t.record('manuscripts/a/img.png', 'x');
    expect(t.changed('base')).toEqual([P]);
    expect(t.changed('synced')).toEqual([P]);
  });

  it('restores from snapshot', async () => {
    const m = await maps();
    const t = createChangeTracker({ ...m, isCommittable: () => true });
    await t.record(P, 'x');
    await t.record('new.qmd', 'y');
    const t2 = createChangeTracker({ ...m, isCommittable: () => true, snapshot: t.snapshot() });
    expect(t2.changed('base')).toEqual(t.changed('base'));
    expect(t2.changed('synced')).toEqual(t.changed('synced'));
  });
});
