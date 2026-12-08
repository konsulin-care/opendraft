import { describe, it, expect } from 'vitest';
import { validateReviewSession } from '../src/review.js';

const SHA = 'a'.repeat(40);
const AT = '2026-11-27T10:15:00Z';

interface ReviewSessionFixture {
  schema: string;
  base: string;
  summary: string;
  items: Array<Record<string, unknown>>;
}

function validSession(): ReviewSessionFixture {
  return {
    schema: 'opendraft/review@1',
    base: SHA,
    summary: 'Review of the intro',
    items: [
      {
        id: 'budi-7k2f',
        file: 'blocks/_intro.qmd',
        start: 2,
        end: 3,
        exact: 'B',
        prefix: 'A',
        suffix: 'C',
        comment: 'Consider X',
        replace: 'X',
        at: AT,
      },
      {
        id: 'budi-8a1b',
        file: 'blocks/_intro.qmd',
        comment: 'Block-level note',
        at: AT,
      },
      {
        id: 'budi-9c2d',
        comment: 'General note',
        at: AT,
      },
      {
        re: 'budi-7k2f',
        comment: 'Agreed',
        decision: 'accepted',
        commit: SHA,
        at: '2026-11-28T09:00:00Z',
      },
    ],
  };
}

describe('validateReviewSession — valid sessions', () => {
  it('accepts text, block, manuscript threads and a response item', () => {
    const result = validateReviewSession(validSession());
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('accepts a minimal session with no summary and no items', () => {
    const result = validateReviewSession({ schema: 'opendraft/review@1', base: SHA, items: [] });
    expect(result.valid).toBe(true);
  });
});

describe('validateReviewSession — invalid sessions', () => {
  it('rejects a wrong schema id and reports its path', () => {
    const session = { ...validSession(), schema: 'opendraft/review@2' };
    const result = validateReviewSession(session);
    expect(result.valid).toBe(false);
    expect(result.errors.map((e) => e.path)).toContain('schema');
  });

  it('rejects a non-40-hex base and reports its path', () => {
    const session = { ...validSession(), base: 'abc123' };
    const result = validateReviewSession(session);
    expect(result.valid).toBe(false);
    expect(result.errors.map((e) => e.path)).toContain('base');
  });

  it('rejects an unknown decision and reports its path', () => {
    const session = validSession();
    session.items[3] = { ...session.items[3], decision: 'maybe' };
    const result = validateReviewSession(session);
    expect(result.valid).toBe(false);
    expect(result.errors.map((e) => e.path)).toContain('items.3.decision');
  });

  it('rejects a thread item carrying re and reports a path', () => {
    const session = validSession();
    session.items[0] = { ...session.items[0], re: 'budi-8a1b' };
    const result = validateReviewSession(session);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors.every((e) => e.path.length > 0)).toBe(true);
  });
});

describe('validateReviewSession — extended decisions', () => {
  it.each(['withdrawn', 'addressed', 'retracted'])('accepts a response with decision %s', (decision) => {
    const session = validSession();
    session.items[3] = { ...session.items[3], decision };
    const result = validateReviewSession(session);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });
});

describe('validateReviewSession — response id and revise', () => {
  it('accepts a response with an id and a revise object', () => {
    const session = validSession();
    session.items[3] = {
      re: 'budi-7k2f',
      id: 'budi-7k2f-7a1b',
      revise: { comment: 'Updated note', replace: 'Y' },
      at: AT,
    };
    const result = validateReviewSession(session);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('accepts a response carrying only revise', () => {
    const session = validSession();
    session.items[3] = { re: 'budi-7k2f', revise: { replace: 'Y' }, at: AT };
    const result = validateReviewSession(session);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('rejects an empty revise object', () => {
    const session = validSession();
    session.items[3] = { re: 'budi-7k2f', revise: {}, at: AT };
    const result = validateReviewSession(session);
    expect(result.valid).toBe(false);
  });

  it('rejects a revise object with unknown keys', () => {
    const session = validSession();
    session.items[3] = { re: 'budi-7k2f', revise: { replace: 'Y', nope: 'x' }, at: AT };
    const result = validateReviewSession(session);
    expect(result.valid).toBe(false);
  });
});

describe('validateReviewSession — prefix/suffix length in code points', () => {
  it('rejects a prefix of 33 code points', () => {
    const session = validSession();
    session.items[0] = { ...session.items[0], prefix: 'a'.repeat(33) };
    const result = validateReviewSession(session);
    expect(result.valid).toBe(false);
  });

  it('accepts a prefix of 32 astral characters', () => {
    const session = validSession();
    session.items[0] = { ...session.items[0], prefix: '\u{1f600}'.repeat(32) };
    const result = validateReviewSession(session);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });
});
