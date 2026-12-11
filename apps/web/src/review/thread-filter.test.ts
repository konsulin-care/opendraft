import type { ReviewRound, ThreadKind, ThreadState } from '@opendraft/review';
import { describe, expect, it } from 'vitest';

import { DEFAULT_FILTER, activeFilterCount, reviewerName, threadMatchesFilter } from './thread-filter';
import type { FilterContext, ThreadFilterSet } from './thread-filter';
import type { ViewThread } from './thread-view';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Context with no rounds used by non-round tests. */
const CTX: FilterContext = { me: 'budi', rounds: [] };

/** Fields a fixture may override. */
interface ThreadSpec {
  id: string;
  author?: string;
  from?: string;
  kind?: ThreadKind;
  file?: string;
  state?: ThreadState;
  outdated?: boolean;
  retracted?: boolean;
  at?: string;
  comment?: string;
}

/** Build a view thread with defaults for the fields a test does not care about. */
function thread(spec: ThreadSpec): ViewThread {
  const result: ViewThread = {
    id: spec.id,
    author: spec.author ?? 'budi',
    kind: spec.kind ?? 'comment',
    base: BASE,
    at: spec.at ?? '2026-11-27T10:00:00Z',
    state: spec.state ?? 'open',
    replies: [],
  };
  if (spec.from !== undefined) result.from = spec.from;
  if (spec.file !== undefined) result.file = spec.file;
  if (spec.outdated !== undefined) result.outdated = spec.outdated;
  if (spec.retracted !== undefined) result.retracted = spec.retracted;
  if (spec.comment !== undefined) result.comment = spec.comment;
  return result;
}

/** Clone the default filter with overrides. */
function filter(overrides: Partial<ThreadFilterSet>): ThreadFilterSet {
  return { ...DEFAULT_FILTER, ...overrides };
}

/** Build a round with a compact UTC window. */
function round(index: number, start: string, end: string | null): ReviewRound {
  return {
    index,
    path: `sessions/20261201-000000-abua.json`,
    author: 'abua',
    base: BASE,
    start,
    end,
    reviewers: [],
    sessions: [],
    verdicts: {},
    awaiting: [],
    overdue: false,
  };
}

describe('threadMatchesFilter groups', () => {
  it('combines kinds, reviewers and sections with AND across groups', () => {
    const threads = [
      thread({ id: 'abua-suggestion', from: 'Abua', kind: 'suggestion', file: 'blocks/_methods.qmd' }),
      thread({ id: 'abua-comment', from: 'Abua', kind: 'comment', file: 'blocks/_methods.qmd' }),
      thread({ id: 'other-suggestion', from: 'Citra', kind: 'suggestion', file: 'blocks/_methods.qmd' }),
      thread({ id: 'abua-intro', from: 'Abua', kind: 'suggestion', file: 'blocks/_intro.qmd' }),
    ];
    const combined = filter({
      kinds: ['suggestion'],
      people: { mine: false, mentions: false, reviewers: ['Abua'] },
      sections: ['blocks/_methods.qmd'],
    });
    const ids = threads.filter((entry) => threadMatchesFilter(entry, combined, CTX)).map((entry) => entry.id);
    expect(ids).toEqual(['abua-suggestion']);

    const bothKinds = filter({
      kinds: ['suggestion', 'comment'],
      people: { mine: false, mentions: false, reviewers: ['Abua'] },
      sections: ['blocks/_methods.qmd'],
    });
    const kindIds = threads
      .filter((entry) => threadMatchesFilter(entry, bothKinds, CTX))
      .map((entry) => entry.id);
    expect(kindIds).toEqual(['abua-suggestion', 'abua-comment']);
  });
});

describe('threadMatchesFilter status', () => {
  it('keeps open threads by default and hides every closed or retracted one', () => {
    const open = thread({ id: 'open' });
    expect(threadMatchesFilter(open, DEFAULT_FILTER, CTX)).toBe(true);

    const hidden = [
      thread({ id: 'resolved', state: 'resolved' }),
      thread({ id: 'accepted', state: 'accepted' }),
      thread({ id: 'rejected', state: 'rejected' }),
      thread({ id: 'withdrawn', state: 'withdrawn' }),
      thread({ id: 'addressed', state: 'addressed' }),
      thread({ id: 'retracted', retracted: true }),
    ];
    for (const entry of hidden) {
      expect(threadMatchesFilter(entry, DEFAULT_FILTER, CTX)).toBe(false);
    }
  });

  it('matches only open outdated threads with the outdated status', () => {
    const outdated = filter({ status: ['outdated'] });
    expect(threadMatchesFilter(thread({ id: 'a', outdated: true }), outdated, CTX)).toBe(true);
    expect(threadMatchesFilter(thread({ id: 'b', outdated: false }), outdated, CTX)).toBe(false);
    expect(threadMatchesFilter(thread({ id: 'c' }), outdated, CTX)).toBe(false);
    expect(
      threadMatchesFilter(thread({ id: 'd', state: 'resolved', outdated: true }), outdated, CTX),
    ).toBe(false);
  });
});

describe('threadMatchesFilter reviewer and round', () => {
  it('matches a transcribed thread by its from name, not the transcriber login', () => {
    const transcribed = thread({ id: 't', author: 'budi', from: 'Abua' });
    const people = { mine: false, mentions: false, reviewers: ['Abua'] };
    expect(threadMatchesFilter(transcribed, filter({ people }), CTX)).toBe(true);
    const transcriber = { mine: false, mentions: false, reviewers: ['budi'] };
    expect(threadMatchesFilter(transcribed, filter({ people: transcriber }), CTX)).toBe(false);
    expect(reviewerName(transcribed)).toBe('Abua');
  });

  it('matches only threads inside the selected round window', () => {
    const rounds = [
      round(1, '20261101-000000', '20261115-000000'),
      round(2, '20261115-000000', null),
    ];
    const ctx: FilterContext = { me: 'budi', rounds };
    const second = filter({ round: 2 });
    expect(
      threadMatchesFilter(thread({ id: 'later', at: '2026-11-20T00:00:00Z' }), second, ctx),
    ).toBe(true);
    expect(
      threadMatchesFilter(thread({ id: 'earlier', at: '2026-11-10T00:00:00Z' }), second, ctx),
    ).toBe(false);
  });
});

describe('activeFilterCount', () => {
  it('counts every selected option across groups', () => {
    expect(activeFilterCount(DEFAULT_FILTER)).toBe(1);
    expect(
      activeFilterCount(
        filter({
          status: ['open', 'outdated'],
          kinds: ['comment'],
          people: { mine: true, mentions: true, reviewers: ['Abua'] },
          sections: ['blocks/_methods.qmd'],
          round: 2,
        }),
      ),
    ).toBe(8);
  });
});
