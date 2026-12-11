import { describe, expect, it } from 'vitest';

import { renderResponse } from '../src/export';
import { authorityDecider } from '../src/policy';
import { foldThreads } from '../src/threads';
import type { FoldSession } from '../src/threads';
import type { ReviewSession } from '../src/session-io';

const BASE = 'a'.repeat(40);
const APPLIED = 'b'.repeat(40);
const AT = '2026-01-01T10:00:00Z';
const LATER = '2026-01-01T11:00:00Z';

/**
 * Build a session with the given items.
 *
 * @param items - Review items of the session.
 * @returns A schema-valid review session.
 */
function session(items: ReviewSession['items']): ReviewSession {
  return { schema: 'opendraft/review@1', base: BASE, items };
}

describe('applyDecision withdrawn', () => {
  it('moves an open suggestion to withdrawn for its author and keeps later decisions out', () => {
    const sessions: FoldSession[] = [
      {
        path: 'manuscripts/x/_review/20260101-000000-budi.yml',
        session: session([
          {
            id: 'budi-1',
            exact: 'B',
            replace: 'X',
            at: '2026-01-01T09:00:00Z',
          },
          { re: 'budi-1', decision: 'withdrawn', at: AT },
        ]),
      },
      {
        path: 'manuscripts/x/_review/20260102-000000-zara.yml',
        session: session([
          { re: 'budi-1', decision: 'rejected', at: LATER },
        ]),
      },
    ];

    const result = foldThreads(
      sessions,
      authorityDecider({ login: 'zara', canPush: true }),
    );

    expect(result.threads[0]?.state).toBe('withdrawn');
    expect(result.threads[0]?.replies.map((reply) => reply.applied)).toEqual([
      true,
      false,
    ]);
  });
});

describe('applyDecision addressed', () => {
  it('moves an open suggestion to addressed with its commit and keeps later decisions out', () => {
    const sessions: FoldSession[] = [
      {
        path: 'manuscripts/x/_review/20260101-000000-budi.yml',
        session: session([
          {
            id: 'budi-1',
            exact: 'B',
            replace: 'X',
            at: '2026-01-01T09:00:00Z',
          },
        ]),
      },
      {
        path: 'manuscripts/x/_review/20260102-000000-zara.yml',
        session: session([
          {
            re: 'budi-1',
            decision: 'addressed',
            commit: APPLIED,
            at: AT,
          },
        ]),
      },
      {
        path: 'manuscripts/x/_review/20260103-000000-budi.yml',
        session: session([
          { re: 'budi-1', decision: 'rejected', at: LATER },
        ]),
      },
    ];

    const result = foldThreads(
      sessions,
      authorityDecider({ login: 'zara', canPush: true }),
    );

    expect(result.threads[0]?.state).toBe('addressed');
    expect(result.threads[0]?.commit).toBe(APPLIED);
  });
});

describe('renderResponse new decisions', () => {
  it('labels withdrawn and addressed threads Withdrawn and Addressed', () => {
    const sessions: FoldSession[] = [
      {
        path: 'manuscripts/x/_review/20260101-000000-budi.yml',
        session: session([
          {
            id: 'budi-1',
            comment: 'Withdrawn note',
            exact: 'A',
            replace: 'B',
            at: '2026-01-01T09:00:00Z',
          },
          {
            id: 'budi-2',
            comment: 'Addressed note',
            exact: 'C',
            replace: 'D',
            at: '2026-01-01T09:01:00Z',
          },
          { re: 'budi-1', decision: 'withdrawn', at: AT },
          {
            re: 'budi-2',
            decision: 'addressed',
            commit: APPLIED,
            at: AT,
          },
        ]),
      },
    ];

    const markdown = renderResponse({
      threads: foldThreads(sessions, () => true).threads,
      sessions,
      blockOrder: [],
    });

    expect(markdown).toContain('Decision: Withdrawn');
    expect(markdown).toContain('Decision: Addressed');
  });
});
