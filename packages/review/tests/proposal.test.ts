import { describe, expect, it } from 'vitest';

import { openThreadCount, pendingDecisionCount, threadsForProposal } from '../src/proposal';
import type { Thread, ThreadReply, ThreadState } from '../src/threads';

const COMMIT_A = 'a'.repeat(40);
const COMMIT_B = 'b'.repeat(40);
const COMMIT_C = 'c'.repeat(40);

/**
 * Build a thread with the fields the proposal helpers care about.
 *
 * @param id - Thread id.
 * @param base - Effective base commit SHA.
 * @param state - Folded thread state.
 * @returns A minimal folded thread.
 */
function thread(id: string, base: string, state: ThreadState): Thread {
  return {
    id,
    author: 'budi',
    kind: 'comment',
    base,
    at: '2026-01-01T10:00:00Z',
    state,
    replies: [],
  };
}

describe('threadsForProposal', () => {
  it('returns only threads whose effective base is one of the proposal commits', () => {
    const threads = [
      thread('budi-1', COMMIT_A, 'open'),
      thread('budi-2', COMMIT_B, 'open'),
      thread('budi-3', COMMIT_C, 'open'),
    ];

    const result = threadsForProposal(threads, new Set([COMMIT_A, COMMIT_C]));

    expect(result.map((entry) => entry.id)).toEqual(['budi-1', 'budi-3']);
  });

  it('returns every state of a matching base, not only open threads', () => {
    const threads = [
      thread('budi-1', COMMIT_A, 'resolved'),
      thread('budi-2', COMMIT_A, 'accepted'),
      thread('budi-3', COMMIT_A, 'rejected'),
    ];

    const result = threadsForProposal(threads, new Set([COMMIT_A]));

    expect(result.map((entry) => entry.state)).toEqual([
      'resolved',
      'accepted',
      'rejected',
    ]);
  });

  it('returns no threads when no commit matches', () => {
    const threads = [thread('budi-1', COMMIT_A, 'open')];

    expect(threadsForProposal(threads, new Set([COMMIT_B]))).toEqual([]);
  });
});

describe('openThreadCount', () => {
  it('counts open threads and ignores resolved, accepted and rejected ones', () => {
    const threads = [
      thread('budi-1', COMMIT_A, 'open'),
      thread('budi-2', COMMIT_A, 'resolved'),
      thread('budi-3', COMMIT_A, 'accepted'),
      thread('budi-4', COMMIT_A, 'rejected'),
      thread('budi-5', COMMIT_B, 'open'),
    ];

    expect(openThreadCount(threads)).toBe(2);
  });

  it('counts zero for an empty list', () => {
    expect(openThreadCount([])).toBe(0);
  });
});

/** Build a reply with a pending flag. */
function reply(pending?: boolean): ThreadReply {
  return {
    author: 'sari',
    decision: 'accepted',
    at: '2026-01-01T11:00:00Z',
    applied: false,
    ...(pending === undefined ? {} : { pending }),
  };
}

describe('pendingDecisionCount', () => {
  it('counts replies with pending true across the given threads', () => {
    const threads: Thread[] = [
      { ...thread('budi-1', COMMIT_A, 'open'), replies: [reply(true), reply(true)] },
      { ...thread('budi-2', COMMIT_B, 'open'), replies: [reply(true), reply(false)] },
      { ...thread('budi-3', COMMIT_C, 'resolved'), replies: [reply(false)] },
    ];

    expect(pendingDecisionCount(threads)).toBe(3);
  });

  it('counts zero when no reply is pending', () => {
    const threads: Thread[] = [
      { ...thread('budi-1', COMMIT_A, 'open'), replies: [reply(false), reply()] },
      thread('budi-2', COMMIT_A, 'open'),
    ];

    expect(pendingDecisionCount(threads)).toBe(0);
    expect(pendingDecisionCount([])).toBe(0);
  });
});
