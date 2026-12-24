import { parseSession } from '@opendraft/review';
import type { Thread, ThreadItem } from '@opendraft/review';
import { describe, expect, it } from 'vitest';

import { planReviewSave } from './save-plan';
import type { CurrentAnchor, PlanReviewSaveInput } from './save-plan';

/** Fixed clock used by every fixture. */
const NOW = new Date('2026-11-27T10:15:00Z');

/** Session file path the fixtures expect. */
const SESSION_PATH = 'manuscripts/paper/_review/20261127-101500-budi.yml';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Text commit SHA handed to `sessionFor`. */
const TEXT_SHA = 'c'.repeat(40);

/** Manuscript-relative file the fixtures anchor into. */
const FILE = 'blocks/_intro.qmd';

/** Raw text of the intro block shared by fixtures. */
const introText = 'Hello brave world\n';

/** Spec accepted by {@link suggestion}. */
interface SuggestionSpec {
  id: string;
  start: number;
  end: number;
  exact: string;
  replace: string;
}

/** Build a suggestion thread over the intro block. */
function suggestion(spec: SuggestionSpec): Thread {
  return {
    id: spec.id,
    author: 'budi',
    kind: 'suggestion',
    file: FILE,
    start: spec.start,
    end: spec.end,
    exact: spec.exact,
    replace: spec.replace,
    base: BASE,
    at: '2026-11-27T10:00:00Z',
    state: 'open',
    replies: [],
  };
}

/** Build a comment thread over the intro block. */
function comment(id: string): Thread {
  return {
    id,
    author: 'budi',
    kind: 'comment',
    file: FILE,
    comment: 'Nice',
    base: BASE,
    at: '2026-11-27T10:00:00Z',
    state: 'open',
    replies: [],
  };
}

/** Build the anchor map from `[threadId, anchor]` pairs. */
function anchorMap(
  entries: readonly [string, CurrentAnchor][],
): Map<string, CurrentAnchor> {
  return new Map(entries);
}

/** Assemble the full planner input with sensible defaults. */
function makeInput(
  threads: Thread[],
  anchors: Map<string, CurrentAnchor>,
  overrides: Partial<PlanReviewSaveInput> = {},
): PlanReviewSaveInput {
  return {
    draft: {
      items: [],
      replies: [],
      decisions: threads.map((thread) => ({
        threadId: thread.id,
        decision: 'accepted' as const,
      })),
    },
    threads,
    files: new Map([[FILE, introText]]),
    anchors,
    manuscriptDir: 'manuscripts/paper',
    login: 'budi',
    base: BASE,
    now: NOW,
    takenIds: new Set<string>(),
    random: () => 0,
    ...overrides,
  };
}

describe('planReviewSave accepted suggestions', () => {
  it('splices accepted suggestions and stamps the response with the text commit', () => {
    const first = suggestion({
      id: 'budi-aaaa',
      start: 6,
      end: 11,
      exact: 'brave',
      replace: 'bold',
    });
    const second = suggestion({
      id: 'budi-bbbb',
      start: 12,
      end: 17,
      exact: 'world',
      replace: 'earth',
    });
    const anchors = anchorMap([
      ['budi-aaaa', { file: FILE, start: 6, end: 11 }],
      ['budi-bbbb', { file: FILE, start: 12, end: 17 }],
    ]);

    const result = planReviewSave(makeInput([first, second], anchors));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.textChanges).not.toBeNull();
    expect(result.textChanges?.get(FILE)).toBe('Hello bold earth\n');

    const written = result.sessionFor(TEXT_SHA);
    expect(written.path).toBe(SESSION_PATH);
    const parsed = parseSession(written.content);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.session.base).toBe(BASE);
    const responses = parsed.session.items.filter(
      (item) => (item as { re?: string }).re !== undefined,
    );
    expect(responses).toHaveLength(2);
    for (const response of responses) {
      expect(response).toMatchObject({
        decision: 'accepted',
        commit: TEXT_SHA,
        at: '2026-11-27T10:15:00Z',
      });
    }
  });
});

