import { describe, expect, it } from 'vitest';

import { foldThreads } from '../src/threads';
import type { FoldSession, ThreadDecider } from '../src/threads';
import type { ReviewSession } from '../src/session-io';

const BASE = 'a'.repeat(40);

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

describe('foldThreads ordering', () => {
  it('applies a response to a thread even when the response is earlier', () => {
    const path = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const sessions: FoldSession[] = [
      {
        path,
        session: session([
          { id: 'budi-1', comment: 'Please fix', at: '2026-01-01T09:00:00Z' },
          { re: 'budi-1', decision: 'resolved', at: '2026-01-01T08:00:00Z' },
        ]),
      },
    ];

    const result = foldThreads(sessions, allowAll);

    expect(result.problems).toEqual([]);
    expect(result.threads[0]?.state).toBe('resolved');
  });

  it('applies a response to a reply after that reply even when the response is earlier', () => {
    const path = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const sessions: FoldSession[] = [
      {
        path,
        session: session([
          { id: 'budi-2', comment: 'Please fix', at: '2026-01-01T09:00:00Z' },
          {
            id: 'budi-r1',
            re: 'budi-2',
            comment: 'Original reply',
            at: '2026-01-01T10:00:00Z',
          },
          {
            re: 'budi-r1',
            revise: { comment: 'Edited reply' },
            at: '2026-01-01T09:30:00Z',
          },
        ]),
      },
    ];

    const result = foldThreads(sessions, allowAll);

    expect(result.problems).toEqual([]);
    const reply = result.threads[0]?.replies[0];
    expect(reply?.id).toBe('budi-r1');
    expect(reply?.comment).toBe('Edited reply');
    expect(reply?.edited).toBe(true);
  });
});
