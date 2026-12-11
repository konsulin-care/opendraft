import { describe, expect, it } from 'vitest';

import { reviewInbox } from '../src/inbox';
import type { InboxManuscript } from '../src/inbox';
import type { ReviewRound } from '../src/rounds';
import type { Thread } from '../src/threads';

const NOW = new Date('2026-01-10T00:00:00Z');

/**
 * Build a round with the given facts, defaulting to an idle round.
 *
 * @param extras - Round fields to override.
 * @returns A review round.
 */
function round(extras: Partial<ReviewRound> = {}): ReviewRound {
  return {
    index: 1,
    path: 'manuscripts/x/_review/20260101-000000-budi.yml',
    author: 'budi',
    base: 'a'.repeat(40),
    start: '20260101-000000',
    end: null,
    reviewers: [],
    sessions: [],
    verdicts: {},
    awaiting: [],
    overdue: false,
    ...extras,
  };
}

/**
 * Build an open thread created inside the latest round.
 *
 * @param id - Thread identifier.
 * @param at - ISO timestamp of the thread.
 * @returns An open comment thread.
 */
function thread(id: string, at: string): Thread {
  return {
    id,
    author: 'sari',
    kind: 'comment',
    base: 'a'.repeat(40),
    at,
    state: 'open',
    replies: [],
  };
}

/**
 * Build a manuscript from its latest round and threads.
 *
 * @param id - Manuscript identifier.
 * @param latest - Latest round of the manuscript.
 * @param threads - Threads of the manuscript.
 * @returns An inbox manuscript.
 */
function manuscript(
  id: string,
  latest: ReviewRound,
  threads: Thread[] = [],
): InboxManuscript {
  return { id, rounds: [latest], threads };
}

describe('reviewInbox entries', () => {
  it('returns a review entry when @sari awaits in the latest round for sari', () => {
    const entries = reviewInbox(
      [manuscript('paper-a', round({ awaiting: ['@Sari'], due: '2026-01-20' }))],
      'sari',
      NOW,
    );

    expect(entries).toHaveLength(1);
    expect(entries[0]?.kind).toBe('review');
    expect(entries[0]?.manuscriptId).toBe('paper-a');
    expect(entries[0]?.roundIndex).toBe(1);
    expect(entries[0]?.due).toBe('2026-01-20');
  });
});

describe('reviewInbox revise entries', () => {
  it('returns a revise entry for the round author when changes are requested', () => {
    const entries = reviewInbox(
      [
        manuscript(
          'paper-b',
          round({
            author: 'sari',
            awaiting: ['@budi'],
            verdicts: { budi: 'changes-requested' },
          }),
          [
            thread('th-1', '2026-01-02T00:00:00Z'),
            thread('th-2', '2026-01-03T00:00:00Z'),
          ],
        ),
      ],
      'sari',
      NOW,
    );

    expect(entries).toHaveLength(1);
    expect(entries[0]?.kind).toBe('revise');
    expect(entries[0]?.openPoints).toBe(2);
  });
});

describe('reviewInbox ordering', () => {
  it('sorts overdue entries before others and then by due date', () => {
    const entries = reviewInbox(
      [
        manuscript(
          'paper-late',
          round({ awaiting: ['@sari'], due: '2026-01-01', overdue: true }),
        ),
        manuscript(
          'paper-soon',
          round({ awaiting: ['@sari'], due: '2026-01-15' }),
        ),
        manuscript(
          'paper-later',
          round({ awaiting: ['@sari'], due: '2026-02-01' }),
        ),
      ],
      'sari',
      NOW,
    );

    expect(entries.map((entry) => entry.manuscriptId)).toEqual([
      'paper-late',
      'paper-soon',
      'paper-later',
    ]);
  });
});
