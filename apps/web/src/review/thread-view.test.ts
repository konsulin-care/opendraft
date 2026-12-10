import type { Thread, ThreadKind, ThreadState } from '@opendraft/review';
import { describe, expect, it } from 'vitest';

import { buildThreadView, countCurrentOpen } from './thread-view';
import type { ViewThread } from './thread-view';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Manuscript block order used by fixtures. */
const BLOCK_ORDER = ['blocks/_intro.qmd', 'blocks/_middle.qmd', 'blocks/_end.qmd'];

/** Fields a fixture may override. */
interface ThreadSpec {
  id: string;
  author?: string;
  kind?: ThreadKind;
  file?: string;
  start?: number;
  state?: ThreadState;
  outdated?: boolean;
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
  if (spec.file !== undefined) result.file = spec.file;
  if (spec.start !== undefined) {
    result.start = spec.start;
    result.end = spec.start + 1;
  }
  if (spec.outdated !== undefined) result.outdated = spec.outdated;
  if (spec.retracted !== undefined) result.retracted = spec.retracted;
  return result;
}

/** Read the group keys of a view in order. */
function keys(view: { groups: { key: string }[] }): string[] {
  return view.groups.map((group) => group.key);
}

/** Read the thread ids of a view flattened group by group. */
function ids(view: { groups: { threads: Thread[] }[] }): string[] {
  return view.groups.flatMap((group) => group.threads.map((entry) => entry.id));
}

describe('buildThreadView state filtering', () => {
  it('hides resolved, accepted and rejected threads by default', () => {
    const threads = [
      thread({ id: 'open-1' }),
      thread({ id: 'resolved-1', state: 'resolved' }),
      thread({ id: 'suggestion-1', kind: 'suggestion', state: 'accepted' }),
      thread({ id: 'suggestion-2', kind: 'suggestion', state: 'rejected' }),
    ];

    expect(ids(buildThreadView(threads, { me: 'budi', blockOrder: BLOCK_ORDER }))).toEqual([
      'open-1',
    ]);
  });

  it('shows the closed threads with the resolved filter and counts every thread', () => {
    const threads = [
      thread({ id: 'open-1' }),
      thread({ id: 'resolved-1', state: 'resolved' }),
      thread({ id: 'accepted-1', kind: 'suggestion', state: 'accepted' }),
      thread({ id: 'rejected-1', kind: 'suggestion', state: 'rejected' }),
    ];

    const view = buildThreadView(threads, {
      filter: 'resolved',
      me: 'budi',
      blockOrder: BLOCK_ORDER,
    });

    expect(ids(view)).toEqual(['accepted-1', 'rejected-1', 'resolved-1']);
    expect(view.counts).toEqual({ open: 1, total: 4 });
  });
});

describe('buildThreadView match predicate', () => {
  it('lists exactly the matching non-retracted threads, including closed ones', () => {
    const threads = [
      thread({ id: 'open-keep', author: 'budi' }),
      thread({ id: 'closed-keep', author: 'budi', state: 'resolved' }),
      thread({ id: 'other', author: 'sari' }),
      thread({ id: 'retracted-keep', author: 'budi', retracted: true }),
    ];

    const view = buildThreadView(threads, {
      match: (entry) => entry.author === 'budi',
      me: 'budi',
      blockOrder: BLOCK_ORDER,
    });

    expect(ids(view)).toEqual(['closed-keep', 'open-keep']);
    expect(view.counts).toEqual({ open: 2, total: 3 });
  });
});

describe('buildThreadView grouping', () => {
  it('groups threads by block in manuscript order with general threads last', () => {
    const threads = [
      thread({ id: 'general', author: 'budi' }),
      thread({ id: 'end', file: 'blocks/_end.qmd', start: 4 }),
      thread({ id: 'intro-b', file: 'blocks/_intro.qmd', start: 20 }),
      thread({ id: 'unknown', file: 'blocks/_extra.qmd', start: 1 }),
      thread({ id: 'intro-a', file: 'blocks/_intro.qmd', start: 3 }),
      thread({ id: 'middle', file: 'blocks/_middle.qmd', start: 0 }),
    ];

    const view = buildThreadView(threads, { me: 'budi', blockOrder: BLOCK_ORDER });

    expect(keys(view)).toEqual([
      'blocks/_intro.qmd',
      'blocks/_middle.qmd',
      'blocks/_end.qmd',
      'blocks/_extra.qmd',
      'general',
    ]);
    expect(ids(view)).toEqual(['intro-a', 'intro-b', 'middle', 'end', 'unknown', 'general']);
  });

  it('orders block-level threads after text threads of the same block', () => {
    const threads = [
      thread({ id: 'block', file: 'blocks/_intro.qmd' }),
      thread({ id: 'text', file: 'blocks/_intro.qmd', start: 8 }),
    ];

    const view = buildThreadView(threads, { me: 'budi', blockOrder: BLOCK_ORDER });

    expect(ids(view)).toEqual(['text', 'block']);
  });

  it('returns no groups when nothing is visible', () => {
    const view = buildThreadView([], { me: 'budi', blockOrder: BLOCK_ORDER });

    expect(view.groups).toEqual([]);
    expect(view.counts).toEqual({ open: 0, total: 0 });
  });
});

