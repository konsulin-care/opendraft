import { describe, expect, it } from 'vitest';

import { REVIEW_SCHEMA_ID } from '@opendraft/review';
import type { ReviewSession } from '@opendraft/review';

import { createMemoryDraftStorage, reviewDraftStorageKey } from './draft-store';
import {
  clearSessionMeta,
  readSessionMeta,
  sessionMetaStorageKey,
  withSessionMeta,
  writeSessionMeta,
} from './session-meta';

/** Storage key of the paper draft. */
const KEY = reviewDraftStorageKey('acme/paper', 'paper');

/** Meta used by every fixture. */
const META = {
  verdict: 'changes-requested' as const,
  request: {
    reviewers: ['budi', 'sari-2'],
    due: '2026-12-01',
    message: 'Please review',
  },
};

/**
 * Build an empty session owned by the paper draft.
 *
 * @returns A session with no items and the review schema id.
 */
function emptySession(): ReviewSession {
  return { schema: REVIEW_SCHEMA_ID, base: 'a'.repeat(40), items: [] };
}

describe('session meta storage', () => {
  it('persists under the draft key plus :meta and reloads unchanged', async () => {
    const storage = createMemoryDraftStorage();
    await writeSessionMeta(storage, KEY, META);

    expect(await storage.get(sessionMetaStorageKey(KEY))).not.toBeNull();
    expect(await storage.get(`${KEY}:meta`)).not.toBeNull();
    expect(await readSessionMeta(storage, KEY)).toEqual(META);
  });

  it('reads an empty meta when nothing is stored', async () => {
    const storage = createMemoryDraftStorage();

    expect(await readSessionMeta(storage, KEY)).toEqual({});
  });

  it('ignores corrupted stored meta', async () => {
    const storage = createMemoryDraftStorage();
    await storage.set(`${KEY}:meta`, 'not json');

    expect(await readSessionMeta(storage, KEY)).toEqual({});
  });

  it('clears the stored meta', async () => {
    const storage = createMemoryDraftStorage();
    await writeSessionMeta(storage, KEY, META);
    await clearSessionMeta(storage, KEY);

    expect(await storage.get(`${KEY}:meta`)).toBeNull();
    expect(await readSessionMeta(storage, KEY)).toEqual({});
  });
});

describe('session meta from', () => {
  it('restores a stored from value', async () => {
    const storage = createMemoryDraftStorage();
    await writeSessionMeta(storage, KEY, { from: 'sari' });

    expect(await readSessionMeta(storage, KEY)).toEqual({ from: 'sari' });
  });

  it('ignores an empty stored from value', async () => {
    const storage = createMemoryDraftStorage();
    await storage.set(`${KEY}:meta`, JSON.stringify({ from: '' }));

    expect(await readSessionMeta(storage, KEY)).toEqual({});
  });
});

describe('withSessionMeta', () => {
  it('adds verdict and request to a session', () => {
    const session = emptySession();

    expect(withSessionMeta(session, META)).toEqual({ ...session, ...META });
  });

  it('adds from to a session', () => {
    const session = emptySession();

    expect(withSessionMeta(session, { from: 'sari' })).toEqual({ ...session, from: 'sari' });
  });

  it('keeps the session unchanged for empty meta', () => {
    const session = emptySession();

    expect(withSessionMeta(session, {})).toEqual(session);
  });
});
