import { describe, expect, it } from 'vitest';

import { checkAppendOnly } from '../src/append-only';
import { checkAppendOnly as exportedCheckAppendOnly } from '../src/index';
import type { ReviewSession, ThreadItem } from '../src/session-io';

const BASE = 'a'.repeat(40);

/**
 * Build a thread item for append-only checks.
 *
 * @param id - Thread id.
 * @param overrides - Fields to override.
 * @returns A thread item.
 */
function thread(id: string, overrides: Partial<ThreadItem> = {}): ThreadItem {
  return {
    id,
    file: 'blocks/_intro.qmd',
    start: 2,
    end: 3,
    exact: 'B',
    comment: 'Tighten this',
    at: '2026-11-27T10:15:00Z',
    ...overrides,
  };
}

/**
 * Build a session from items.
 *
 * @param items - Session items.
 * @returns A session with the fixed schema and base.
 */
function session(items: ReviewSession['items']): ReviewSession {
  return { schema: 'opendraft/review@1', base: BASE, items };
}

describe('checkAppendOnly accepts pure appends', () => {
  it('returns no errors for a new file', () => {
    expect(checkAppendOnly(null, session([thread('budi-7k2f')]))).toEqual([]);
  });

  it('returns no errors when only appending items', () => {
    const previous = session([thread('budi-7k2f')]);
    const next = session([
      thread('budi-7k2f'),
      { re: 'budi-7k2f', at: '2026-11-28T09:00:00Z', comment: 'Reply' },
    ]);
    expect(checkAppendOnly(previous, next)).toEqual([]);
  });

  it('accepts an unchanged session', () => {
    const previous = session([thread('budi-7k2f')]);
    expect(checkAppendOnly(previous, session([thread('budi-7k2f')]))).toEqual(
      [],
    );
  });
});

describe('checkAppendOnly rejects item edits', () => {
  it('reports an edited comment by index and item id', () => {
    const previous = session([thread('budi-7k2f')]);
    const next = session([thread('budi-7k2f', { comment: 'Reworded' })]);
    const errors = checkAppendOnly(previous, next);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('items[0]');
    expect(errors[0]).toContain('budi-7k2f');
    expect(errors[0]).toContain('edited');
  });

  it('reports an edited response by its re target', () => {
    const previous = session([
      {
        re: 'budi-7k2f',
        comment: 'Looks good',
        at: '2026-11-28T09:00:00Z',
      },
    ]);
    const next = session([
      {
        re: 'budi-7k2f',
        comment: 'Looks bad',
        at: '2026-11-28T09:00:00Z',
      },
    ]);
    const errors = checkAppendOnly(previous, next);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('budi-7k2f');
  });

  it('reports a removed item', () => {
    const previous = session([thread('budi-7k2f'), thread('budi-9x1q')]);
    const next = session([thread('budi-7k2f')]);
    const errors = checkAppendOnly(previous, next);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('items[1]');
    expect(errors[0]).toContain('budi-9x1q');
  });
});

describe('checkAppendOnly rejects header changes', () => {
  it('reports a changed base', () => {
    const previous = session([thread('budi-7k2f')]);
    const next = { ...session([thread('budi-7k2f')]), base: 'b'.repeat(40) };
    const errors = checkAppendOnly(previous, next);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('base');
  });

  it('reports a changed schema', () => {
    const previous = session([thread('budi-7k2f')]);
    const next = {
      ...session([thread('budi-7k2f')]),
      schema: 'opendraft/review@2' as ReviewSession['schema'],
    };
    const errors = checkAppendOnly(previous, next);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('schema');
  });

  it('reports a changed summary', () => {
    const previous = { ...session([thread('budi-7k2f')]), summary: 'One' };
    const next = { ...session([thread('budi-7k2f')]), summary: 'Two' };
    const errors = checkAppendOnly(previous, next);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('summary');
  });
});

describe('checkAppendOnly exports', () => {
  it('is exported from the package index', () => {
    expect(exportedCheckAppendOnly).toBe(checkAppendOnly);
  });
});
