// @vitest-environment jsdom
/**
 * ReviewPanel tests: windowed rendering of large thread lists, filter chips
 * and the progress line.
 */
import type { Thread, ThreadKind, ThreadState } from '@opendraft/review';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { ReviewPanel } from './ReviewPanel';
import type { ViewThread } from './thread-view';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Manuscript block order used by fixtures. */
const BLOCK_ORDER = ['blocks/_intro.qmd', 'blocks/_middle.qmd', 'blocks/_end.qmd'];

/** Reported row height of the panel fixtures. */
const ROW_HEIGHT = 96;

/** Reported viewport height of the panel fixtures. */
const VIEWPORT_HEIGHT = 600;

/** Fields a fixture may override. */
interface ThreadSpec {
  id: string;
  author?: string;
  kind?: ThreadKind;
  file?: string;
  start?: number;
  state?: ThreadState;
  comment?: string;
  replace?: string;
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
  if (spec.comment !== undefined) result.comment = spec.comment;
  if (spec.replace !== undefined) result.replace = spec.replace;
  return result;
}

/** Build `count` open threads spread over the three blocks. */
function manyThreads(count: number): ViewThread[] {
  return Array.from({ length: count }, (_, index) =>
    thread({
      id: `t-${index}`,
      file: BLOCK_ORDER[index % BLOCK_ORDER.length]!,
      start: index,
    }),
  );
}

/** Render the panel with deterministic sizes and return its scroll container. */
function renderPanel(threads: readonly ViewThread[]) {
  const view = render(
    <ReviewPanel
      threads={threads}
      me="budi"
      canPush
      blockOrder={BLOCK_ORDER}
      rowHeight={ROW_HEIGHT}
      viewportHeight={VIEWPORT_HEIGHT}
    />,
  );
  const scroller = screen.getByTestId('review-list');
  return { ...view, scroller };
}

/** Set the scroll offset of the container (jsdom has no layout) and notify React. */
function scrollTo(scroller: HTMLElement, top: number): void {
  Object.defineProperty(scroller, 'scrollTop', { configurable: true, value: top });
  fireEvent.scroll(scroller);
}

/** Ids of the rendered thread rows. */
function renderedIds(): string[] {
  return [...document.querySelectorAll('[data-testid="thread-row"]')].map(
    (row) => row.getAttribute('data-thread-id') ?? '',
  );
}

describe('ReviewPanel windowing', () => {
  it('renders fewer than 60 rows for 300 threads and later rows after scrolling', () => {
    const { scroller } = renderPanel(manyThreads(300));

    const first = renderedIds();
    expect(first.length).toBeLessThan(60);
    expect(first).toContain('t-0');
    expect(first).not.toContain('t-299');

    scrollTo(scroller, 300 * ROW_HEIGHT);

    const later = renderedIds();
    expect(later.length).toBeLessThan(60);
    expect(later).toContain('t-299');
    expect(later).not.toContain('t-0');
  });
});

describe('ReviewPanel filters', () => {
  it('lists only the threads of the pressed filter chip', () => {
    const threads: ViewThread[] = [
      thread({ id: 'comment-1', kind: 'comment' }),
      thread({ id: 'comment-2', kind: 'comment' }),
      thread({ id: 'suggestion-1', kind: 'suggestion', file: BLOCK_ORDER[0], start: 4 }),
    ];
    renderPanel(threads);

    expect(renderedIds().sort()).toEqual(['comment-1', 'comment-2', 'suggestion-1']);

    fireEvent.click(screen.getByRole('button', { name: 'Suggestions' }));
    expect(renderedIds()).toEqual(['suggestion-1']);

    fireEvent.click(screen.getByRole('button', { name: 'Comments' }));
    expect(renderedIds().sort()).toEqual(['comment-1', 'comment-2']);
  });
});

describe('ReviewPanel search', () => {
  it('narrows the list to matching threads within the active filter chip', () => {
    const threads: ViewThread[] = [
      thread({ id: 'comment-1', kind: 'comment', comment: 'Fix the typo' }),
      thread({ id: 'comment-2', kind: 'comment', comment: 'Great intro' }),
      thread({ id: 'suggestion-1', kind: 'suggestion', file: BLOCK_ORDER[0], start: 4, replace: 'Fix the typo' }),
    ];
    renderPanel(threads);
    const search = screen.getByRole('searchbox', { name: 'Search comments and suggestions' });

    fireEvent.change(search, { target: { value: 'TYPO' } });
    expect(renderedIds().sort()).toEqual(['comment-1', 'suggestion-1']);

    fireEvent.click(screen.getByRole('button', { name: 'Comments' }));
    expect(renderedIds()).toEqual(['comment-1']);

    fireEvent.change(search, { target: { value: 'great' } });
    expect(renderedIds()).toEqual(['comment-2']);
  });
});

describe('ReviewPanel focus', () => {
  it('renders the row of a deeply focused thread with aria-current', () => {
    render(
      <ReviewPanel
        threads={manyThreads(300)}
        me="budi"
        canPush
        blockOrder={BLOCK_ORDER}
        focusedThreadId="t-299"
        rowHeight={ROW_HEIGHT}
        viewportHeight={VIEWPORT_HEIGHT}
      />,
    );

    expect(renderedIds()).toContain('t-299');
    const row = document.querySelector('[data-thread-id="t-299"]');
    expect(row).toHaveAttribute('aria-current', 'true');
  });
});

describe('ReviewPanel selection', () => {
  it('calls onSelect with the thread id when its card is clicked', () => {
    const selected: string[] = [];
    render(
      <ReviewPanel
        threads={manyThreads(3)}
        me="budi"
        canPush
        blockOrder={BLOCK_ORDER}
        focusedThreadId="t-0"
        onSelect={(threadId) => selected.push(threadId)}
        rowHeight={ROW_HEIGHT}
        viewportHeight={VIEWPORT_HEIGHT}
      />,
    );

    fireEvent.click(screen.getByTestId('thread-card'));
    expect(selected).toEqual(['t-0']);
  });
});

describe('ReviewPanel progress', () => {
  it('shows the open and total thread counts', () => {
    const threads: Thread[] = Array.from({ length: 142 }, (_, index) =>
      thread({ id: `p-${index}`, state: index < 37 ? 'open' : 'resolved' }),
    );
    renderPanel(threads);

    expect(screen.getByTestId('review-progress')).toHaveTextContent('37 of 142 open');
  });
});
