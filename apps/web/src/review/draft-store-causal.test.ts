import { describe, expect, it } from 'vitest';

import {
  createMemoryDraftStorage,
  createReviewDraftStore,
  reviewDraftStorageKey,
} from './draft-store';

/** Fixed clock used by every fixture. */
const NOW = new Date('2026-11-27T10:15:00Z');
const THREAD = 'sari-7k2f';

/**
 * Build a draft store whose thread reports one latest timestamp.
 *
 * @param latest - Latest timestamp the fake fold reports for the thread.
 * @returns A store with a frozen clock and deterministic ids.
 */
function makeStore(latest: string | undefined) {
  return createReviewDraftStore(
    createMemoryDraftStorage(),
    reviewDraftStorageKey('acme/paper', 'paper'),
    {
      login: 'budi',
      base: 'a'.repeat(40),
      now: () => NOW,
      random: () => 0,
      latestAt: (threadId) => (threadId === THREAD ? latest : undefined),
    },
  );
}

describe('review draft store causal timestamps', () => {
  it('stamps replies and decisions after a future thread item when the clock is behind', () => {
    const latest = '2026-11-27T10:20:00Z';
    const store = makeStore(latest);

    const reply = store.reply(THREAD, 'Acknowledged.');
    store.stageDecision(THREAD, 'resolved');
    const decision = store.decisions()[0];

    expect(Date.parse(reply.at)).toBeGreaterThanOrEqual(Date.parse(latest) + 1);
    expect(reply.at).toBe('2026-11-27T10:20:00.001Z');
    expect(decision?.at).toBe('2026-11-27T10:20:00.001Z');
  });

  it('keeps the clock time when it is already later than the thread item', () => {
    const store = makeStore('2026-11-27T10:00:00Z');

    expect(store.reply(THREAD, 'Acknowledged.').at).toBe('2026-11-27T10:15:00Z');
    store.stageDecision(THREAD, 'resolved');
    expect(store.decisions()[0]?.at).toBe('2026-11-27T10:15:00Z');
  });
});
