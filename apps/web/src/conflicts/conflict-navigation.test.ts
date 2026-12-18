/**
 * Tests for conflict navigation, open-target mapping and scroll helper.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConflictHunk, Decisions, TreeMerge } from '@opendraft/manuscript';
import {
  nextConflict,
  openTargetFor,
  prevConflict,
  scrollToHunk,
} from './conflict-navigation';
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
const BLOCK = 'manuscripts/paper/blocks/_x.qmd';
const FLAT = 'notes.yml';

const session = sessionWith([
  { path: ARTICLE, hunks: [hunk('a1', ARTICLE), hunk('a2', ARTICLE)] },
  { path: OTHER, hunks: [hunk('b1', OTHER)] },
  { path: FLAT, hunks: [hunk('c1', FLAT)] },
]);

describe('nextConflict', () => {
  it('returns the following undecided hunk and wraps to the first one after the last', () => {
    const decisions: Decisions = { a1: { kind: 'local' } };
    expect(nextConflict(session, decisions, null)).toEqual({
      hunkId: 'a2',
      path: ARTICLE,
    });
    expect(nextConflict(session, decisions, 'a1')).toEqual({
      hunkId: 'a2',
      path: ARTICLE,
    });
    expect(nextConflict(session, decisions, 'b1')).toEqual({
      hunkId: 'c1',
      path: FLAT,
    });
    expect(nextConflict(session, decisions, 'c1')).toEqual({
      hunkId: 'a2',
      path: ARTICLE,
    });
  });
});

describe('prevConflict', () => {
  it('returns the preceding undecided hunk and wraps to the last one before the first', () => {
    const decisions: Decisions = { a1: { kind: 'local' } };
    expect(prevConflict(session, decisions, null)).toEqual({
      hunkId: 'c1',
      path: FLAT,
    });
    expect(prevConflict(session, decisions, 'a1')).toEqual({
      hunkId: 'c1',
      path: FLAT,
    });
    expect(prevConflict(session, decisions, 'a2')).toEqual({
      hunkId: 'c1',
      path: FLAT,
    });
    expect(prevConflict(session, decisions, 'b1')).toEqual({
      hunkId: 'a2',
      path: ARTICLE,
    });
  });
});

describe('nextConflict / prevConflict when hunks are decided', () => {
  it('skips decided hunks and returns null when no undecided hunk remains', () => {
    const someDecided: Decisions = {
      a1: { kind: 'local' },
      b1: { kind: 'remote' },
      c1: { kind: 'local' },
    };
    expect(nextConflict(session, someDecided, 'b1')).toEqual({
      hunkId: 'a2',
      path: ARTICLE,
    });
    const allDecided: Decisions = {
      ...someDecided,
      a2: { kind: 'remote' },
    };
    expect(nextConflict(session, allDecided, 'a2')).toBeNull();
    expect(prevConflict(session, allDecided, 'a2')).toBeNull();
    expect(nextConflict(session, allDecided, null)).toBeNull();
    expect(prevConflict(session, allDecided, null)).toBeNull();
  });
});

describe('openTargetFor', () => {
  it('maps manuscripts/<id>/blocks/_x.qmd to manuscripts/<id> and returns any other path unchanged', () => {
    expect(openTargetFor(BLOCK)).toBe('manuscripts/paper');
    expect(openTargetFor(ARTICLE)).toBe(ARTICLE);
    expect(openTargetFor(FLAT)).toBe(FLAT);
  });
});

describe('scrollToHunk', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('scrolls the matching hunk into view when present', () => {
    const element = document.createElement('div');
    element.setAttribute('data-conflict-hunk', 'a1');
    const scrollIntoView = vi.fn();
    element.scrollIntoView = scrollIntoView;
    document.body.appendChild(element);

    scrollToHunk('a1');

    expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'center',
    });
  });

  it('does nothing when the hunk is not present', () => {
    expect(() => scrollToHunk('missing')).not.toThrow();
  });
});
