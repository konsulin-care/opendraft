// @vitest-environment jsdom
/** ReviewPanel tests: virtualized rendering, filters, search and collapse sync. */
import type { ComponentProps } from 'react';
import type { ReviewDecision, Thread } from '@opendraft/review';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import { registerBlockFiles, resetCollapseStore, useCollapseState } from '../block-editor/use-collapse-state';
import { ReviewSidebar } from '../components/ReviewSidebar';
import { createMemoryDraftStorage } from './draft-store';
import { ReviewPanel } from './ReviewPanel';
import { ThreadCard } from './ThreadCard';
import { DEFAULT_FILTER } from './thread-filter';
import { ReviewProvider, useReviewContext } from './review-context';
import { openReviewSidebar, resetReviewSidebar } from './review-sidebar-store';
import type { ViewThread } from './thread-view';

vi.mock('./ThreadCard', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./ThreadCard')>();
  return { ...actual, ThreadCard: vi.fn(actual.ThreadCard) };
});

const BASE = 'a'.repeat(40), BLOCK_ORDER = ['blocks/_intro.qmd', 'blocks/_middle.qmd', 'blocks/_end.qmd'];
const VIEWPORT_HEIGHT = 600, CARD_HEIGHT = 200, COMPACT_HEIGHT = 64, HEADER_HEIGHT = 32;
const REVIEWER = { login: 'octocat', id: 583231, name: 'The Octocat' };
function thread(spec: Partial<ViewThread> & { id: string; start?: number }): ViewThread {
  const { start, ...rest } = spec;
  const result: ViewThread = { author: 'budi', kind: 'comment', base: BASE, at: '2026-11-27T10:00:00Z', state: 'open', replies: [], ...rest };
  if (start !== undefined) { result.start = start; result.end = start + 1; } return result;
}
function manyThreads(count: number): ViewThread[] { return Array.from({ length: count }, (_, index) => thread({ id: `t-${index}`, file: BLOCK_ORDER[index % BLOCK_ORDER.length]!, start: index })); }
function measuredHeight(element: HTMLElement): number {
  const id = element.getAttribute('data-testid') ?? element.querySelector('[data-testid]')?.getAttribute('data-testid') ?? '';
  const known: Record<string, number> = { 'thread-group-header': HEADER_HEIGHT, 'thread-card': CARD_HEIGHT, 'thread-compact': COMPACT_HEIGHT };
  return id === 'thread-row' ? (element.querySelector('[data-testid="thread-card"]') !== null ? CARD_HEIGHT : COMPACT_HEIGHT) : known[id] ?? 0;
}
type PropName = 'getBoundingClientRect' | 'offsetHeight' | 'clientHeight' | 'scrollHeight' | 'scrollTo';
const PROPS: PropName[] = ['getBoundingClientRect', 'offsetHeight', 'clientHeight', 'scrollHeight', 'scrollTo'];
const ORIGINAL = new Map(PROPS.map((name) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)]));
function defineProp(name: PropName, descriptor: PropertyDescriptor): void { Object.defineProperty(HTMLElement.prototype, name, { configurable: true, ...descriptor }); }
function stubMeasurements(): void {
  defineProp('offsetHeight', { get(this: HTMLElement) { return measuredHeight(this); } });
  defineProp('clientHeight', { get(this: HTMLElement) { return this.getAttribute('data-testid') === 'review-list' ? VIEWPORT_HEIGHT : 0; } });
  defineProp('getBoundingClientRect', { value(this: HTMLElement): DOMRect { const height = measuredHeight(this); return { width: 320, height, top: 0, left: 0, right: 320, bottom: height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect; } });
  defineProp('scrollHeight', { get(this: HTMLElement) { if (this.getAttribute('data-testid') !== 'review-list') return 0; return Number.parseInt((this.firstElementChild as HTMLElement | null)?.style.height ?? '0', 10); } });
  defineProp('scrollTo', { value(this: HTMLElement, options?: ScrollToOptions | number): void { if (typeof options === 'object' && options?.top !== undefined) this.scrollTop = options.top; this.dispatchEvent(new Event('scroll')); } });
}
function restoreMeasurements(): void {
  for (const [name, descriptor] of ORIGINAL) if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
}
beforeEach(stubMeasurements); afterEach(restoreMeasurements);
type PanelExtra = Partial<ComponentProps<typeof ReviewPanel>>;
function renderPanel(threads: readonly ViewThread[], extra: PanelExtra = {}) {
  const view = render(<ReviewPanel threads={threads} me="budi" canPush blockOrder={BLOCK_ORDER} viewportHeight={VIEWPORT_HEIGHT} {...extra} />);
  return { ...view, scroller: screen.getByTestId('review-list') };
}
const ReviewLoadingProbe = () => (<span data-testid="review-panel-loading">{String(useReviewContext().loading)}</span>);
/** Render the panel inside a review provider so the round bar gets its context. */
async function renderPanelInProvider(readOnly: boolean): Promise<void> {
  const workspace = new MemoryWorkspace();
  render(
    <ReviewProvider workspace={workspace} manuscriptDir="manuscripts/panel" login="budi" canPush storage={createMemoryDraftStorage()} readOnly={readOnly}>
      <ReviewLoadingProbe /><ReviewPanel threads={GROUPED} me="budi" canPush blockOrder={BLOCK_ORDER} viewportHeight={VIEWPORT_HEIGHT} />
    </ReviewProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('review-panel-loading')).toHaveTextContent('false'));
}
function scrollTo(scroller: HTMLElement, top: number): void {
  Object.defineProperty(scroller, 'scrollTop', { configurable: true, value: top });
  fireEvent.scroll(scroller);
}
function renderedIds(): string[] { return [...document.querySelectorAll('[data-testid="thread-row"]')].map((row) => row.getAttribute('data-thread-id') ?? ''); }
function translateY(element: HTMLElement): number {
  const match = /translateY\((-?[\d.]+)px\)/.exec(element.style.transform);
  return match === null ? Number.NaN : Number(match[1]);
}
async function renderReadOnlyPanel(onDecide: (threadId: string, decision: ReviewDecision) => void): Promise<ReturnType<typeof render>> {
  const workspace = new MemoryWorkspace();
  return render(
    <ReviewProvider workspace={workspace} manuscriptDir="manuscripts/panel-readonly" login="budi" canPush storage={createMemoryDraftStorage()} readOnly>
      <ReviewPanel threads={GROUPED} me="budi" canPush blockOrder={BLOCK_ORDER} focusedThreadId="intro-1" onDecide={onDecide} viewportHeight={VIEWPORT_HEIGHT} />
    </ReviewProvider>,
  );
}
describe('ReviewPanel read-only decisions', () => {
  it('stages no decision when a, r or e is pressed in a read-only context', async () => {
    const onDecide = vi.fn();
    const { getByTestId } = await renderReadOnlyPanel(onDecide);
    const scroller = getByTestId('review-list');
    for (const key of ['a', 'r', 'e']) fireEvent.keyDown(scroller, { key }); expect(onDecide).not.toHaveBeenCalled();
  });
  it('passes no decision handler to the thread list in a read-only context', async () => {
    vi.mocked(ThreadCard).mockClear(); await renderReadOnlyPanel(vi.fn());
    await waitFor(() => expect(vi.mocked(ThreadCard)).toHaveBeenCalled());
    for (const [props] of vi.mocked(ThreadCard).mock.calls) expect(props.onDecide).toBeUndefined();
  });
});
describe('ReviewPanel round bar', () => {
  it('renders no round bar for an editor without a staged transcription source', async () => {
    await renderPanelInProvider(false); expect(screen.queryByTestId('round-bar')).toBeNull();
  });
  it('hides the round bar on a read-only surface', async () => {
    await renderPanelInProvider(true); expect(screen.queryByTestId('round-bar')).toBeNull();
  });
});
describe('ReviewPanel windowing', () => {
  it('renders fewer than 60 rows for 300 threads and later rows after scrolling', () => {
    const { scroller } = renderPanel(manyThreads(300));
    const first = renderedIds();
    expect(first.length).toBeLessThan(60); expect(first).toContain('t-0'); expect(first).not.toContain('t-299');
    scrollTo(scroller, 300 * COMPACT_HEIGHT + 3 * HEADER_HEIGHT - VIEWPORT_HEIGHT);
    const later = renderedIds();
    expect(later.length).toBeLessThan(60); expect(later).toContain('t-299'); expect(later).not.toContain('t-0');
  });
  it('positions a compact row below a measured focused card', async () => {
    renderPanel([thread({ id: 'focused', file: BLOCK_ORDER[0], start: 0 }), thread({ id: 'next', file: BLOCK_ORDER[0], start: 1 })], { focusedThreadId: 'focused' });
    const card = document.querySelector('[data-thread-id="focused"]')?.parentElement as HTMLElement;
    const compact = document.querySelector('[data-thread-id="next"]')?.parentElement as HTMLElement;
    expect(card).not.toBeNull(); expect(compact).not.toBeNull();
    await waitFor(() => expect(translateY(compact) - translateY(card)).toBe(CARD_HEIGHT));
  });
});
describe('ReviewPanel rows, filters and search', () => {
  it('shows the summarizeThread text of compact thread rows', () => {
    renderPanel([thread({ id: 'insert', kind: 'suggestion', file: BLOCK_ORDER[0], start: 0, replace: 'y' }), thread({ id: 'delete', kind: 'suggestion', file: BLOCK_ORDER[1], start: 1, comment: '' }), thread({ id: 'comment', file: BLOCK_ORDER[2], start: 2, comment: 'Fix the typo' })]);
    expect(document.querySelector('[data-thread-id="insert"]')).toHaveTextContent('Insert "y"');
    expect(document.querySelector('[data-thread-id="comment"]')).toHaveTextContent('Fix the typo');
  });
  it('lists only the threads selected in the filter popover', () => {
    renderPanel([thread({ id: 'comment-1', kind: 'comment' }), thread({ id: 'comment-2', kind: 'comment' }), thread({ id: 'suggestion-1', kind: 'suggestion', file: BLOCK_ORDER[0], start: 4 })]);
    expect(renderedIds().sort()).toEqual(['comment-1', 'comment-2', 'suggestion-1']);
    fireEvent.click(screen.getByTestId('filter-button'));
    fireEvent.click(screen.getByTestId('filter-kind-suggestion'));
    expect(renderedIds()).toEqual(['suggestion-1']);
    fireEvent.click(screen.getByTestId('filter-kind-suggestion'));
    expect(renderedIds().sort()).toEqual(['comment-1', 'comment-2', 'suggestion-1']);
  });
  it('narrows the list to matching threads within the active filter set', () => {
    renderPanel([thread({ id: 'comment-1', kind: 'comment', comment: 'Fix the typo' }), thread({ id: 'comment-2', kind: 'comment', comment: 'Great intro' }), thread({ id: 'suggestion-1', kind: 'suggestion', file: BLOCK_ORDER[0], start: 4, replace: 'Fix the typo' })]);
    const search = screen.getByRole('searchbox', { name: 'Search comments and suggestions' });
    fireEvent.change(search, { target: { value: 'TYPO' } }); expect(renderedIds().sort()).toEqual(['comment-1', 'suggestion-1']);
    fireEvent.click(screen.getByTestId('filter-button'));
    fireEvent.click(screen.getByTestId('filter-kind-comment'));
    expect(renderedIds()).toEqual(['comment-1']);
    fireEvent.change(search, { target: { value: 'great' } }); expect(renderedIds()).toEqual(['comment-2']);
  });
});
describe('ReviewPanel compact row identity', () => {
  it('shows the reviewer avatar and display name instead of the login and state badge', () => {
    renderPanel([thread({ id: 'own', author: 'octocat', file: BLOCK_ORDER[0], start: 0, comment: 'Fix the typo' })], { reviewer: REVIEWER });
    const row = document.querySelector('[data-thread-id="own"]') as HTMLElement;
    expect(row).not.toBeNull();
    expect(within(row).getByText('The Octocat')).toBeInTheDocument();
    expect(within(row).getByRole('img', { name: 'The Octocat' })).toHaveAttribute('src', 'https://avatars.githubusercontent.com/u/583231?s=24');
    expect(row).not.toHaveTextContent('octocat'); expect(row).not.toHaveTextContent('open');
    expect(within(row).getByText('Fix the typo')).toBeInTheDocument();
  });
  it('shows the login and login-derived image of another author', () => {
    renderPanel([thread({ id: 'other', author: 'sari', file: BLOCK_ORDER[0], start: 0 })], { reviewer: REVIEWER });
    const row = document.querySelector('[data-thread-id="other"]') as HTMLElement;
    expect(within(row).getByText('sari')).toBeInTheDocument();
    expect(within(row).getByRole('img', { name: 'sari' })).toHaveAttribute('src', 'https://github.com/sari.png?size=24');
  });
});
describe('ReviewPanel compact row state styling', () => {
  it('uses the amber stripe and charcoal text for an open row', () => {
    renderPanel([thread({ id: 'open', file: BLOCK_ORDER[0], start: 0, comment: 'Still open' })]);
    const row = document.querySelector('[data-thread-id="open"]') as HTMLElement;
    const compact = within(row).getByTestId('thread-compact');
    expect(compact.className).toMatch(/border-l-amber-500/);
    expect(within(row).getByTestId('thread-author').className).toMatch(/text-gray-900/);
    expect(compact.className).not.toMatch(/opacity-60/);
  });
  it('dims closed rows with lighter text and the state stripe', () => {
    renderPanel([thread({ id: 'rejected', state: 'rejected', file: BLOCK_ORDER[0], start: 0 }), thread({ id: 'accepted', state: 'accepted', file: BLOCK_ORDER[1], start: 1 }), thread({ id: 'resolved', state: 'resolved', file: BLOCK_ORDER[2], start: 2 })], { filter: { ...DEFAULT_FILTER, status: [] } });
    const expected: Record<string, string> = { rejected: 'border-l-red-600', accepted: 'border-l-green-600', resolved: 'border-l-gray-400' };
    for (const [id, stripe] of Object.entries(expected)) {
      const row = document.querySelector(`[data-thread-id="${id}"]`) as HTMLElement;
      const compact = within(row).getByTestId('thread-compact');
      expect(compact.className).toContain(stripe);
      expect(compact.className).toMatch(/opacity-60/);
      expect(within(row).getByTestId('thread-author').className).toMatch(/text-gray-400/);
    }
  });
});
describe('ReviewPanel focus and selection', () => {
  it('renders the row of a deeply focused thread with aria-current', async () => {
    renderPanel(manyThreads(300), { focusedThreadId: 't-299' });
    await waitFor(() => expect(renderedIds()).toContain('t-299'));
    expect(document.querySelector('[data-thread-id="t-299"]')).toHaveAttribute('aria-current', 'true');
  });
  it('calls onSelect with the thread id when its card is clicked', () => {
    const selected: string[] = [];
    renderPanel(manyThreads(3), { focusedThreadId: 't-0', onSelect: (id) => selected.push(id) });
    fireEvent.click(screen.getByTestId('thread-card'));
    expect(selected).toEqual(['t-0']);
  });
});
describe('ReviewPanel layout and progress', () => {
  it('makes the review list the only scroller without inline height or border', () => {
    const { scroller } = renderPanel([thread({ id: 'layout', file: BLOCK_ORDER[0], start: 0 })]);
    expect(scroller.style.height).toBe('');
    expect(scroller).toHaveClass('flex-1', 'min-h-0', 'overflow-y-auto');
    expect(scroller.className).not.toMatch(/\bborder(-|\b)/);
  });
  it('shows the open and total thread counts', () => {
    const threads: Thread[] = Array.from({ length: 142 }, (_, index) => thread({ id: `p-${index}`, state: index < 37 ? 'open' : 'resolved' }));
    renderPanel(threads);
    expect(screen.getByTestId('review-progress')).toHaveTextContent('37 of 142 open');
  });
});
const GROUPED: ViewThread[] = [thread({ id: 'intro-1', file: BLOCK_ORDER[0], start: 0 }), thread({ id: 'intro-2', file: BLOCK_ORDER[0], start: 1 }), thread({ id: 'middle-1', file: BLOCK_ORDER[1], start: 2 })];
describe('ReviewPanel group collapse', () => {
  it('renders collapsible headers with the stripped label and open count', () => {
    renderPanel(GROUPED); const headers = screen.getAllByTestId('thread-group-header');
    expect(headers[0]).toHaveAttribute('aria-expanded', 'true');
    expect(headers[0]).toHaveTextContent('intro'); expect(headers[0]).toHaveTextContent('2'); expect(headers[1]).toHaveTextContent('middle');
    fireEvent.click(headers[0]!);
    expect(headers[0]).toHaveAttribute('aria-expanded', 'false');
    expect(renderedIds()).toEqual(['middle-1']);
    fireEvent.click(headers[0]!);
    expect(headers[0]).toHaveAttribute('aria-expanded', 'true');
    expect(renderedIds().sort()).toEqual(['intro-1', 'intro-2', 'middle-1']);
  });
  it('keeps the progress counts unchanged when a group collapses', () => {
    renderPanel(GROUPED); const progress = screen.getByTestId('review-progress').textContent;
    fireEvent.click(screen.getAllByTestId('thread-group-header')[0]!);
    expect(screen.getByTestId('review-progress').textContent).toBe(progress);
  });
  it('moves keyboard focus past the threads of a collapsed group', () => {
    renderPanel([thread({ id: 'intro-1', file: BLOCK_ORDER[0], start: 0 }), thread({ id: 'intro-2', file: BLOCK_ORDER[0], start: 1 }), thread({ id: 'middle-1', file: BLOCK_ORDER[1], start: 2 }), thread({ id: 'end-1', file: BLOCK_ORDER[2], start: 3 })]);
    fireEvent.click(document.querySelector('[data-thread-id="intro-2"] [data-testid="thread-compact"]')!);
    expect(document.querySelector('[data-thread-id="intro-2"]')).toHaveAttribute('aria-current', 'true');
    fireEvent.click(screen.getAllByTestId('thread-group-header')[1]!);
    const scroller = screen.getByTestId('review-list'); fireEvent.keyDown(scroller, { key: 'j' });
    expect(document.querySelector('[data-thread-id="end-1"]')).toHaveAttribute('aria-current', 'true');
    expect(document.querySelector('[data-thread-id="middle-1"]')).toBeNull();
  });
});
const PROJECT = 'project-review-panel';
/** Harness exposing the shared editor collapse flag of the intro block. */
function EditorToggle() {
  const { isCollapsed, toggle } = useCollapseState(PROJECT, ['intro', 'middle']);
  return (<div><span data-testid="editor-state">{String(isCollapsed('intro'))}</span>
    <button type="button" data-testid="editor-toggle" onClick={() => toggle('intro')}>toggle editor block</button></div>);
}
function prepareCollapse(): void {
  localStorage.clear(); resetCollapseStore(); resetReviewSidebar();
  registerBlockFiles(PROJECT, { intro: BLOCK_ORDER[0]!, middle: BLOCK_ORDER[1]!, end: BLOCK_ORDER[2]! });
}
function renderWithEditor(): void {
  render(<><EditorToggle />
    <ReviewPanel threads={GROUPED} me="budi" canPush blockOrder={BLOCK_ORDER} projectKey={PROJECT} viewportHeight={VIEWPORT_HEIGHT} /></>);
}
describe('ReviewPanel follows the editor collapse store', () => {
  beforeEach(prepareCollapse); afterEach(() => { resetCollapseStore(); resetReviewSidebar(); });
  it('collapses and expands the sidebar group with the shared editor flag', () => {
    renderWithEditor(); expect(renderedIds()).toContain('intro-1');
    fireEvent.click(screen.getByTestId('editor-toggle'));
    expect(screen.getByTestId('editor-state')).toHaveTextContent('true');
    expect(renderedIds()).toEqual(['middle-1']);
    expect(screen.getAllByTestId('thread-group-header')[0]).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByTestId('editor-toggle'));
    expect(screen.getByTestId('editor-state')).toHaveTextContent('false');
    expect(renderedIds().sort()).toEqual(['intro-1', 'intro-2', 'middle-1']);
  });
  it('keeps the sidebar override local and drops it on the next editor toggle', () => {
    renderWithEditor();
    fireEvent.click(screen.getAllByTestId('thread-group-header')[0]!);
    expect(screen.getByTestId('editor-state')).toHaveTextContent('false');
    expect(renderedIds()).toEqual(['middle-1']);
    fireEvent.click(screen.getByTestId('editor-toggle'));
    expect(screen.getByTestId('editor-state')).toHaveTextContent('true');
    expect(renderedIds()).toEqual(['middle-1']);
    fireEvent.click(screen.getByTestId('editor-toggle'));
    expect(screen.getByTestId('editor-state')).toHaveTextContent('false');
    expect(renderedIds().sort()).toEqual(['intro-1', 'intro-2', 'middle-1']);
  });
});
describe('ReviewSidebar expands a collapsed block on selection', () => {
  beforeEach(prepareCollapse); afterEach(() => { resetCollapseStore(); resetReviewSidebar(); });
  it('expands the thread block in the collapse store before scrolling', () => {
    act(() => openReviewSidebar());
    render(<><EditorToggle />
      <ReviewSidebar count={GROUPED.length} projectKey={PROJECT}>
        <ReviewPanel threads={GROUPED} me="budi" canPush blockOrder={BLOCK_ORDER} />
      </ReviewSidebar></>);
    fireEvent.click(screen.getByTestId('editor-toggle'));
    expect(screen.getByTestId('editor-state')).toHaveTextContent('true');
    fireEvent.click(screen.getAllByTestId('thread-group-header')[0]!);
    expect(screen.getByTestId('editor-state')).toHaveTextContent('true');
    fireEvent.click(document.querySelector('[data-thread-id="intro-1"] [data-testid="thread-compact"]')!);
    expect(screen.getByTestId('editor-state')).toHaveTextContent('false');
  });
});
