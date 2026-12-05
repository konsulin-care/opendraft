// @vitest-environment jsdom
/** ReviewPanel tests: virtualized rendering, measured heights, filters, search. */
import type { Thread, ThreadKind, ThreadState } from '@opendraft/review';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ReviewPanel } from './ReviewPanel';
import type { ViewThread } from './thread-view';
const BASE = 'a'.repeat(40);
const BLOCK_ORDER = ['blocks/_intro.qmd', 'blocks/_middle.qmd', 'blocks/_end.qmd'];
const VIEWPORT_HEIGHT = 600;
const CARD_HEIGHT = 200;
const COMPACT_HEIGHT = 44;
const HEADER_HEIGHT = 32;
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
function thread(spec: ThreadSpec): ViewThread {
  const result: ViewThread = {
    id: spec.id, author: spec.author ?? 'budi', kind: spec.kind ?? 'comment', base: BASE,
    at: '2026-11-27T10:00:00Z', state: spec.state ?? 'open', replies: [],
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
function manyThreads(count: number): ViewThread[] {
  return Array.from({ length: count }, (_, index) =>
    thread({ id: `t-${index}`, file: BLOCK_ORDER[index % BLOCK_ORDER.length]!, start: index }),
  );
}
function measuredHeight(element: HTMLElement): number {
  const testId =
    element.getAttribute('data-testid') ??
    element.querySelector('[data-testid]')?.getAttribute('data-testid') ??
    '';
  switch (testId) {
    case 'thread-group-header':
      return HEADER_HEIGHT;
    case 'thread-row':
      return element.querySelector('[data-testid="thread-card"]') !== null
        ? CARD_HEIGHT
        : COMPACT_HEIGHT;
    case 'thread-card':
      return CARD_HEIGHT;
    case 'thread-compact':
      return COMPACT_HEIGHT;
    default:
      return 0;
  }
}
type PropName = 'getBoundingClientRect' | 'offsetHeight' | 'clientHeight' | 'scrollHeight' | 'scrollTo';
const PROPS: PropName[] = ['getBoundingClientRect', 'offsetHeight', 'clientHeight', 'scrollHeight', 'scrollTo']; // all stubbed props
const ORIGINAL = new Map(PROPS.map((name) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)]));
function defineProp(name: PropName, descriptor: PropertyDescriptor): void {
  Object.defineProperty(HTMLElement.prototype, name, { configurable: true, ...descriptor });
}
function stubMeasurements(): void {
  defineProp('offsetHeight', { get(this: HTMLElement) { return measuredHeight(this); } });
  defineProp('clientHeight', {
    get(this: HTMLElement) {
      return this.getAttribute('data-testid') === 'review-list' ? VIEWPORT_HEIGHT : 0;
    },
  });
  defineProp('getBoundingClientRect', {
    value(this: HTMLElement): DOMRect {
      const height = measuredHeight(this);
      return { width: 320, height, top: 0, left: 0, right: 320, bottom: height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    },
  });
  defineProp('scrollHeight', {
    get(this: HTMLElement) {
      if (this.getAttribute('data-testid') !== 'review-list') return 0;
      const sizer = this.firstElementChild as HTMLElement | null;
      return Number.parseInt(sizer?.style.height ?? '0', 10);
    },
  });
  defineProp('scrollTo', {
    value(this: HTMLElement, options?: ScrollToOptions | number): void {
      if (typeof options === 'object' && options !== null && options.top !== undefined) {
        this.scrollTop = options.top;
      }
      this.dispatchEvent(new Event('scroll'));
    },
  });
}
function restoreMeasurements(): void {
  for (const [name, descriptor] of ORIGINAL) {
    if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
  }
}
beforeEach(stubMeasurements);
afterEach(restoreMeasurements);
function renderPanel(threads: readonly ViewThread[]) {
  const view = render(
    <ReviewPanel
      threads={threads}
      me="budi"
      canPush
      blockOrder={BLOCK_ORDER}
      viewportHeight={VIEWPORT_HEIGHT}
    />,
  );
  return { ...view, scroller: screen.getByTestId('review-list') };
}
function scrollTo(scroller: HTMLElement, top: number): void {
  Object.defineProperty(scroller, 'scrollTop', { configurable: true, value: top });
  fireEvent.scroll(scroller);
}
function renderedIds(): string[] {
  return [...document.querySelectorAll('[data-testid="thread-row"]')].map(
    (row) => row.getAttribute('data-thread-id') ?? '',
  );
}
function translateY(element: HTMLElement): number {
  const match = /translateY\((-?[\d.]+)px\)/.exec(element.style.transform);
  return match === null ? Number.NaN : Number(match[1]);
}
describe('ReviewPanel windowing', () => {
  it('renders fewer than 60 rows for 300 threads and later rows after scrolling', () => {
    const { scroller } = renderPanel(manyThreads(300));
    const first = renderedIds();
    expect(first.length).toBeLessThan(60);
    expect(first).toContain('t-0');
    expect(first).not.toContain('t-299');
    scrollTo(scroller, 300 * COMPACT_HEIGHT + 3 * HEADER_HEIGHT - VIEWPORT_HEIGHT);
    const later = renderedIds();
    expect(later.length).toBeLessThan(60);
    expect(later).toContain('t-299');
    expect(later).not.toContain('t-0');
  });
  it('positions a compact row below a measured focused card', async () => {
    render(
      <ReviewPanel
        threads={[
          thread({ id: 'focused', file: BLOCK_ORDER[0], start: 0 }),
          thread({ id: 'next', file: BLOCK_ORDER[0], start: 1 }),
        ]}
        me="budi"
        canPush
        blockOrder={BLOCK_ORDER}
        focusedThreadId="focused"
        viewportHeight={VIEWPORT_HEIGHT}
      />,
    );
    const card = document.querySelector('[data-thread-id="focused"]')?.parentElement as HTMLElement;
    const compact = document.querySelector('[data-thread-id="next"]')?.parentElement as HTMLElement;
    expect(card).not.toBeNull(); expect(compact).not.toBeNull();
    await waitFor(() => expect(translateY(compact) - translateY(card)).toBe(CARD_HEIGHT));
  });
});
describe('ReviewPanel compact rows', () => {
  it('shows the summarizeThread text of compact thread rows', () => {
    renderPanel([
      thread({ id: 'insert', kind: 'suggestion', file: BLOCK_ORDER[0], start: 0, replace: 'y' }),
      thread({ id: 'delete', kind: 'suggestion', file: BLOCK_ORDER[1], start: 1, comment: '' }),
      thread({ id: 'comment', file: BLOCK_ORDER[2], start: 2, comment: 'Fix the typo' }),
    ]);
    const insert = document.querySelector('[data-thread-id="insert"]');
    expect(insert).toHaveTextContent('Insert "y"');
    expect(document.querySelector('[data-thread-id="comment"]')).toHaveTextContent('Fix the typo');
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
  it('renders the row of a deeply focused thread with aria-current', async () => {
    render(
      <ReviewPanel
        threads={manyThreads(300)}
        me="budi"
        canPush
        blockOrder={BLOCK_ORDER}
        focusedThreadId="t-299"
        viewportHeight={VIEWPORT_HEIGHT}
      />,
    );
    await waitFor(() => expect(renderedIds()).toContain('t-299'));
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
        viewportHeight={VIEWPORT_HEIGHT}
      />,
    );
    fireEvent.click(screen.getByTestId('thread-card'));
    expect(selected).toEqual(['t-0']);
  });
});
describe('ReviewPanel layout', () => {
  it('makes the review list the only scroller without inline height or border', () => {
    const { scroller } = renderPanel([thread({ id: 'layout', file: BLOCK_ORDER[0], start: 0 })]);
    expect(scroller.style.height).toBe('');
    expect(scroller).toHaveClass('flex-1', 'min-h-0', 'overflow-y-auto');
    expect(scroller.className).not.toMatch(/\bborder(-|\b)/);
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
describe('ReviewPanel group collapse', () => {
  const grouped: ViewThread[] = [
    thread({ id: 'intro-1', file: BLOCK_ORDER[0], start: 0 }),
    thread({ id: 'intro-2', file: BLOCK_ORDER[0], start: 1 }),
    thread({ id: 'middle-1', file: BLOCK_ORDER[1], start: 2 }),
  ];
  it('renders collapsible headers with the stripped label and open count', () => {
    renderPanel(grouped); const headers = screen.getAllByTestId('thread-group-header');
    expect(headers[0]).toHaveAttribute('aria-expanded', 'true');
    expect(headers[0]).toHaveTextContent('intro');
    expect(headers[0]).toHaveTextContent('2');
    expect(headers[1]).toHaveTextContent('middle');
    fireEvent.click(headers[0]!);
    expect(headers[0]).toHaveAttribute('aria-expanded', 'false');
    expect(renderedIds()).toEqual(['middle-1']);
    fireEvent.click(headers[0]!);
    expect(headers[0]).toHaveAttribute('aria-expanded', 'true');
    expect(renderedIds().sort()).toEqual(['intro-1', 'intro-2', 'middle-1']);
  });
  it('keeps the progress counts unchanged when a group collapses', () => {
    renderPanel(grouped); const progress = screen.getByTestId('review-progress').textContent;
    fireEvent.click(screen.getAllByTestId('thread-group-header')[0]!);
    expect(screen.getByTestId('review-progress').textContent).toBe(progress);
  });
  it('moves keyboard focus past the threads of a collapsed group', () => {
    renderPanel([
      thread({ id: 'intro-1', file: BLOCK_ORDER[0], start: 0 }),
      thread({ id: 'intro-2', file: BLOCK_ORDER[0], start: 1 }),
      thread({ id: 'middle-1', file: BLOCK_ORDER[1], start: 2 }),
      thread({ id: 'end-1', file: BLOCK_ORDER[2], start: 3 }),
    ]);
    fireEvent.click(document.querySelector('[data-thread-id="intro-2"] [data-testid="thread-compact"]')!);
    expect(document.querySelector('[data-thread-id="intro-2"]')).toHaveAttribute('aria-current', 'true');
    const middle = screen.getAllByTestId('thread-group-header')[1]!;
    fireEvent.click(middle);
    const scroller = screen.getByTestId('review-list'); fireEvent.keyDown(scroller, { key: 'j' });
    expect(document.querySelector('[data-thread-id="end-1"]')).toHaveAttribute('aria-current', 'true');
    expect(document.querySelector('[data-thread-id="middle-1"]')).toBeNull();
  });
});
