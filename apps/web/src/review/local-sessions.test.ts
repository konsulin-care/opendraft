/**
 * Local draft promotion tests: a draft authored anonymously as `_local` is
 * rewritten to the signed-in login, rebased onto the first commit sha and
 * named as a review session file inside the manuscript.
 */
import { describe, expect, it } from 'vitest';

import type { PromoteLocalDraftInput } from './local-sessions';
import { promoteLocalDraft } from './local-sessions';

const BASE = 'a'.repeat(40);
const LOGIN = 'octocat';
const NOW = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));

/** Draft state authored anonymously in a local workspace. */
function makeDraft(): PromoteLocalDraftInput {
  return {
    items: [
      {
        id: '_local-abcd',
        file: '01-intro.md',
        start: 4,
        end: 9,
        exact: 'hello',
        replace: 'hi',
        at: '2026-01-01T00:00:00Z',
      },
      {
        id: '_local-efgh',
        file: '01-intro.md',
        start: 20,
        end: 20,
        exact: '',
        comment: 'Add a citation',
        at: '2026-01-01T00:01:00Z',
      },
    ],
    replies: [{ re: '_local-abcd', comment: 'Second thought', at: '2026-01-01T00:02:00Z' }],
    decisions: [{ threadId: '_local-efgh', decision: 'resolved', at: '2026-01-01T00:03:00Z' }],
  };
}

describe('promoteLocalDraft', () => {
  it('rewrites local item ids and the targets of replies and decisions', () => {
    const { session } = promoteLocalDraft(makeDraft(), {
      login: LOGIN,
      base: BASE,
      now: NOW,
      manuscriptDir: 'manuscripts/paper/',
    });

    expect(session.items.map((item) => ('id' in item ? item.id : item.re))).toEqual([
      `${LOGIN}-abcd`,
      `${LOGIN}-efgh`,
      `${LOGIN}-abcd`,
      `${LOGIN}-efgh`,
    ]);
    expect(session.items.every((item) => !JSON.stringify(item).includes('_local'))).toBe(true);
  });

  it('sets the session base and every thread base to the given commit sha', () => {
    const { session } = promoteLocalDraft(makeDraft(), {
      login: LOGIN,
      base: BASE,
      now: NOW,
      manuscriptDir: 'manuscripts/paper',
    });

    expect(session.base).toBe(BASE);
    const threads = session.items.filter((item) => 'id' in item);
    expect(threads).toHaveLength(2);
    expect(threads.every((item) => item.base === BASE)).toBe(true);
  });

  it('returns the session file path under the manuscript review directory', () => {
    const { path } = promoteLocalDraft(makeDraft(), {
      login: LOGIN,
      base: BASE,
      now: NOW,
      manuscriptDir: 'manuscripts/paper/',
    });

    expect(path).toBe('manuscripts/paper/_review/20260102-030405-octocat.yml');
  });
});
