import { describe, expect, it, vi } from 'vitest';
import { createAnchorCache } from './anchor-cache';
import type { ThreadItem } from '@opendraft/review';

/** Text-level item anchored in one manuscript file. */
const item: ThreadItem = {
  id: 'budi-7k2f',
  file: 'blocks/_intro.qmd',
  start: 2,
  end: 3,
  exact: 'B',
  at: '2026-11-27T10:15:00Z',
};

describe('createAnchorCache', () => {
  it('returns the stored result and does not call the anchor function again for unchanged file text', () => {
    const result = { status: 'in-place' as const, start: 2, end: 3, file: 'blocks/_intro.qmd' };
    const anchorFn = vi.fn(() => result);
    const cache = createAnchorCache(anchorFn);
    const files = new Map([['blocks/_intro.qmd', 'ABC']]);

    expect(cache.get(item, files)).toBe(result);
    expect(cache.get(item, new Map([['blocks/_intro.qmd', 'ABC']]))).toBe(result);
    expect(anchorFn).toHaveBeenCalledTimes(1);
  });

  it('recomputes when the file text changes', () => {
    const anchorFn = vi
      .fn()
      .mockReturnValueOnce({ status: 'in-place', start: 2, end: 3 })
      .mockReturnValueOnce({ status: 'moved', start: 4, end: 5 });
    const cache = createAnchorCache(anchorFn);

    expect(cache.get(item, new Map([['blocks/_intro.qmd', 'ABC']]))).toMatchObject({
      status: 'in-place',
    });
    expect(cache.get(item, new Map([['blocks/_intro.qmd', 'XABC']]))).toMatchObject({
      status: 'moved',
    });
    expect(anchorFn).toHaveBeenCalledTimes(2);
  });
});
