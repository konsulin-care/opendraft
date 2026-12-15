/**
 * Conflict session store tests: sessions and decisions persist together,
 * decisions are reused by hunk id only, and abort/purge/expiry clear them.
 */
import { MemoryWorkspace } from '@opendraft/workspace';
import type { ConflictHunk, TreeMerge } from '@opendraft/manuscript';
import { describe, expect, it } from 'vitest';

import {
  createConflictSessionStore,
  createMemoryConflictStorage,
} from './session-store';
import type { ConflictSession } from './session-store';
import {
  CONFLICT_SESSION_PATH,
  createWorkspaceConflictStorage,
} from './workspace-conflict-storage';

/** One conflict hunk with the given id. */
function hunk(id: string): ConflictHunk {
  return {
    id,
    path: 'manuscripts/paper/intro.qmd',
    base: 'Base text.\n',
    local: 'Local text.\n',
    remote: 'Remote text.\n',
  };
}

/** Tree merge holding the given hunks in one file. */
function mergeWith(...ids: string[]): TreeMerge {
  return {
    files: [
      {
        path: 'manuscripts/paper/intro.qmd',
        segments: ids.map((id) => ({ kind: 'conflict' as const, hunk: hunk(id) })),
      },
    ],
    deleted: [],
  };
}

/** A complete session fixture. */
function sessionFixture(): ConflictSession {
  return {
    kind: 'save',
    baseSha: 'base-sha',
    localSha: 'local-sha',
    remoteSha: 'remote-sha',
    branch: 'draft/paper',
    merge: mergeWith('hunk-a'),
    authors: {
      'manuscripts/paper/intro.qmd': [
        { name: 'maintainer', timestamp: '2026-01-02T03:04:05.000Z' },
      ],
    },
    createdAt: '2026-01-02T03:04:05.000Z',
  };
}

describe('conflict session store', () => {
  it('reloads a saved session and its decisions unchanged from a fresh store', async () => {
    const storage = createMemoryConflictStorage();
    const first = createConflictSessionStore(storage);
    const session = sessionFixture();
    await first.saveSession(session);
    await first.setDecision('hunk-a', { kind: 'local' });

    const second = createConflictSessionStore(storage);

    expect(await second.loadSession()).toEqual(session);
    expect(await second.decisionsFor(session.merge)).toEqual({
      'hunk-a': { kind: 'local' },
    });
  });

  it('returns a stored decision only for a hunk with the identical id', async () => {
    const storage = createMemoryConflictStorage();
    const store = createConflictSessionStore(storage);
    await store.setDecision('hunk-a', { kind: 'remote' });
    await store.setDecision('hunk-b', { kind: 'combined', text: 'Both.\n' });

    const decisions = await store.decisionsFor(mergeWith('hunk-a', 'hunk-c'));

    expect(decisions).toEqual({ 'hunk-a': { kind: 'remote' } });
    expect(decisions['hunk-b']).toBeUndefined();
  });
});

describe('conflict decision lifecycle', () => {
  it('aborts the session but keeps the decisions', async () => {
    const storage = createMemoryConflictStorage();
    const store = createConflictSessionStore(storage);
    const session = sessionFixture();
    await store.saveSession(session);
    await store.setDecision('hunk-a', { kind: 'local' });

    await store.abortSession();

    const reloaded = createConflictSessionStore(storage);
    expect(await reloaded.loadSession()).toBeNull();
    expect(await reloaded.decisionsFor(session.merge)).toEqual({
      'hunk-a': { kind: 'local' },
    });
  });

  it('purges the session and the decisions together', async () => {
    const storage = createMemoryConflictStorage();
    const store = createConflictSessionStore(storage);
    const session = sessionFixture();
    await store.saveSession(session);
    await store.setDecision('hunk-a', { kind: 'remote' });

    await store.purgeSession();

    const reloaded = createConflictSessionStore(storage);
    expect(await reloaded.loadSession()).toBeNull();
    expect(await reloaded.decisionsFor(session.merge)).toEqual({});
  });

  it('drops decisions older than 30 days on load', async () => {
    let now = new Date('2026-01-01T00:00:00.000Z');
    const storage = createMemoryConflictStorage();
    const store = createConflictSessionStore(storage, { now: () => now });
    const session = sessionFixture();
    await store.saveSession(session);
    await store.setDecision('hunk-a', { kind: 'local' });

    now = new Date('2026-01-31T00:00:01.000Z');
    const reloaded = createConflictSessionStore(storage, { now: () => now });

    expect(await reloaded.loadSession()).toEqual(session);
    expect(await reloaded.decisionsFor(session.merge)).toEqual({});
  });
});

describe('createWorkspaceConflictStorage', () => {
  it('keeps the conflict JSON in the workspace session file', async () => {
    const workspace = new MemoryWorkspace();
    const storage = createWorkspaceConflictStorage(workspace);
    const raw = JSON.stringify({ version: 1, session: null, decisions: {} });

    await storage.set('ignored-key', raw);

    expect(await workspace.readFile(CONFLICT_SESSION_PATH)).toBe(raw);
    expect(await storage.get('another-key')).toBe(raw);
  });

  it('removes the workspace session file', async () => {
    const workspace = new MemoryWorkspace();
    const storage = createWorkspaceConflictStorage(workspace);
    await storage.set('ignored-key', '{"version":1}');

    await storage.delete('ignored-key');

    expect(await workspace.readFile(CONFLICT_SESSION_PATH)).toBeNull();
    expect(await storage.get('ignored-key')).toBeNull();
  });
});
