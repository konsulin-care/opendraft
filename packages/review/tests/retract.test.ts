import { describe, expect, it } from 'vitest';

import { renderResponse } from '../src/export';
import { foldThreads } from '../src/threads';
import type { FoldSession, ThreadDecider } from '../src/threads';
import type { ReviewSession } from '../src/session-io';

const BASE = 'a'.repeat(40);

const allowAll: ThreadDecider = () => true;

/** One session fixture: login, timestamp and review items. */
interface SessionFixture {
  login: string;
  stamp: string;
  items: ReviewSession['items'];
}

/**
 * Build a session with the given items.
 *
 * @param items - Review items of the session.
 * @returns A schema-valid review session.
 */
function session(items: ReviewSession['items']): ReviewSession {
  return { schema: 'opendraft/review@1', base: BASE, items };
}

/**
 * Build fold sessions from compact fixtures.
 *
 * @param fixtures - Login, timestamp and items of each session.
 * @returns Session files with derived reviewer paths.
 */
function sessionsFor(fixtures: readonly SessionFixture[]): FoldSession[] {
  return fixtures.map((fixture) => ({
    path: `manuscripts/x/_review/${fixture.stamp}-${fixture.login}.yml`,
    session: session(fixture.items),
  }));
}

/**
 * Fold sessions with a decider that allows every decision.
 *
 * @param sessions - Session files to fold.
 * @returns Folded threads and problems.
 */
function fold(sessions: readonly FoldSession[]) {
  return foldThreads(sessions, allowAll);
}

const AUTHOR_RETRACTS_SESSIONS: readonly SessionFixture[] = [
  {
    login: 'budi',
    stamp: '20260101-000000',
    items: [
      { id: 'budi-1', comment: 'Original note', at: '2026-01-01T09:00:00Z' },
      { re: 'budi-1', decision: 'retracted', at: '2026-01-01T10:00:00Z' },
    ],
  },
  {
    login: 'zara',
    stamp: '20260102-000000',
    items: [
      { re: 'budi-1', decision: 'retracted', at: '2026-01-01T09:30:00Z' },
    ],
  },
];

describe('foldThreads retracted threads', () => {
  it('retracts a thread only when the thread author asks for it', () => {
    const result = fold(sessionsFor(AUTHOR_RETRACTS_SESSIONS));
    const thread = result.threads[0];

    expect(result.problems).toEqual([]);
    expect(thread?.retracted).toBe(true);
    expect(thread?.state).toBe('open');
  });

  it('leaves a thread untouched when someone other than its author retracts it', () => {
    const sessions = sessionsFor([
      {
        login: 'budi',
        stamp: '20260101-000000',
        items: [
          { id: 'budi-1', comment: 'Original note', at: '2026-01-01T09:00:00Z' },
        ],
      },
      {
        login: 'zara',
        stamp: '20260102-000000',
        items: [
          { re: 'budi-1', decision: 'retracted', at: '2026-01-01T10:00:00Z' },
        ],
      },
    ]);

    const result = fold(sessions);
    const thread = result.threads[0];

    expect(thread?.retracted).toBeUndefined();
    expect(thread?.replies[0]?.applied).toBe(false);
  });
});

describe('foldThreads retracted replies', () => {
  it('retracts a reply when its author targets the reply id', () => {
    const sessions = sessionsFor([
      {
        login: 'budi',
        stamp: '20260101-000000',
        items: [
          { id: 'budi-1', comment: 'Question?', at: '2026-01-01T09:00:00Z' },
          {
            re: 'budi-1',
            id: 'budi-2',
            comment: 'First answer',
            at: '2026-01-01T09:30:00Z',
          },
          { re: 'budi-2', decision: 'retracted', at: '2026-01-01T10:00:00Z' },
        ],
      },
      {
        login: 'zara',
        stamp: '20260102-000000',
        items: [
          { re: 'budi-2', decision: 'retracted', at: '2026-01-01T09:45:00Z' },
        ],
      },
    ]);

    const result = fold(sessions);
    const thread = result.threads[0];

    expect(result.problems).toEqual([]);
    expect(thread?.retracted).toBeUndefined();
    expect(thread?.replies[0]?.retracted).toBe(true);
  });
});

describe('renderResponse retracted items', () => {
  it('omits retracted threads and retracted replies', () => {
    const sessions = sessionsFor([
      {
        login: 'budi',
        stamp: '20260101-000000',
        items: [
          {
            id: 'budi-1',
            file: 'blocks/_a.qmd',
            comment: 'Retracted thread',
            at: '2026-01-01T09:00:00Z',
          },
          { re: 'budi-1', decision: 'retracted', at: '2026-01-01T09:05:00Z' },
          {
            id: 'budi-2',
            file: 'blocks/_b.qmd',
            comment: 'Kept thread',
            at: '2026-01-01T09:10:00Z',
          },
          {
            re: 'budi-2',
            id: 'budi-3',
            comment: 'Kept reply',
            at: '2026-01-01T09:20:00Z',
          },
          {
            re: 'budi-2',
            id: 'budi-4',
            comment: 'Retracted reply',
            at: '2026-01-01T09:30:00Z',
          },
          { re: 'budi-4', decision: 'retracted', at: '2026-01-01T09:40:00Z' },
        ],
      },
    ]);

    const folded = fold(sessions);
    const markdown = renderResponse({
      threads: folded.threads,
      sessions,
      blockOrder: ['blocks/_a.qmd', 'blocks/_b.qmd'],
    });

    expect(markdown).not.toContain('Retracted thread');
    expect(markdown).not.toContain('Retracted reply');
    expect(markdown).toContain('Kept thread');
    expect(markdown).toContain('- budi: Kept reply');
  });
});
