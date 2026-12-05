import { describe, expect, it } from 'vitest';

import { parseSession } from '@opendraft/review';
import { MemoryWorkspace } from '@opendraft/workspace';

import {
  createMemoryDraftStorage,
  createReviewDraftStore,
  reviewDraftStorageKey,
} from './draft-store';
import { flushReviewDraft } from './flush-review-draft';
import type { FlushReviewDraftOptions } from './flush-review-draft';
import type { DraftStorage } from './draft-store';
import type { WorkspaceAdapter } from '@opendraft/workspace';

/** Manuscript directory used by every fixture. */
const DIR = 'manuscripts/paper';

/** Fixed save instant. */
const NOW = new Date('2026-11-27T10:15:00Z');

/** Base commit the flushed session claims. */
const BASE = 'a'.repeat(40);

/** Storage key of the paper draft. */
const KEY = reviewDraftStorageKey('acme/paper', 'paper');

/** A draft item owned by `budi`. */
const ITEM = {
  file: 'blocks/_intro.qmd',
  start: 2,
  end: 3,
  exact: 'B',
  comment: 'Consider tightening this sentence.',
};

/**
 * Build the flush options shared by every fixture.
 *
 * @param workspace - Workspace that receives the session file.
 * @param storage - Storage holding the draft.
 * @returns Flush options for the paper draft owned by `budi`.
 */
function flushOptions(
  workspace: WorkspaceAdapter,
  storage: DraftStorage,
): FlushReviewDraftOptions {
  return {
    workspace,
    storage,
    key: KEY,
    manuscriptDir: DIR,
    login: 'budi',
    base: BASE,
    now: NOW,
  };
}

/**
 * Seed a draft in storage and return that storage.
 *
 * @param login - Login owning the seeded item ids.
 * @returns Storage holding one persisted draft item.
 */
async function seededStorage(login = 'budi') {
  const storage = createMemoryDraftStorage();
  const store = createReviewDraftStore(storage, KEY, {
    login,
    base: BASE,
    now: () => NOW,
    random: () => 0,
  });
  store.addItem(ITEM);
  await store.flush();
  return storage;
}

/**
 * Assert that a written session file parses and matches the seeded item.
 *
 * @param workspace - Workspace holding the written file.
 * @param path - Repository-relative path of the session file.
 */
async function expectSessionFile(
  workspace: MemoryWorkspace,
  path: string,
): Promise<void> {
  const written = await workspace.readFile(path);
  expect(written).not.toBeNull();
  const parsed = parseSession(written as string);
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) return;
  expect(parsed.session.base).toBe(BASE);
  expect(parsed.session.items).toHaveLength(1);
  expect(parsed.session.items[0]).toMatchObject({
    id: 'budi-0000',
    comment: ITEM.comment,
  });
}

/**
 * Assert that a storage no longer holds any draft items.
 *
 * @param storage - Storage previously holding the flushed draft.
 */
async function expectDraftCleared(storage: DraftStorage): Promise<void> {
  const restored = createReviewDraftStore(storage, KEY, {
    login: 'budi',
    base: BASE,
  });
  await restored.load();
  expect(restored.unsavedCount()).toBe(0);
}

describe('flushReviewDraft', () => {
  it('writes the draft as a session file and clears the draft', async () => {
    const workspace = new MemoryWorkspace();
    const storage = await seededStorage();
    const path = await flushReviewDraft(flushOptions(workspace, storage));

    expect(path).toBe(`${DIR}/_review/20261127-101500-budi.yml`);
    await expectSessionFile(workspace, path as string);
    await expectDraftCleared(storage);
  });

  it('writes nothing and returns null for an empty draft', async () => {
    const workspace = new MemoryWorkspace();
    const storage = createMemoryDraftStorage();
    const path = await flushReviewDraft(flushOptions(workspace, storage));

    expect(path).toBeNull();
    expect(await workspace.listAll()).toEqual([]);
  });

  it('throws and writes nothing for a session that fails checkSession', async () => {
    const workspace = new MemoryWorkspace();
    const storage = await seededStorage('sari');

    await expect(
      flushReviewDraft(flushOptions(workspace, storage)),
    ).rejects.toThrow(/budi-/);

    expect(await workspace.listAll()).toEqual([]);
  });
});
