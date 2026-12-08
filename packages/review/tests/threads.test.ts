import { describe, expect, it } from 'vitest';

import { foldThreads } from '../src/threads';
import type { FoldSession, ThreadDecider } from '../src/threads';
import type { ReviewSession } from '../src/session-io';

const BASE = 'a'.repeat(40);
const APPLIED = 'b'.repeat(40);
const RESOLVED = '2026-01-01T10:00:00Z';
const REOPENED = '2026-01-01T11:00:00Z';

const allowAll: ThreadDecider = () => true;

/**
 * Build a session with the given items.
 *
 * @param items - Review items of the session.
 * @param from - Person whose transcribed feedback the session records.
 * @returns A schema-valid review session.
 */
function session(
  items: ReviewSession['items'],
  from?: string,
): ReviewSession {
  return {
    schema: 'opendraft/review@1',
    base: BASE,
    ...(from !== undefined ? { from } : {}),
    items,
  };
}

describe('foldThreads comment lifecycle', () => {
  it('ends a comment open after resolved then reopened ordered by at regardless of file order', () => {
    const budiPath = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const zaraPath = 'manuscripts/x/_review/20260102-000000-zara.yml';
    const sessions: FoldSession[] = [
      {
        path: budiPath,
        session: session([
          { id: 'budi-1', comment: 'Please fix', at: '2026-01-01T09:00:00Z' },
          { re: 'budi-1', decision: 'reopened', at: REOPENED },
        ]),
      },
      {
        path: zaraPath,
        session: session([
          { re: 'budi-1', decision: 'resolved', at: RESOLVED },
        ]),
      },
    ];

    const result = foldThreads(sessions, allowAll);

    expect(result.problems).toEqual([]);
    expect(result.threads).toHaveLength(1);
    expect(result.threads[0]?.state).toBe('open');
    expect(result.threads[0]?.author).toBe('budi');
    expect(result.threads[0]?.kind).toBe('comment');
    expect(result.threads[0]?.replies.map((reply) => reply.decision)).toEqual(
      ['resolved', 'reopened'],
    );
  });
});

describe('foldThreads suggestion lifecycle', () => {
  it('keeps a suggestion accepted with its commit sha and ignores a later reopened', () => {
    const path = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const sessions: FoldSession[] = [
      {
        path,
        session: session([
          {
            id: 'budi-2',
            exact: 'B',
            replace: 'X',
            at: '2026-01-01T09:00:00Z',
          },
          {
            re: 'budi-2',
            decision: 'accepted',
            commit: APPLIED,
            at: RESOLVED,
          },
          { re: 'budi-2', decision: 'reopened', at: REOPENED },
        ]),
      },
    ];

    const result = foldThreads(sessions, allowAll);

    expect(result.threads).toHaveLength(1);
    expect(result.threads[0]?.kind).toBe('suggestion');
    expect(result.threads[0]?.state).toBe('accepted');
    expect(result.threads[0]?.commit).toBe(APPLIED);
  });
});

describe('foldThreads authorization', () => {
  it('keeps an unauthorized decision as a reply without changing the thread state', () => {
    const path = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const sessions: FoldSession[] = [
      {
        path,
        session: session([
          { id: 'budi-3', comment: 'Please fix', at: '2026-01-01T09:00:00Z' },
          { re: 'budi-3', decision: 'resolved', at: RESOLVED },
        ]),
      },
    ];

    const denyAll: ThreadDecider = () => false;
    const result = foldThreads(sessions, denyAll);

    const thread = result.threads[0];
    expect(thread?.state).toBe('open');
    expect(thread?.replies).toHaveLength(1);
    expect(thread?.replies[0]?.decision).toBe('resolved');
    expect(thread?.replies[0]?.applied).toBe(false);
  });
});

describe('foldThreads data problems', () => {
  it('reports duplicate thread ids and keeps the first definition', () => {
    const first = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const second = 'manuscripts/x/_review/20260102-000000-zara.yml';
    const sessions: FoldSession[] = [
      {
        path: first,
        session: session([
          { id: 'budi-4', comment: 'First', at: '2026-01-01T09:00:00Z' },
        ]),
      },
      {
        path: second,
        session: session([
          { id: 'budi-4', comment: 'Second', at: '2026-01-02T09:00:00Z' },
        ]),
      },
    ];

    const result = foldThreads(sessions, allowAll);

    expect(result.threads).toHaveLength(1);
    expect(result.threads[0]?.comment).toBe('First');
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain('budi-4');
  });

  it('reports responses to unknown thread ids', () => {
    const path = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const sessions: FoldSession[] = [
      {
        path,
        session: session([{ re: 'budi-9', comment: 'Hello?', at: RESOLVED }]),
      },
    ];

    const result = foldThreads(sessions, allowAll);

    expect(result.threads).toEqual([]);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain('budi-9');
  });
});

describe('foldThreads base resolution', () => {
  it('uses the item base override and falls back to the session base', () => {
    const override = 'c'.repeat(40);
    const path = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const sessions: FoldSession[] = [
      {
        path,
        session: session([
          {
            id: 'budi-5',
            comment: 'Override',
            base: override,
            at: '2026-01-01T09:00:00Z',
          },
          { id: 'budi-6', comment: 'Default', at: '2026-01-01T09:01:00Z' },
        ]),
      },
    ];

    const result = foldThreads(sessions, allowAll);

    expect(result.threads.map((thread) => thread.base)).toEqual([
      override,
      BASE,
    ]);
  });
});

describe('foldThreads feedback attribution', () => {
  it('attributes a thread to the from of the session that defined it', () => {
    const path = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const sessions: FoldSession[] = [
      {
        path,
        session: session(
          [
            {
              id: 'budi-7',
              comment: 'Please clarify',
              at: '2026-01-01T09:00:00Z',
            },
          ],
          'Dr. Sari',
        ),
      },
    ];

    const result = foldThreads(sessions, allowAll);

    expect(result.threads[0]?.from).toBe('Dr. Sari');
    expect(result.threads[0]?.author).toBe('budi');
  });

  it('leaves from undefined for threads from sessions without from', () => {
    const path = 'manuscripts/x/_review/20260101-000000-budi.yml';
    const sessions: FoldSession[] = [
      {
        path,
        session: session([
          { id: 'budi-8', comment: 'Please clarify', at: '2026-01-01T09:00:00Z' },
        ]),
      },
    ];

    const result = foldThreads(sessions, allowAll);

    expect(result.threads[0]?.from).toBeUndefined();
  });
});