describe('buildThreadView counts', () => {
  it('reports progress counts across all threads independent of the filter', () => {
    const threads = [
      thread({ id: 'a' }),
      thread({ id: 'b', state: 'resolved' }),
      thread({ id: 'c', kind: 'suggestion', state: 'accepted' }),
    ];

    expect(buildThreadView(threads, { me: 'budi', blockOrder: BLOCK_ORDER }).counts).toEqual({
      open: 1,
      total: 3,
    });
    expect(
      buildThreadView(threads, {
        filter: 'comments',
        me: 'budi',
        blockOrder: BLOCK_ORDER,
      }).counts,
    ).toEqual({ open: 1, total: 3 });
  });

  it('shows 37 open of 142 total for a large manuscript', () => {
    const threads = Array.from({ length: 142 }, (_, index) =>
      thread({
        id: `thread-${index}`,
        state: index < 37 ? 'open' : 'resolved',
        file: BLOCK_ORDER[index % BLOCK_ORDER.length],
        start: index,
      }),
    );

    const view = buildThreadView(threads, { me: 'budi', blockOrder: BLOCK_ORDER });

    expect(view.counts).toEqual({ open: 37, total: 142 });
  });
});

describe('countCurrentOpen', () => {
  it('counts open comments and open suggestions alike', () => {
    const threads = [
      thread({ id: 'comment-1', kind: 'comment' }),
      thread({ id: 'suggestion-1', kind: 'suggestion' }),
    ];

    expect(countCurrentOpen(threads)).toBe(2);
  });

  it('excludes resolved, accepted and rejected threads', () => {
    const threads = [
      thread({ id: 'open-1' }),
      thread({ id: 'resolved-1', state: 'resolved' }),
      thread({ id: 'accepted-1', kind: 'suggestion', state: 'accepted' }),
      thread({ id: 'rejected-1', kind: 'suggestion', state: 'rejected' }),
    ];

    expect(countCurrentOpen(threads)).toBe(1);
  });

  it('excludes outdated threads and keeps the ones still anchored in place', () => {
    const threads = [
      thread({ id: 'stale', outdated: true }),
      thread({ id: 'in-place', outdated: false }),
      thread({ id: 'unflagged' }),
    ];

    expect(countCurrentOpen(threads)).toBe(2);
  });
});

describe('buildThreadView kind and author filters', () => {
  it('filters suggestions and comments by kind', () => {
    const threads = [
      thread({ id: 'comment-1', kind: 'comment' }),
      thread({ id: 'suggestion-1', kind: 'suggestion' }),
    ];

    expect(
      ids(buildThreadView(threads, { filter: 'suggestions', me: 'budi', blockOrder: BLOCK_ORDER })),
    ).toEqual(['suggestion-1']);
    expect(
      ids(buildThreadView(threads, { filter: 'comments', me: 'budi', blockOrder: BLOCK_ORDER })),
    ).toEqual(['comment-1']);
  });

  it('filters threads of the viewer and of a selected reviewer', () => {
    const threads = [
      thread({ id: 'mine-1', author: 'budi' }),
      thread({ id: 'theirs-1', author: 'sari' }),
    ];

    expect(
      ids(buildThreadView(threads, { filter: 'mine', me: 'budi', blockOrder: BLOCK_ORDER })),
    ).toEqual(['mine-1']);
    expect(
      ids(
        buildThreadView(threads, {
          filter: 'reviewer',
          me: 'budi',
          reviewer: 'sari',
          blockOrder: BLOCK_ORDER,
        }),
      ),
    ).toEqual(['theirs-1']);
    expect(
      ids(buildThreadView(threads, { filter: 'reviewer', me: 'budi', blockOrder: BLOCK_ORDER })),
    ).toEqual([]);
  });

  it('shows only outdated threads with the outdated filter', () => {
    const threads = [
      thread({ id: 'current', outdated: false }),
      thread({ id: 'stale', outdated: true }),
    ];

    expect(
      ids(buildThreadView(threads, { filter: 'outdated', me: 'budi', blockOrder: BLOCK_ORDER })),
    ).toEqual(['stale']);
  });
});
