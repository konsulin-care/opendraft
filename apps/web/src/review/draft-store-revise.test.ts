import { describe, expect, it } from 'vitest';

import {
  createMemoryDraftStorage,
  createReviewDraftStore,
  reviewDraftStorageKey,
} from './draft-store';
import type { DraftStorage } from './draft-store';

/** Fixed clock used by every fixture. */
const NOW = new Date('2026-11-27T10:15:00Z');

/** Deterministic random source yielding a different base36 suffix per call. */
function sequenceRandom(): () => number {
  let next = 0;
  return () => {
    const value = (next % 36) / 36;
    next += 1;
    return value;
  };
}

/**
 * Build a draft store over a fresh memory storage.
 *
 * @param storage - Optional shared storage for reload scenarios.
 * @param key - Storage key, defaults to the paper draft key.
 * @param taken - Ids already used in the manuscript.
 * @returns A store with a frozen clock and deterministic item ids.
 */
function makeStore(
  storage: DraftStorage = createMemoryDraftStorage(),
  key = reviewDraftStorageKey('acme/paper', 'paper'),
  taken: ReadonlySet<string> = new Set(),
) {
  return createReviewDraftStore(storage, key, {
    login: 'budi',
    base: 'a'.repeat(40),
    now: () => NOW,
    random: sequenceRandom(),
    taken,
  });
}

/** A new thread anchored to the first paragraph of the intro block. */
const NEW_ITEM = {
  file: 'blocks/_intro.qmd',
  start: 2,
  end: 3,
  exact: 'B',
  comment: 'Consider tightening this sentence.',
};

describe('review draft reply ids', () => {
  it('assigns unique <login>-<base36> ids that avoid taken ids and writes them', () => {
    const store = makeStore(createMemoryDraftStorage(), undefined, new Set(['budi-0123']));

    const first = store.reply('budi-7k2f', 'First note.');
    const second = store.reply('budi-7k2f', 'Second note.');

    expect(first.id).toMatch(/^budi-[0-9a-z]{4}$/);
    expect(first.id).not.toBe('budi-0123');
    expect(second.id).not.toBe(first.id);

    const session = store.toSession();
    expect(session.items).toContainEqual(
      expect.objectContaining({ re: 'budi-7k2f', id: first.id, comment: 'First note.' }),
    );
    expect(session.items).toContainEqual(
      expect.objectContaining({ re: 'budi-7k2f', id: second.id, comment: 'Second note.' }),
    );
  });
});

describe('review draft revise', () => {
  it('stages a revise on the author item as a response carrying re and revise', () => {
    const store = makeStore();
    const item = store.addItem(NEW_ITEM);

    const staged = store.revise(item.id, { comment: 'Sharper wording.' });

    expect(staged).toMatchObject({
      targetId: item.id,
      revise: { comment: 'Sharper wording.' },
      at: '2026-11-27T10:15:00Z',
    });
    const session = store.toSession();
    expect(session.items).toContainEqual(
      expect.objectContaining({
        re: item.id,
        revise: { comment: 'Sharper wording.' },
        at: '2026-11-27T10:15:00Z',
      }),
    );
  });
});

describe('review draft retract', () => {
  it('stages a retract on the author item as a retracted decision response', () => {
    const store = makeStore();
    const item = store.addItem(NEW_ITEM);

    store.retract(item.id);

    const session = store.toSession();
    expect(session.items).toContainEqual(
      expect.objectContaining({
        re: item.id,
        decision: 'retracted',
        at: '2026-11-27T10:15:00Z',
      }),
    );
  });

  it('keeps staged revisions and retractions across a reload', async () => {
    const storage = createMemoryDraftStorage();
    const key = reviewDraftStorageKey('acme/paper', 'paper');
    const store = makeStore(storage, key);
    const item = store.addItem(NEW_ITEM);
    store.revise(item.id, { replace: 'X' });
    store.retract(item.id);
    await store.flush();

    const restored = makeStore(storage, key);
    await restored.load();

    const session = restored.toSession();
    expect(session.items).toContainEqual(
      expect.objectContaining({ re: item.id, revise: { replace: 'X' } }),
    );
    expect(session.items).toContainEqual(
      expect.objectContaining({ re: item.id, decision: 'retracted' }),
    );
  });
});
