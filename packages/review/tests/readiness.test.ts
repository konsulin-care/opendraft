import { describe, expect, it } from 'vitest';

import { roundReadiness } from '../src/readiness';
import type { ReviewRound } from '../src/rounds';
import type { Thread } from '../src/threads';

const BASE = 'a'.repeat(40);

/**
 * Build a round with the fields readiness inspects.
 *
 * @param extras - Round facts to override.
 * @returns A complete review round.
 */
function round(extras: Partial<ReviewRound> = {}): ReviewRound {
  return {
    index: 1,
    path: 'manuscripts/x/_review/20260101-000000-budi.yml',
    author: 'budi',
    base: BASE,
    start: '20260101-000000',
    end: null,
    reviewers: ['cara', 'dodi'],
    sessions: [],
    verdicts: {},
    awaiting: [],
    overdue: false,
    ...extras,
  };
}

/**
 * Build a folded thread with the fields readiness inspects.
 *
 * @param id - Thread id.
 * @param at - UTC timestamp of the thread.
 * @param extras - Thread facts to override.
 * @returns A folded thread.
 */
function thread(
  id: string,
  at: string,
  extras: Partial<Thread> = {},
): Thread {
  return {
    id,
    author: 'budi',
    kind: 'comment',
    base: BASE,
    at,
    state: 'open',
    replies: [],
    ...extras,
  };
}

describe('roundReadiness open points', () => {
  it('counts open, non-retracted threads whose at falls inside the round', () => {
    const threads = [
      thread('budi-1', '2026-01-01T00:00:00Z'),
      thread('budi-2', '2026-01-02T12:00:00Z'),
      thread('budi-3', '2026-01-03T23:59:59Z'),
      thread('budi-4', '2026-01-02T12:00:00Z', { state: 'resolved' }),
      thread('budi-5', '2026-01-02T12:00:00Z', { retracted: true }),
      thread('budi-6', '2026-01-04T00:00:00Z'),
      thread('budi-7', '2025-12-31T23:59:59Z'),
    ];

    const readiness = roundReadiness(
      round({ end: '20260104-000000' }),
      threads,
    );

    expect(readiness.openPoints).toBe(3);
  });
});

describe('roundReadiness verdicts', () => {
  it('sets revisionNeeded when any latest verdict in the round is changes-requested', () => {
    const readiness = roundReadiness(
      round({ verdicts: { cara: 'approve', dodi: 'changes-requested' } }),
      [],
    );

    expect(readiness.revisionNeeded).toBe(true);
    expect(readiness.approvedBy).toEqual(['cara']);
  });

  it('keeps revisionNeeded false when every verdict approves or comments', () => {
    const readiness = roundReadiness(
      round({ verdicts: { cara: 'approve', dodi: 'comment' } }),
      [],
    );

    expect(readiness.revisionNeeded).toBe(false);
  });
});

describe('roundReadiness ready', () => {
  it('reports ready with awaiting reviewers and open points when no verdict is changes-requested', () => {
    const commented = round({
      verdicts: { cara: 'approve', dodi: 'comment' },
      awaiting: ['dodi'],
    });

    expect(roundReadiness(commented, []).ready).toBe(true);
    expect(
      roundReadiness(commented, [
        thread('budi-1', '2026-01-02T00:00:00Z'),
      ]).ready,
    ).toBe(true);
    expect(roundReadiness(round(), []).ready).toBe(true);
  });

  it('reports not ready when any latest verdict in the round is changes-requested', () => {
    const readiness = roundReadiness(
      round({ verdicts: { cara: 'approve', dodi: 'changes-requested' } }),
      [],
    );

    expect(readiness.ready).toBe(false);
  });
});
