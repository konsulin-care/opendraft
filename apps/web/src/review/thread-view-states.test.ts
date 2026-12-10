/**
 * Thread view state tests: closed lifecycle states and retracted threads.
 */
import type { ThreadKind, ThreadState } from '@opendraft/review';
import { describe, expect, it } from 'vitest';

import { DEFAULT_FILTER, threadMatchesFilter } from './thread-filter';
import { buildThreadView, countCurrentOpen } from './thread-view';
import type { ViewThread } from './thread-view';

/** Filter context used by match predicates. */
const CTX = { me: 'budi', rounds: [] as const };

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Manuscript block order used by fixtures. */
const BLOCK_ORDER = ['blocks/_intro.qmd', 'blocks/_middle.qmd'];

/** Fields a fixture may override. */
interface ThreadSpec {
  id: string;
  kind?: ThreadKind;
  state?: ThreadState;
  retracted?: boolean;
}

/** Build a view thread with defaults for the fields a test does not care about. */
function thread(spec: ThreadSpec): ViewThread {
  const result: ViewThread = {
    id: spec.id,
    author: 'budi',
    kind: spec.kind ?? 'comment',
    base: BASE,
    at: '2026-11-27T10:00:00Z',
    state: spec.state ?? 'open',
    replies: [],
  };
  if (spec.retracted !== undefined) result.retracted = spec.retracted;
  return result;
}

/** Read the thread ids of a view flattened group by group. */
function ids(view: { groups: { threads: ViewThread[] }[] }): string[] {
  return view.groups.flatMap((group) => group.threads.map((entry) => entry.id));
}

describe('buildThreadView lifecycle states', () => {
  it('treats withdrawn and addressed suggestions as closed', () => {
    const threads = [
      thread({ id: 'open-1', kind: 'suggestion' }),
      thread({ id: 'withdrawn-1', kind: 'suggestion', state: 'withdrawn' }),
      thread({ id: 'addressed-1', kind: 'suggestion', state: 'addressed' }),
    ];

    expect(ids(buildThreadView(threads, { me: 'budi', blockOrder: BLOCK_ORDER }))).toEqual([
      'open-1',
    ]);
    expect(
      ids(
        buildThreadView(threads, {
          match: (entry) =>
            threadMatchesFilter(entry, { ...DEFAULT_FILTER, status: ['resolved'] }, CTX),
          me: 'budi',
          blockOrder: BLOCK_ORDER,
        }),
      ),
    ).toEqual(['addressed-1', 'withdrawn-1']);
  });
});

describe('retracted threads', () => {
  it('leaves retracted threads out of buildThreadView groups and counts', () => {
    const threads = [
      thread({ id: 'open-1' }),
      thread({ id: 'retracted-1', retracted: true }),
      thread({ id: 'retracted-2', state: 'resolved', retracted: true }),
    ];

    const view = buildThreadView(threads, { me: 'budi', blockOrder: BLOCK_ORDER });

    expect(ids(view)).toEqual(['open-1']);
    expect(view.counts).toEqual({ open: 1, total: 1 });
  });

  it('leaves retracted threads out of countCurrentOpen', () => {
    const threads = [
      thread({ id: 'open-1' }),
      thread({ id: 'retracted-1', retracted: true }),
      thread({ id: 'not-retracted', retracted: false }),
    ];

    expect(countCurrentOpen(threads)).toBe(2);
  });
});
