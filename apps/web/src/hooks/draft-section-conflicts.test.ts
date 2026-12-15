// Conflict plumbing tests for the draft section.
import { describe, expect, it, vi } from 'vitest';
import type { Decisions } from '@opendraft/manuscript';
import type { ConflictSession } from '../conflicts/session-store';
import type { UseDraftResult } from './use-draft';
import { NOOP_CONFLICTS, conflictsOf } from './draft-section-conflicts';

/** Build a minimal pending conflict session. */
function pendingSession(): ConflictSession {
  const hunk = { id: 'hunk-1', path: 'manuscripts/paper/index.qmd', base: 'Base.', local: 'Mine.', remote: 'Theirs.' };
  return {
    kind: 'save', baseSha: 'base-sha', localSha: 'local-sha', remoteSha: 'remote-sha',
    branch: 'od-octocat/untitled-draft',
    merge: { files: [{ path: hunk.path, segments: [{ kind: 'conflict', hunk }] }], deleted: [] },
    authors: { [hunk.path]: [{ name: 'Ava', timestamp: '2026-01-01T00:00:00.000Z' }] },
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('conflictsOf', () => {
  it('maps a draft session, decisions, resolveHunk, finishMerge and abortMerge', () => {
    const session = pendingSession();
    const decisions: Decisions = { 'hunk-1': { kind: 'local' } };
    const resolveHunk = vi.fn(async () => undefined);
    const finishMerge = vi.fn(async () => undefined);
    const abortMerge = vi.fn(async () => undefined);
    const draft = { session, decisions, resolveHunk, finishMerge, abortMerge } as unknown as UseDraftResult;
    const conflicts = conflictsOf(draft);
    expect(conflicts.session).toBe(session);
    expect(conflicts.decisions).toBe(decisions);
    expect(conflicts.resolveHunk).toBe(resolveHunk);
    expect(conflicts.finishMerge).toBe(finishMerge);
    expect(conflicts.abortMerge).toBe(abortMerge);
  });
});

describe('NOOP_CONFLICTS', () => {
  it('reports a null session, empty decisions and async callbacks that resolve', async () => {
    expect(NOOP_CONFLICTS.session).toBeNull();
    expect(NOOP_CONFLICTS.decisions).toEqual({});
    await expect(NOOP_CONFLICTS.resolveHunk('hunk-1', { kind: 'local' })).resolves.toBeUndefined();
    await expect(NOOP_CONFLICTS.finishMerge()).resolves.toBeUndefined();
    await expect(NOOP_CONFLICTS.abortMerge()).resolves.toBeUndefined();
  });
});
