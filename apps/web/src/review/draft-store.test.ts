import { describe, expect, it } from 'vitest';

import {
  createMemoryDraftStorage,
  createReviewDraftStore,
  reviewDraftStorageKey,
} from './draft-store';

/** Fixed clock used by every fixture. */
const NOW = new Date('2026-11-27T10:15:00Z');

/**
 * Build a draft store over a fresh memory storage.
 *
 * @param storage - Optional shared storage for reload scenarios.
 * @param key - Storage key, defaults to the paper draft key.
 * @returns A store with a frozen clock and deterministic item ids.
 */
function makeStore(
  storage = createMemoryDraftStorage(),
  key = reviewDraftStorageKey('acme/paper', 'paper'),
) {
  return createReviewDraftStore(storage, key, {
    login: 'budi',
    base: 'a'.repeat(40),
    now: () => NOW,
    random: () => 0,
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

describe('review draft store items', () => {
  it('adds, edits and removes draft items before the session is sent', async () => {
    const store = makeStore();

    const item = store.addItem(NEW_ITEM);
    expect(item.id).toBe('budi-0000');
    expect(item.at).toBe('2026-11-27T10:15:00Z');
    expect(store.items()).toHaveLength(1);

    store.updateItem(item.id, { comment: 'Reworded note', replace: 'X' });
    expect(store.items()[0]).toMatchObject({
      id: 'budi-0000',
      comment: 'Reworded note',
      replace: 'X',
    });

    expect(store.removeItem(item.id)).toBe(true);
    expect(store.items()).toEqual([]);
    expect(store.removeItem(item.id)).toBe(false);
  });

  it('rejects updates for ids that are not draft items', () => {
    const store = makeStore();
    expect(() => store.updateItem('budi-zzzz', { comment: 'x' })).toThrow(
      /unknown draft item/i,
    );
  });
});

describe('review draft store undo', () => {
  it('reverts the last addItem, updateItem or removeItem and persists the result', async () => {
    const storage = createMemoryDraftStorage();
    const key = reviewDraftStorageKey('acme/paper', 'paper');
    const store = makeStore(storage, key);

    const item = store.addItem(NEW_ITEM);
    expect(store.undo()).toBe(true);
    expect(store.items()).toEqual([]);

    store.undo();
    store.addItem(NEW_ITEM);
    store.updateItem(item.id, { comment: 'Reworded note' });
    expect(store.undo()).toBe(true);
    expect(store.items()[0]).toMatchObject({ comment: NEW_ITEM.comment });

    store.removeItem(item.id);
    expect(store.items()).toEqual([]);
    expect(store.undo()).toBe(true);
    expect(store.items()).toHaveLength(1);

    await store.flush();
    const restored = makeStore(storage, key);
    await restored.load();
    expect(restored.items()).toHaveLength(1);
    expect(restored.items()[0]).toMatchObject({ id: item.id, comment: NEW_ITEM.comment });
  });

  it('leaves the draft unchanged when the history is empty', async () => {
    const storage = createMemoryDraftStorage();
    const key = reviewDraftStorageKey('acme/paper', 'paper');
    const store = makeStore(storage, key);
    store.addItem(NEW_ITEM);

    expect(store.undo()).toBe(true);
    expect(store.undo()).toBe(false);
    expect(store.items()).toEqual([]);

    await store.flush();
    const restored = makeStore(storage, key);
    await restored.load();
    expect(restored.items()).toEqual([]);
    expect(restored.undo()).toBe(false);
    expect(restored.items()).toEqual([]);
  });
});

describe('review draft store responses', () => {
  it('sets, changes and clears staged decisions and counts unsaved work', () => {
    const store = makeStore();
    expect(store.unsavedCount()).toBe(0);

    store.stageDecision('budi-7k2f', 'accepted');
    expect(store.decisionFor('budi-7k2f')).toBe('accepted');
    expect(store.unsavedCount()).toBe(1);

    store.stageDecision('budi-7k2f', 'rejected');
    expect(store.decisionFor('budi-7k2f')).toBe('rejected');
    expect(store.unsavedCount()).toBe(1);

    store.stageDecision('budi-7k2f', null);
    expect(store.decisionFor('budi-7k2f')).toBeUndefined();
    expect(store.unsavedCount()).toBe(0);
  });

  it('records replies to existing threads and counts them as unsaved', () => {
    const store = makeStore();
    const reply = store.reply('budi-7k2f', 'Agreed, will fix.');
    expect(reply).toMatchObject({
      re: 'budi-7k2f',
      comment: 'Agreed, will fix.',
      at: '2026-11-27T10:15:00Z',
    });
    expect(store.replies()).toHaveLength(1);
    expect(store.unsavedCount()).toBe(1);
  });
});

describe('review draft store persistence', () => {
  it('restores the draft through the storage adapter', async () => {
    const storage = createMemoryDraftStorage();
    const key = reviewDraftStorageKey('acme/paper', 'paper');
    const store = makeStore(storage, key);
    store.addItem(NEW_ITEM);
    store.reply('budi-7k2f', 'Agreed.');
    store.stageDecision('budi-7k2f', 'accepted');
    await store.flush();

    const restored = makeStore(storage, key);
    await restored.load();

    expect(restored.items()).toHaveLength(1);
    expect(restored.items()[0]).toMatchObject({
      id: 'budi-0000',
      exact: 'B',
      comment: 'Consider tightening this sentence.',
    });
    expect(restored.replies()[0]).toMatchObject({ re: 'budi-7k2f' });
    expect(restored.decisionFor('budi-7k2f')).toBe('accepted');
    expect(restored.unsavedCount()).toBe(3);
  });

  it('clear() empties the draft and removes the stored state', async () => {
    const storage = createMemoryDraftStorage();
    const key = 'review-draft:acme/paper:paper';
    const store = makeStore(storage, key);
    store.addItem(NEW_ITEM);
    store.stageDecision('budi-7k2f', 'resolved');
    await store.flush();
    expect(await storage.get(key)).not.toBeNull();

    await store.clear();

    expect(store.items()).toEqual([]);
    expect(store.replies()).toEqual([]);
    expect(store.decisions()).toEqual([]);
    expect(store.unsavedCount()).toBe(0);
    expect(await storage.get(key)).toBeNull();
  });
});

describe('review draft store validation', () => {
  it('ignores corrupted stored state and starts empty', async () => {
    const storage = createMemoryDraftStorage();
    const key = 'review-draft:acme/paper:paper';
    await storage.set(key, 'not json');

    const store = makeStore(storage, key);
    await store.load();

    expect(store.items()).toEqual([]);
    expect(store.unsavedCount()).toBe(0);
  });
});

describe('review draft store session', () => {
  it('serializes the draft into a review session for save', () => {
    const store = makeStore();
    store.addItem(NEW_ITEM);
    store.reply('budi-7k2f', 'Agreed.');
    store.stageDecision('budi-7k2f', 'accepted');

    const session = store.toSession();

    expect(session.schema).toBe('opendraft/review@1');
    expect(session.base).toBe('a'.repeat(40));
    expect(session.items).toHaveLength(3);
    expect(session.items[1]).toMatchObject({
      re: 'budi-7k2f',
      comment: 'Agreed.',
    });
    expect(session.items[2]).toMatchObject({
      re: 'budi-7k2f',
      decision: 'accepted',
    });
  });
});
