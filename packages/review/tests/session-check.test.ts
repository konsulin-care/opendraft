import { describe, expect, it } from 'vitest';

import type { ReviewSession, ThreadItem } from '../src/session-io';
import { checkManuscriptIds, checkSession } from '../src/session-check';

const PATH = 'manuscripts/paper/_review/20261127-101500-budi.yml';

/**
 * Build a session with a single thread item.
 *
 * @param id - Thread id to use.
 * @param overrides - Fields to override on the thread item.
 * @returns A session ready for checking.
 */
function sessionWith(
  id: string,
  overrides: Partial<ThreadItem> = {},
): ReviewSession {
  return {
    schema: 'opendraft/review@1',
    base: 'a'.repeat(40),
    items: [
      {
        id,
        file: 'blocks/_intro.qmd',
        start: 2,
        end: 3,
        exact: 'B',
        at: '2026-11-27T10:15:00Z',
        ...overrides,
      },
    ],
  };
}

describe('checkSession', () => {
  it('reports a thread id not prefixed with the file login', () => {
    const errors = checkSession(PATH, sessionWith('ada-7k2f'));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('ada-7k2f');
    expect(errors[0]).toContain('budi');
  });

  it('accepts ids prefixed with the file login', () => {
    expect(checkSession(PATH, sessionWith('budi-7k2f'))).toEqual([]);
  });

  it('reports a file name that does not parse', () => {
    const errors = checkSession('notes.yml', sessionWith('budi-7k2f'));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('notes.yml');
  });

  it('reports start greater than end', () => {
    const errors = checkSession(
      PATH,
      sessionWith('budi-7k2f', { start: 5, end: 3, exact: 'B' }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('start');
    expect(errors[0]).toContain('end');
  });

  it('reports an exact whose code-point length differs from end - start', () => {
    const errors = checkSession(
      PATH,
      sessionWith('budi-7k2f', { start: 2, end: 5, exact: '😀' }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('exact');
  });

  it('counts exact length in code points', () => {
    expect(
      checkSession(
        PATH,
        sessionWith('budi-7k2f', { start: 2, end: 4, exact: '😀a' }),
      ),
    ).toEqual([]);
  });
});

describe('checkManuscriptIds', () => {
  it('reports a thread id defined in two session files, naming both paths', () => {
    const other =
      'manuscripts/paper/_review/20261128-090000-budi.yml';
    const errors = checkManuscriptIds([
      { path: PATH, session: sessionWith('budi-7k2f') },
      { path: other, session: sessionWith('budi-7k2f') },
    ]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(PATH);
    expect(errors[0]).toContain('20261128-090000-budi.yml');
    expect(errors[0]).toContain('budi-7k2f');
  });

  it('accepts distinct thread ids across sessions', () => {
    expect(
      checkManuscriptIds([
        { path: PATH, session: sessionWith('budi-7k2f') },
        {
          path: 'manuscripts/paper/_review/20261128-090000-budi.yml',
          session: sessionWith('budi-9x1q'),
        },
      ]),
    ).toEqual([]);
  });
});
