import { describe, expect, it } from 'vitest';

import { serializeSession } from '../src/session-io';
import type { ReviewSession } from '../src/session-io';
import { preCommitReview } from '../src/precommit';

const BASE = 'a'.repeat(40);
const PATH = 'manuscripts/paper/_review/20261127-101500-budi.yml';

/**
 * Build a minimal valid session.
 *
 * @param overrides - Fields to override.
 * @returns A session ready to serialize.
 */
function session(overrides: Partial<ReviewSession> = {}): ReviewSession {
  return {
    schema: 'opendraft/review@1',
    base: BASE,
    items: [
      {
        id: 'budi-7k2f',
        file: 'blocks/_intro.qmd',
        start: 2,
        end: 3,
        exact: 'B',
        comment: 'please fix this',
        at: '2026-11-27T10:15:00Z',
      },
    ],
    ...overrides,
  };
}

describe('preCommitReview ownership', () => {
  it('succeeds for a valid new session file owned by the committer', () => {
    const result = preCommitReview(
      [{ path: PATH, previous: null, next: serializeSession(session()) }],
      'budi',
    );
    expect(result).toEqual({ success: true, errors: [] });
  });

  it('compares the file login case-insensitively', () => {
    const result = preCommitReview(
      [{ path: PATH, previous: null, next: serializeSession(session()) }],
      'Budi',
    );
    expect(result.success).toBe(true);
  });

  it('fails with the path when the session belongs to another login', () => {
    const result = preCommitReview(
      [{ path: PATH, previous: null, next: serializeSession(session()) }],
      'ada',
    );
    expect(result.success).toBe(false);
    expect(result.errors.some((error) => error.includes(PATH))).toBe(true);
    expect(result.errors.some((error) => error.includes('ada'))).toBe(true);
  });
});

describe('preCommitReview parsing', () => {
  it('ignores paths outside _review', () => {
    const result = preCommitReview(
      [
        {
          path: 'manuscripts/paper/_notes/20261127-101500-budi.yml',
          previous: null,
          next: 'not: valid',
        },
        { path: 'manuscripts/paper/index.qmd', previous: null, next: 'x' },
      ],
      'budi',
    );
    expect(result).toEqual({ success: true, errors: [] });
  });

  it('fails with the path when the next session has an invalid schema', () => {
    const result = preCommitReview(
      [{ path: PATH, previous: null, next: 'schema: nope\nbase: x\nitems: []\n' }],
      'budi',
    );
    expect(result.success).toBe(false);
    expect(result.errors.every((error) => error.includes(PATH))).toBe(true);
    expect(result.errors.length).toBeGreaterThan(0);
  });
});

describe('preCommitReview append', () => {
  it('succeeds when a sent session file only appends items', () => {
    const previous = session();
    const next = session({
      items: [
        ...previous.items,
        {
          re: 'budi-7k2f',
          comment: 'thanks',
          decision: 'resolved',
          at: '2026-11-28T09:00:00Z',
        },
      ],
    });
    const result = preCommitReview(
      [
        {
          path: PATH,
          previous: serializeSession(previous),
          next: serializeSession(next),
        },
      ],
      'budi',
    );
    expect(result).toEqual({ success: true, errors: [] });
  });
});

describe('preCommitReview edits', () => {
  it('fails when an already-sent session file has an edited item', () => {
    const previous = session();
    const next = session({
      items: [
        {
          ...previous.items[0],
          comment: 'edited after sending',
        },
      ],
    });
    const result = preCommitReview(
      [
        {
          path: PATH,
          previous: serializeSession(previous),
          next: serializeSession(next),
        },
      ],
      'budi',
    );
    expect(result.success).toBe(false);
    expect(result.errors.some((error) => error.includes(PATH))).toBe(true);
    expect(result.errors.some((error) => error.includes('edited'))).toBe(true);
  });
});

describe('preCommitReview reporting', () => {
  it('reports every checked file', () => {
    const other = 'manuscripts/paper/_review/20261127-110000-ada.yml';
    const result = preCommitReview(
      [
        { path: PATH, previous: null, next: serializeSession(session()) },
        { path: other, previous: null, next: serializeSession(session()) },
      ],
      'ada',
    );
    expect(result.success).toBe(false);
    expect(result.errors.some((error) => error.includes(PATH))).toBe(true);
    expect(result.errors.some((error) => error.includes(other))).toBe(true);
  });
});
