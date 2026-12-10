// @vitest-environment jsdom
/**
 * Review filter storage tests: filters are restored per project key, broken
 * stored values fall back to the given default, and the hook writes every
 * update so a remount starts from the saved filter.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import { DEFAULT_FILTER } from './thread-filter';
import type { ThreadFilterSet } from './thread-filter';
import { loadFilter, saveFilter, usePersistedFilter } from './review-filter-store';

/** Storage key of project `a`. */
const KEY_A = 'opendraft:review-filter:a';

/** A filter that differs from the default in every group. */
const CUSTOM: ThreadFilterSet = {
  status: ['accepted', 'resolved'],
  kinds: ['suggestion'],
  people: { mine: true, mentions: false, reviewers: ['ada'] },
  sections: ['blocks/methods.qmd'],
  round: 2,
};

afterEach(() => {
  localStorage.clear();
});

describe('loadFilter', () => {
  it('restores a saved filter for the same project only', () => {
    saveFilter('a', CUSTOM);

    expect(loadFilter('a', DEFAULT_FILTER)).toEqual(CUSTOM);
    expect(loadFilter('b', DEFAULT_FILTER)).toEqual(DEFAULT_FILTER);
  });

  it('falls back when the key is missing', () => {
    expect(loadFilter('missing', DEFAULT_FILTER)).toEqual(DEFAULT_FILTER);
    expect(loadFilter(undefined, DEFAULT_FILTER)).toEqual(DEFAULT_FILTER);
  });

  it('falls back on corrupt JSON', () => {
    localStorage.setItem(KEY_A, '{not json');

    expect(loadFilter('a', DEFAULT_FILTER)).toEqual(DEFAULT_FILTER);
  });

  it('falls back on a wrongly shaped value', () => {
    localStorage.setItem(KEY_A, JSON.stringify({ status: ['bogus'] }));
    expect(loadFilter('a', DEFAULT_FILTER)).toEqual(DEFAULT_FILTER);

    localStorage.setItem(KEY_A, JSON.stringify({ ...CUSTOM, people: { mine: 'yes' } }));
    expect(loadFilter('a', DEFAULT_FILTER)).toEqual(DEFAULT_FILTER);
  });

  it('falls back when storage access throws', () => {
    const original = Storage.prototype.getItem;
    Storage.prototype.getItem = () => {
      throw new Error('denied');
    };

    try {
      expect(loadFilter('a', DEFAULT_FILTER)).toEqual(DEFAULT_FILTER);
    } finally {
      Storage.prototype.getItem = original;
    }
  });
});

describe('saveFilter', () => {
  it('is a no-op without a project key', () => {
    saveFilter(undefined, CUSTOM);

    expect(localStorage.length).toBe(0);
  });
});

describe('usePersistedFilter', () => {
  it('writes every update and restores it on remount', () => {
    const first = renderHook(() => usePersistedFilter('a', DEFAULT_FILTER));

    expect(first.result.current[0]).toEqual(DEFAULT_FILTER);

    act(() => first.result.current[1](CUSTOM));

    expect(first.result.current[0]).toEqual(CUSTOM);
    expect(JSON.parse(localStorage.getItem(KEY_A) ?? 'null')).toEqual(CUSTOM);

    first.unmount();

    const second = renderHook(() => usePersistedFilter('a', DEFAULT_FILTER));
    expect(second.result.current[0]).toEqual(CUSTOM);
  });
});