describe('planReviewSave draft-folded acceptances', () => {
  it('splices a suggestion already folded to accepted by the current draft', () => {
    const folded: Thread = {
      ...suggestion({ id: 'budi-aaaa', start: 6, end: 11, exact: 'brave', replace: 'bold' }),
      state: 'accepted',
    };
    const anchors = anchorMap([['budi-aaaa', { file: FILE, start: 6, end: 11 }]]);

    const result = planReviewSave(makeInput([folded], anchors));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.textChanges?.get(FILE)).toBe('Hello bold world\n');
    const parsed = parseSession(result.sessionFor(TEXT_SHA).content);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.session.items).toContainEqual(
      expect.objectContaining({ re: 'budi-aaaa', decision: 'accepted', commit: TEXT_SHA }),
    );
  });

  it('skips a suggestion already accepted in a committed session with a recorded commit', () => {
    const committed: Thread = {
      ...suggestion({
        id: 'budi-aaaa',
        start: 6,
        end: 11,
        exact: 'brave',
        replace: 'bold',
      }),
      state: 'accepted',
      commit: TEXT_SHA,
    };
    const anchors = anchorMap([['budi-aaaa', { file: FILE, start: 6, end: 11 }]]);

    const result = planReviewSave(makeInput([committed], anchors));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.textChanges).toBeNull();
  });
});

describe('planReviewSave draft items', () => {
  it('uses current anchors and generated ids for new draft thread items', () => {
    const moved = suggestion({
      id: 'budi-aaaa',
      start: 6,
      end: 11,
      exact: 'brave',
      replace: 'bold',
    });
    const anchors = anchorMap([['budi-aaaa', { file: FILE, start: 6, end: 11 }]]);
    const draftItem: Omit<ThreadItem, 'id'> = {
      file: FILE,
      start: 0,
      end: 5,
      exact: 'Hello',
      comment: 'Greeting',
      at: '2026-11-27T10:05:00Z',
    };

    const result = planReviewSave(
      makeInput([moved], anchors, {
        draft: {
          items: [draftItem],
          replies: [{ re: 'budi-aaaa', comment: 'Thanks' }],
          decisions: [{ threadId: 'budi-aaaa', decision: 'accepted' }],
        },
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = parseSession(result.sessionFor(null).content);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.session.items[0]).toMatchObject({
      id: 'budi-0000',
      comment: 'Greeting',
    });
    expect(parsed.session.items).toHaveLength(3);
    const accepted = parsed.session.items.find(
      (item) => (item as { decision?: string }).decision === 'accepted',
    );
    expect(accepted).toMatchObject({ re: 'budi-aaaa', decision: 'accepted' });
    expect(accepted).not.toHaveProperty('commit');
  });
});

describe('planReviewSave without accepted suggestions', () => {
  it('returns no text changes and only a session file', () => {
    const thread = comment('budi-cccc');
    const anchors = anchorMap([['budi-cccc', { file: FILE }]]);

    const result = planReviewSave(
      makeInput([thread], anchors, {
        draft: {
          items: [],
          replies: [{ re: 'budi-cccc', comment: 'Resolved offline' }],
          decisions: [{ threadId: 'budi-cccc', decision: 'resolved' }],
        },
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.textChanges).toBeNull();
    const parsed = parseSession(result.sessionFor(null).content);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.session.items).toHaveLength(2);
    expect(parsed.session.items).toContainEqual(
      expect.objectContaining({ re: 'budi-cccc', decision: 'resolved' }),
    );
  });
});

describe('planReviewSave conflicts', () => {
  it('blocks the save and returns the ids of overlapping accepted suggestions', () => {
    const first = suggestion({
      id: 'budi-aaaa',
      start: 0,
      end: 6,
      exact: 'Hello ',
      replace: 'Hi ',
    });
    const second = suggestion({
      id: 'budi-bbbb',
      start: 3,
      end: 8,
      exact: 'lo br',
      replace: 'LO BR',
    });
    const anchors = anchorMap([
      ['budi-aaaa', { file: FILE, start: 0, end: 6 }],
      ['budi-bbbb', { file: FILE, start: 3, end: 8 }],
    ]);

    const result = planReviewSave(makeInput([first, second], anchors));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.conflicts).toEqual(['budi-aaaa', 'budi-bbbb']);
  });
});
