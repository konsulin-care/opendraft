import { describe, expect, it } from 'vitest';

import { authorityDecider } from '../src/policy';
import { foldThreads } from '../src/threads';
import type { FoldResult, FoldSession } from '../src/threads';
import type { ReviewSession } from '../src/session-io';

const BASE = 'a'.repeat(40);
const APPLIED = 'b'.repeat(40);
const AT = '2026-01-01T10:00:00Z';

const suggestion = { author: 'budi', kind: 'suggestion' as const };
const comment = { author: 'budi', kind: 'comment' as const };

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
 * Build a suggestion thread with one decision response from another author.
 *
 * @param origin - Origin recorded on the responding session.
 * @param decision - Decision recorded by the responding author.
 * @returns Sessions to fold.
 */
function suggestionWithDecision(
  origin: FoldSession['origin'],
  decision: 'accepted' | 'rejected',
): FoldSession[] {
  const rootPath = 'manuscripts/x/_review/20260101-000000-budi.yml';
  const replyPath = 'manuscripts/x/_review/20260102-000000-zara.yml';
  const response =
    decision === 'accepted'
      ? { re: 'budi-1', decision, commit: APPLIED, at: AT }
      : { re: 'budi-1', decision, at: AT };
  const reply: FoldSession = {
    path: replyPath,
    session: session([response]),
  };
  if (origin !== undefined) reply.origin = origin;
  return [
    {
      path: rootPath,
      session: session([
        {
          id: 'budi-1',
          exact: 'B',
          replace: 'X',
          at: '2026-01-01T09:00:00Z',
        },
      ]),
    },
    reply,
  ];
}

describe('foldThreads authority by session origin', () => {
  it('applies accept and reject from trusted and origin-less sessions', () => {
    const decider = authorityDecider({ login: 'zara', canPush: false });

    const trusted = foldThreads(
      suggestionWithDecision('trusted', 'accepted'),
      decider,
    );
    expect(trusted.threads[0]?.state).toBe('accepted');
    expect(trusted.threads[0]?.commit).toBe(APPLIED);
    expect(trusted.threads[0]?.replies[0]?.applied).toBe(true);
    expect(trusted.threads[0]?.replies[0]?.pending).toBe(false);

    const absent = foldThreads(
      suggestionWithDecision(undefined, 'rejected'),
      decider,
    );
    expect(absent.threads[0]?.state).toBe('rejected');
    expect(absent.threads[0]?.replies[0]?.applied).toBe(true);
    expect(absent.threads[0]?.replies[0]?.pending).toBe(false);
  });

  it('keeps a push-gated decision from a pending session as a pending reply', () => {
    const decider = authorityDecider({ login: 'zara', canPush: false });

    const result = foldThreads(
      suggestionWithDecision('pending', 'accepted'),
      decider,
    );

    expect(result.threads[0]?.state).toBe('open');
    expect(result.threads[0]?.replies[0]?.decision).toBe('accepted');
    expect(result.threads[0]?.replies[0]?.applied).toBe(false);
    expect(result.threads[0]?.replies[0]?.pending).toBe(true);
  });
});

describe('authorityDecider', () => {
  it('grants push-gated decisions in a draft session only to the pushing viewer', () => {
    const decider = authorityDecider({ login: 'editor', canPush: true });

    expect(decider('editor', suggestion, 'accepted', 'draft')).toBe(true);
    expect(decider('EDITOR', suggestion, 'accepted', 'draft')).toBe(true);
    expect(decider('zara', suggestion, 'accepted', 'draft')).toBe(false);
    expect(decider('editor', suggestion, 'accepted', 'pending')).toBe(false);
    expect(decider('editor', suggestion, 'accepted', 'trusted')).toBe(true);
    expect(decider('editor', suggestion, 'accepted', undefined)).toBe(true);
  });

  it('does not grant draft push authority to a viewer without push access', () => {
    const decider = authorityDecider({ login: 'editor', canPush: false });

    expect(decider('editor', comment, 'resolved', 'draft')).toBe(false);
    expect(decider('editor', suggestion, 'accepted', 'draft')).toBe(false);
  });

  it('applies author rules in every origin', () => {
    const decider = authorityDecider({ login: 'editor', canPush: false });
    const origins = [undefined, 'trusted', 'pending', 'draft'] as const;

    for (const origin of origins) {
      expect(decider('budi', comment, 'resolved', origin)).toBe(true);
      expect(decider('budi', comment, 'reopened', origin)).toBe(true);
      expect(decider('budi', suggestion, 'rejected', origin)).toBe(true);
    }
  });
});

describe('foldThreads viewer push independence', () => {
  it('yields identical thread states for viewers with and without push access', () => {
    const sessions: FoldSession[] = [
      ...suggestionWithDecision('trusted', 'accepted'),
      {
        path: 'manuscripts/x/_review/20260103-000000-budi.yml',
        session: session([
          {
            id: 'budi-2',
            exact: 'C',
            replace: 'Y',
            at: '2026-01-01T09:05:00Z',
          },
        ]),
      },
      {
        path: 'manuscripts/x/_review/20260104-000000-zara.yml',
        origin: 'pending',
        session: session([{ re: 'budi-2', decision: 'accepted', at: AT }]),
      },
    ];

    const withPush = foldThreads(
      sessions,
      authorityDecider({ login: 'zara', canPush: true }),
    );
    const withoutPush = foldThreads(
      sessions,
      authorityDecider({ login: 'zara', canPush: false }),
    );

    const states = (result: FoldResult): Array<[string, string]> =>
      result.threads.map((thread) => [thread.id, thread.state]);

    expect(states(withPush)).toEqual([
      ['budi-1', 'accepted'],
      ['budi-2', 'open'],
    ]);
    expect(states(withoutPush)).toEqual(states(withPush));
  });
});
