import { describe, expect, it } from 'vitest';

import { captureAnchor, parseSession, serializeSession } from '@opendraft/review';
import type { ReviewSession } from '@opendraft/review';
import { MemoryWorkspace } from '@opendraft/workspace';

import {
  createMemoryDraftStorage,
  createReviewDraftStore,
  reviewDraftStorageKey,
} from './draft-store';
import { flushReviewDraft } from './flush-review-draft';
import type { FlushReviewDraftOptions } from './flush-review-draft';
import { readSessionMeta, writeSessionMeta } from './session-meta';
import type { SessionMeta } from './session-meta';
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

/**
 * Read and parse a written session file.
 *
 * @param workspace - Workspace holding the written file.
 * @param path - Repository-relative path of the session file.
 * @returns The parsed session, asserting that parsing succeeded.
 */
async function readSessionFile(
  workspace: MemoryWorkspace,
  path: string,
): Promise<ReviewSession> {
  const written = await workspace.readFile(path);
  const parsed = parseSession(written as string);
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) throw new Error('session file did not parse');
  return parsed.session;
}

/** Block file with an open suggestion replacing `Hello` with `Hi`. */
const BLOCK = 'blocks/_intro.qmd';
const SPACED_BLOCK = '# Intro {#sec-intro .deo-intro}\n\nHello world\n';
const SUGGESTION_SESSION = `${DIR}/_review/20261127-100000-sari.yml`;
const FLUSHED_PATH = `${DIR}/_review/20261127-101500-budi.yml`;

/** Session file holding the open suggestion on the spaced block. */
function suggestionSession(): string {
  const start = SPACED_BLOCK.indexOf('Hello');
  return serializeSession({
    schema: 'opendraft/review@1',
    base: BASE,
    items: [{
      id: 'sari-7k2f', file: BLOCK,
      ...captureAnchor(SPACED_BLOCK, start, start + 'Hello'.length),
      replace: 'Hi', at: '2026-11-27T10:00:00Z',
    }],
  });
}

/** Draft storage holding budi's acceptance of `sari-7k2f`. */
async function acceptedStorage(): Promise<DraftStorage> {
  const storage = createMemoryDraftStorage();
  const store = createReviewDraftStore(storage, KEY, { login: 'budi', base: BASE, now: () => NOW });
  store.stageDecision('sari-7k2f', 'accepted');
  await store.flush();
  return storage;
}

describe('flushReviewDraft accepted suggestions', () => {
  it('splices the accepted replacement and keeps the heading blank line', async () => {
    const workspace = new MemoryWorkspace();
    await workspace.writeFile(`${DIR}/${BLOCK}`, SPACED_BLOCK);
    await workspace.writeFile(SUGGESTION_SESSION, suggestionSession());

    const path = await flushReviewDraft(flushOptions(workspace, await acceptedStorage()));

    expect(await workspace.readFile(`${DIR}/${BLOCK}`)).toBe(
      '# Intro {#sec-intro .deo-intro}\n\nHi world\n',
    );
    const session = await readSessionFile(workspace, path as string);
    expect(session.items).toContainEqual(
      expect.objectContaining({ re: 'sari-7k2f', decision: 'accepted' }),
    );
  });
});

describe('flushReviewDraft outdated suggestions', () => {
  it('throws without writing the session or clearing the draft', async () => {
    const workspace = new MemoryWorkspace();
    const changed = '# Intro {#sec-intro .deo-intro}\n\nChanged world\n';
    await workspace.writeFile(`${DIR}/${BLOCK}`, changed);
    await workspace.writeFile(SUGGESTION_SESSION, suggestionSession());
    const storage = await acceptedStorage();

    await expect(flushReviewDraft(flushOptions(workspace, storage))).rejects.toThrow();
    expect(await workspace.readFile(FLUSHED_PATH)).toBeNull();
    expect(await workspace.readFile(`${DIR}/${BLOCK}`)).toBe(changed);
    const store = await createReviewDraftStore(storage, KEY, { login: 'budi', base: BASE }).load();
    expect(store.unsavedCount()).toBe(1);
  });
});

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

describe('flushReviewDraft session meta', () => {
  it('writes verdict and request into the session and clears the meta', async () => {
    const workspace = new MemoryWorkspace();
    const storage = await seededStorage();
    const meta: SessionMeta = {
      verdict: 'changes-requested',
      request: { reviewers: ['sari'], due: '2026-12-01', message: 'Please review' },
    };
    await writeSessionMeta(storage, KEY, meta);

    const path = await flushReviewDraft(flushOptions(workspace, storage));
    const session = await readSessionFile(workspace, path as string);

    expect(session.verdict).toBe(meta.verdict);
    expect(session.request).toEqual(meta.request);
    expect(await readSessionMeta(storage, KEY)).toEqual({});
  });

  it('writes a session with no items when the meta carries a request', async () => {
    const workspace = new MemoryWorkspace();
    const storage = createMemoryDraftStorage();
    const request = { reviewers: ['sari'], message: 'Please review' };
    await writeSessionMeta(storage, KEY, { request });

    const path = await flushReviewDraft(flushOptions(workspace, storage));

    expect(path).toBe(`${DIR}/_review/20261127-101500-budi.yml`);
    const session = await readSessionFile(workspace, path as string);

    expect(session.items).toEqual([]);
    expect(session.request).toEqual(request);
    expect(await readSessionMeta(storage, KEY)).toEqual({});
  });

  it('writes nothing for an empty draft carrying only a verdict', async () => {
    const workspace = new MemoryWorkspace();
    const storage = createMemoryDraftStorage();
    await writeSessionMeta(storage, KEY, { verdict: 'approve' });

    const path = await flushReviewDraft(flushOptions(workspace, storage));

    expect(path).toBeNull();
    expect(await workspace.listAll()).toEqual([]);
  });
});
