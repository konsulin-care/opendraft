import type { Thread, ThreadKind } from '@opendraft/review';
import { describe, expect, it } from 'vitest';

import { buildThreadView } from './thread-view';
import type { ViewThread } from './thread-view';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Manuscript block order used by fixtures. */
const BLOCK_ORDER = ['blocks/_intro.qmd'];

/** Fields a fixture may override. */
interface ThreadSpec {
  id: string;
  author?: string;
  kind?: ThreadKind;
  comment?: string;
  replies?: Thread['replies'];
}

/** Build a view thread with defaults for the fields a test does not care about. */
function thread(spec: ThreadSpec): ViewThread {
  const result: ViewThread = {
    id: spec.id,
    author: spec.author ?? 'budi',
    kind: spec.kind ?? 'comment',
    base: BASE,
    at: '2026-11-27T10:00:00Z',
    state: 'open',
    replies: spec.replies ?? [],
  };
  if (spec.comment !== undefined) result.comment = spec.comment;
  return result;
}

/** Read the thread ids of a view flattened group by group. */
function ids(view: { groups: { threads: Thread[] }[] }): string[] {
  return view.groups.flatMap((group) => group.threads.map((entry) => entry.id));
}

describe('buildThreadView mentions filter', () => {
  it('keeps only threads whose comment mentions the viewer', () => {
    const threads = [
      thread({ id: 'mentions-me', comment: 'Could you check this, @budi?' }),
      thread({ id: 'mentions-other', comment: 'Ping @sari about this' }),
      thread({ id: 'plain', comment: 'No mention here' }),
    ];

    const view = buildThreadView(threads, {
      filter: 'mentions',
      me: 'budi',
      blockOrder: BLOCK_ORDER,
    });

    expect(ids(view)).toEqual(['mentions-me']);
  });

  it('keeps a thread when a reply mentions the viewer', () => {
    const threads = [
      thread({
        id: 'reply-mention',
        comment: 'General remark',
        replies: [
          { author: 'sari', comment: 'FYI @budi', at: '2026-11-28T09:00:00Z', applied: false },
        ],
      }),
    ];

    const view = buildThreadView(threads, {
      filter: 'mentions',
      me: 'budi',
      blockOrder: BLOCK_ORDER,
    });

    expect(ids(view)).toEqual(['reply-mention']);
  });

  it('matches mentions regardless of case', () => {
    const threads = [thread({ id: 'upper', comment: 'Thanks @Budi' })];

    const view = buildThreadView(threads, {
      filter: 'mentions',
      me: 'budi',
      blockOrder: BLOCK_ORDER,
    });

    expect(ids(view)).toEqual(['upper']);
  });
});
