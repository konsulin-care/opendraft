import { describe, expect, it } from 'vitest';

import { bulkTargets } from '../src/bulk';
import type { ReviewRound } from '../src/rounds';
import type { ReviewDecision } from '../src/session-io';
import type { Thread } from '../src/threads';

const BASE = 'a'.repeat(40);

/**
 * Build a folded thread with sensible defaults.
 *
 * @param id - Thread id.
 * @param overrides - Fields overriding the defaults.
 * @returns A folded thread ready for bulk selection.
 */
function thread(id: string, overrides: Partial<Thread> = {}): Thread {
  return {
    id,
    author: 'budi',
    kind: 'comment',
    file: 'chapter.md',
    base: BASE,
    at: '2026-01-01T10:00:00Z',
    state: 'open',
    replies: [],
    ...overrides,
  };
}

/**
 * Build a review round spanning the first day of 2026.
 *
 * @returns A round used by the round filter.
 */
function round(): ReviewRound {
  return {
    index: 1,
    path: 'manuscripts/x/_review/20260101-000000-zara.yml',
    author: 'zara',
    base: BASE,
    start: '20260101-000000',
    end: '20260102-000000',
    reviewers: [],
    sessions: [],
    verdicts: {},
    awaiting: [],
    overdue: false,
  };
}

const allowAll = (): boolean => true;

describe('bulkTargets filters', () => {
  it('returns open threads matching reviewer, file and round filters that the actor may decide', () => {
    const threads: Thread[] = [
      thread('budi-1', { file: 'chapter.md' }),
      thread('sari-1', { author: 'sari' }),
      thread('budi-2', { file: 'other.md' }),
      thread('budi-3', { at: '2026-01-02T10:00:00Z' }),
      thread('budi-4', { state: 'resolved' }),
      thread('budi-5', { author: 'sari', file: 'chapter.md' }),
      thread('budi-6', { retracted: true }),
      thread('budi-7', { author: 'blocked' }),
    ];
    const decide = (candidate: Thread): boolean =>
      candidate.author !== 'blocked';

    const result = bulkTargets(
      threads,
      { reviewer: 'budi', file: 'chapter.md', round: round() },
      'resolved',
      decide,
    );

    expect(result.ids).toEqual(['budi-1']);
    expect(result.skipped).toEqual([]);
  });

  it('compares the reviewer filter case-insensitively', () => {
    const result = bulkTargets(
      [thread('budi-1')],
      { reviewer: 'BUDI' },
      'resolved',
      allowAll,
    );

    expect(result.ids).toEqual(['budi-1']);
  });
});

describe('bulkTargets accepted overlap', () => {
  it('skips suggestions overlapping another selected suggestion in the same file', () => {
    const threads: Thread[] = [
      thread('budi-1', { kind: 'suggestion', start: 0, end: 5 }),
      thread('budi-2', { kind: 'suggestion', start: 3, end: 8 }),
      thread('budi-3', { kind: 'suggestion', file: 'other.md', start: 3, end: 8 }),
      thread('budi-4', { kind: 'suggestion', start: 10, end: 12 }),
    ];

    const result = bulkTargets(threads, {}, 'accepted', allowAll);

    expect(result.ids).toEqual(['budi-1', 'budi-3', 'budi-4']);
    expect(result.skipped).toEqual(['budi-2']);
  });

  it('skips zero-length insertions at the same point in the same file', () => {
    const threads: Thread[] = [
      thread('budi-1', { kind: 'suggestion', start: 4, end: 4 }),
      thread('budi-2', { kind: 'suggestion', start: 4, end: 4 }),
    ];

    const result = bulkTargets(threads, {}, 'accepted', allowAll);

    expect(result.ids).toEqual(['budi-1']);
    expect(result.skipped).toEqual(['budi-2']);
  });

  it('does not skip overlapping suggestions for non-accepted decisions', () => {
    const threads: Thread[] = [
      thread('budi-1', { kind: 'suggestion', start: 0, end: 5 }),
      thread('budi-2', { kind: 'suggestion', start: 3, end: 8 }),
    ];
    const decision: ReviewDecision = 'rejected';

    const result = bulkTargets(threads, {}, decision, allowAll);

    expect(result.ids).toEqual(['budi-1', 'budi-2']);
    expect(result.skipped).toEqual([]);
  });
});
