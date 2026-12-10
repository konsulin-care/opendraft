/**
 * thread-search tests: case-insensitive matching over the searchable thread
 * fields and the blank-query passthrough.
 */
import type { Thread } from '@opendraft/review';
import { describe, expect, it } from 'vitest';

import { matchesThreadQuery } from './thread-search';

/** Build a minimal thread whose searchable fields a test can override. */
function thread(overrides: Partial<Thread> = {}): Thread {
  return {
    id: 't-1',
    author: 'budi',
    kind: 'comment',
    base: 'a'.repeat(40),
    at: '2026-11-27T10:00:00Z',
    state: 'open',
    replies: [],
    ...overrides,
  };
}

describe('matchesThreadQuery', () => {
  it('matches every thread for a blank query', () => {
    expect(matchesThreadQuery(thread(), '')).toBe(true);
    expect(matchesThreadQuery(thread(), '   ')).toBe(true);
  });

  it('matches the comment case-insensitively', () => {
    expect(matchesThreadQuery(thread({ comment: 'Needs a Citation' }), 'citation')).toBe(true);
    expect(matchesThreadQuery(thread({ comment: 'Needs a citation' }), 'NOPE')).toBe(false);
  });

  it('matches reply text case-insensitively', () => {
    const item = thread({
      replies: [
        { author: 'sari', comment: 'Agreed, please fix', at: '2026-11-27T11:00:00Z', applied: false },
      ],
    });
    expect(matchesThreadQuery(item, 'PLEASE FIX')).toBe(true);
  });

  it('matches the suggested replacement and the quoted exact text', () => {
    expect(matchesThreadQuery(thread({ exact: 'old words', replace: 'New Wording' }), 'wording')).toBe(true);
    expect(matchesThreadQuery(thread({ exact: 'Quoted Passage' }), 'quoted')).toBe(true);
  });

  it('matches the author login, the transcribed from name and Anonymous for a local thread', () => {
    expect(matchesThreadQuery(thread({ author: 'budi' }), 'BUDI')).toBe(true);
    expect(matchesThreadQuery(thread({ author: 'budi', from: 'Abua Kim' }), 'abua')).toBe(true);
    expect(matchesThreadQuery(thread({ author: '_local' }), 'anonymous')).toBe(true);
  });

  it('matches the author of a reply', () => {
    const item = thread({
      replies: [
        { author: 'sari', comment: 'Agreed', at: '2026-11-27T11:00:00Z', applied: false },
      ],
    });
    expect(matchesThreadQuery(item, 'SARI')).toBe(true);
  });

  it('matches a thread by its section label', () => {
    const item = thread({ file: 'blocks/_methods.qmd' });
    expect(matchesThreadQuery(item, 'methods')).toBe(true);
  });
});
