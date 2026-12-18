/**
 * Tests for merge progress and bulk scope helpers.
 */
import { describe, expect, it } from 'vitest';
import type { ConflictHunk, Decisions, TreeMerge } from '@opendraft/manuscript';
import { bulkScope, mergeProgress, undecidedInScope } from './merge-progress';
import type { ConflictSession } from './session-store';

/** Build a conflict hunk fixture with the given id and path. */
function hunk(id: string, path: string): ConflictHunk {
  return { id, path, base: 'base', local: 'local', remote: 'remote' };
}

/** Build a session fixture whose merge contains the given hunks per file. */
function sessionWith(
  files: Array<{ path: string; hunks: ConflictHunk[] }>,
): ConflictSession {
  const merge: TreeMerge = {
    files: files.map((file) => ({
      path: file.path,
      segments: file.hunks.map((h) => ({ kind: 'conflict' as const, hunk: h })),
    })),
    deleted: [],
  };
  return {
    kind: 'update',
    baseSha: 'base',
    localSha: 'local',
    remoteSha: 'remote',
    branch: 'od/paper',
    merge,
    authors: {},
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

const ARTICLE = 'manuscripts/paper/article.qmd';
const OTHER = 'manuscripts/other/article.qmd';
const FLAT = 'notes.yml';

describe('mergeProgress', () => {
  it('counts resolved and total across every conflict hunk', () => {
    const session = sessionWith([
      {
        path: ARTICLE,
        hunks: [hunk('a', ARTICLE), hunk('b', ARTICLE)],
      },
      { path: FLAT, hunks: [hunk('c', FLAT)] },
    ]);
    const decisions: Decisions = {
      a: { kind: 'local' },
      c: { kind: 'remote' },
    };
    expect(mergeProgress(session, decisions)).toEqual({ resolved: 2, total: 3 });
  });
});

describe('bulkScope', () => {
  it('returns the manuscript directory for paths inside a manuscript', () => {
    expect(bulkScope(ARTICLE)).toBe('manuscripts/paper/');
    expect(bulkScope('manuscripts/paper/blocks/_x.qmd')).toBe('manuscripts/paper/');
    expect(bulkScope('manuscripts/paper')).toBe('manuscripts/paper');
  });

  it('returns the path itself for files outside manuscripts', () => {
    expect(bulkScope(FLAT)).toBe(FLAT);
  });
});

describe('undecidedInScope', () => {
  it('returns only undecided hunk ids in scope, in merge order', () => {
    const session = sessionWith([
      {
        path: ARTICLE,
        hunks: [hunk('a1', ARTICLE), hunk('a2', ARTICLE)],
      },
      { path: OTHER, hunks: [hunk('o1', OTHER)] },
      { path: FLAT, hunks: [hunk('f1', FLAT)] },
    ]);
    const decisions: Decisions = {
      a1: { kind: 'local' },
    };
    expect(undecidedInScope(session, decisions, 'manuscripts/paper/')).toEqual(['a2']);
    expect(undecidedInScope(session, decisions, FLAT)).toEqual(['f1']);
    expect(undecidedInScope(session, decisions, OTHER)).toEqual(['o1']);
  });
});
