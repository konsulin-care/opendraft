import type { ReviewRound, ThreadKind, ThreadState } from '@opendraft/review';
import { describe, expect, it } from 'vitest';

import { filterOptions } from './filter-options';
import type { ViewThread } from './thread-view';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Fields a thread fixture may override. */
interface ThreadSpec {
  id: string;
  author?: string;
  from?: string;
  kind?: ThreadKind;
  file?: string;
  state?: ThreadState;
  retracted?: boolean;
}

/** Build a view thread with defaults for the fields a test does not care about. */
function thread(spec: ThreadSpec): ViewThread {
  const result: ViewThread = {
    id: spec.id,
    author: spec.author ?? 'budi',
    kind: spec.kind ?? 'comment',
    base: BASE,
    at: '2026-11-27T10:00:00Z',
    state: spec.state ?? 'open',
    replies: [],
  };
  if (spec.from !== undefined) result.from = spec.from;
  if (spec.file !== undefined) result.file = spec.file;
  if (spec.retracted !== undefined) result.retracted = spec.retracted;
  return result;
}

/** Build a round with a compact UTC window. */
function round(index: number, start: string, end: string | null): ReviewRound {
  return {
    index,
    path: `sessions/2026120${index}-000000-abua.json`,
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

/** Manuscript block order used by fixtures. */
const BLOCKS = ['blocks/_introduction.qmd', 'blocks/_methods.qmd'];

describe('filterOptions reviewers', () => {
  it('lists every distinct thread starter including transcribed names', () => {
    const threads = [
      thread({ id: 't1', author: 'abua' }),
      thread({ id: 't2', author: 'abua' }),
      thread({ id: 't3', author: 'budi', from: 'Sari' }),
      thread({ id: 't4', author: 'citra' }),
    ];
    expect(filterOptions(threads, BLOCKS, []).reviewers).toEqual([
      { value: 'Sari', label: 'Sari' },
      { value: 'abua', label: 'abua' },
      { value: 'citra', label: 'citra' },
    ]);
  });

  it('labels the local handle Anonymous and skips retracted threads', () => {
    const threads = [
      thread({ id: 't1', author: '_local' }),
      thread({ id: 't2', author: 'ghost', retracted: true }),
    ];
    expect(filterOptions(threads, BLOCKS, []).reviewers).toEqual([
      { value: '_local', label: 'Anonymous' },
    ]);
  });
});

describe('filterOptions sections', () => {
  it('follows block order with readable labels and General last', () => {
    const threads = [
      thread({ id: 't1' }),
      thread({ id: 't2', file: 'blocks/_methods.qmd' }),
      thread({ id: 't3', file: 'blocks/_introduction.qmd' }),
      thread({ id: 't4', file: 'blocks/_methods.qmd' }),
    ];
    expect(filterOptions(threads, BLOCKS, []).sections).toEqual([
      { value: 'blocks/_introduction.qmd', label: 'introduction' },
      { value: 'blocks/_methods.qmd', label: 'methods' },
      { value: 'general', label: 'General' },
    ]);
  });

  it('puts unknown blocks after ordered blocks, sorted by path', () => {
    const threads = [
      thread({ id: 't1', file: 'blocks/_zeta.qmd' }),
      thread({ id: 't2', file: 'blocks/_methods.qmd' }),
      thread({ id: 't3', file: 'blocks/_alpha.qmd' }),
    ];
    expect(filterOptions(threads, BLOCKS, []).sections).toEqual([
      { value: 'blocks/_methods.qmd', label: 'methods' },
      { value: 'blocks/_alpha.qmd', label: 'alpha' },
      { value: 'blocks/_zeta.qmd', label: 'zeta' },
    ]);
  });
});

describe('filterOptions rounds', () => {
  it('is empty for a single round', () => {
    expect(filterOptions([], BLOCKS, [round(1, '20261201-000000', null)]).rounds).toEqual([]);
  });

  it('lists Round 1 and Round 2 for two rounds', () => {
    const rounds = [
      round(1, '20261201-000000', '20261202-000000'),
      round(2, '20261202-000000', null),
    ];
    expect(filterOptions([], BLOCKS, rounds).rounds).toEqual([
      { value: 1, label: 'Round 1' },
      { value: 2, label: 'Round 2' },
    ]);
  });
});
