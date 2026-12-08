import { describe, expect, it } from 'vitest';

import { foldThreads } from '../src/threads';
import type { FoldSession, ThreadDecider } from '../src/threads';
import type { ReviewSession } from '../src/session-io';

const BASE = 'a'.repeat(40);
const REVISED = '2026-01-01T10:00:00Z';

const allowAll: ThreadDecider = () => true;

/**
 * Build a session with the given items.
 *
 * @param items - Review items of the session.
 * @returns A schema-valid review session.
 */
function session(items: ReviewSession['items']): ReviewSession {
  return { schema: 'opendraft/review@1', base: BASE, items };
}

describe('foldThreads author revisions', () => {
  it('lets the thread author replace its comment and suggestion text, keeping the previous text', () => {
    const path = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const sessions: FoldSession[] = [
      {
        path,
        session: session([
          {
            id: 'budi-1',
            exact: 'A',
            replace: 'B',
            comment: 'First',
            at: '2026-01-01T09:00:00Z',
          },
          {
            re: 'budi-1',
            revise: { comment: 'Second', replace: 'C' },
            at: REVISED,
          },
        ]),
      },
    ];

    const result = foldThreads(sessions, allowAll);
    const thread = result.threads[0];

    expect(result.problems).toEqual([]);
    expect(thread?.comment).toBe('Second');
    expect(thread?.replace).toBe('C');
    expect(thread?.edited).toBe(true);
    expect(thread?.revisions).toEqual([
      { at: REVISED, comment: 'First', replace: 'B' },
    ]);
    expect(thread?.replies).toEqual([]);
  });
});

describe('foldThreads closed suggestion revisions', () => {
  it('refuses a replace revision on a suggestion that is no longer open', () => {
    const path = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const sessions: FoldSession[] = [
      {
        path,
        session: session([
          { id: 'budi-1', exact: 'A', replace: 'B', at: '2026-01-01T09:00:00Z' },
          {
            re: 'budi-1',
            decision: 'accepted',
            at: '2026-01-01T09:30:00Z',
          },
          { re: 'budi-1', revise: { replace: 'Z' }, at: REVISED },
        ]),
      },
    ];

    const result = foldThreads(sessions, allowAll);
    const thread = result.threads[0];

    expect(thread?.state).toBe('accepted');
    expect(thread?.replace).toBe('B');
    expect(thread?.edited).toBeUndefined();
    expect(thread?.replies).toHaveLength(2);
  });
});

describe('foldThreads reply revisions', () => {
  it('lets a reply author revise that reply when re names the reply id', () => {
    const budiPath = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const zaraPath = 'manuscripts/x/_review/20260102-000000-zara.yml';
    const sessions: FoldSession[] = [
      {
        path: budiPath,
        session: session([
          { id: 'budi-1', comment: 'Question?', at: '2026-01-01T09:00:00Z' },
        ]),
      },
      {
        path: zaraPath,
        session: session([
          {
            re: 'budi-1',
            id: 'zara-1',
            comment: 'First answer',
            at: '2026-01-01T09:30:00Z',
          },
          {
            re: 'zara-1',
            revise: { comment: 'Better answer' },
            at: REVISED,
          },
        ]),
      },
    ];

    const result = foldThreads(sessions, allowAll);
    const thread = result.threads[0];
    const reply = thread?.replies[0];

    expect(result.problems).toEqual([]);
    expect(thread?.comment).toBe('Question?');
    expect(thread?.replies).toHaveLength(1);
    expect(reply?.id).toBe('zara-1');
    expect(reply?.comment).toBe('Better answer');
    expect(reply?.edited).toBe(true);
  });
});

describe('foldThreads unauthorized revisions', () => {
  it('keeps a revise by another author as a plain reply without changing the target', () => {
    const budiPath = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const zaraPath = 'manuscripts/x/_review/20260102-000000-zara.yml';
    const sessions: FoldSession[] = [
      {
        path: budiPath,
        session: session([
          { id: 'budi-1', comment: 'Original', at: '2026-01-01T09:00:00Z' },
        ]),
      },
      {
        path: zaraPath,
        session: session([
          {
            re: 'budi-1',
            comment: 'Sneaky edit',
            revise: { comment: 'Hijacked' },
            at: REVISED,
          },
        ]),
      },
    ];

    const result = foldThreads(sessions, allowAll);
    const thread = result.threads[0];

    expect(thread?.comment).toBe('Original');
    expect(thread?.edited).toBeUndefined();
    expect(thread?.revisions).toEqual([]);
    expect(thread?.replies).toHaveLength(1);
    expect(thread?.replies[0]?.author).toBe('zara');
    expect(thread?.replies[0]?.comment).toBe('Sneaky edit');
  });
});
