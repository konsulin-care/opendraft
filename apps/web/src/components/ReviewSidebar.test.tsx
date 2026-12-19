// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs'; import { resolve } from 'node:path';
import { MemoryWorkspace } from '@opendraft/workspace';
import { serializeSession } from '@opendraft/review';
import { createMemoryDraftStorage, reviewDraftStorageKey } from '../review/draft-store';
import type { DraftStorage } from '../review/draft-store';
import { ReviewPanel } from '../review/ReviewPanel';
import { ReviewProvider, useReviewContext } from '../review/review-context';
import {
  closeReviewSidebar, openReviewSidebar, pendingComment, requestComment, resetReviewSidebar,
} from '../review/review-sidebar-store';
import type { PendingComment } from '../review/review-sidebar-store';
import type { ViewThread } from '../review/thread-view';
import { ManuscriptView } from './ManuscriptView';
import { ReviewSidebar } from './ReviewSidebar';
const DIR = 'manuscripts/sidebar';
const PROJECT = 'project-sidebar';
const ARTICLE = '---\nmetadata-files:\n- _author.yml\n---\n\n::: {#refs}\n:::\n';
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
function stubWidth(width: number): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true, writable: true,
    value: (media: string): MediaQueryList => {
      const max = /max-width:\s*(\d+)px/.exec(media);
      const min = /min-width:\s*(\d+)px/.exec(media);
      const matches = max !== null ? width <= Number(max[1]) : min !== null ? width >= Number(min[1]) : false;
      return { matches, media, onchange: null,
        addEventListener: () => undefined, removeEventListener: () => undefined,
        addListener: () => undefined, removeListener: () => undefined,
        dispatchEvent: () => false,
      } as unknown as MediaQueryList;
    },
  });
}
async function renderView() {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(`${DIR}/article.qmd`, ARTICLE);
  return render(<ManuscriptView workspace={workspace} dir={DIR} projectKey={PROJECT} readOnly />);
}
function scrollContainerOf(node: Element | null): HTMLElement | null {
  let current = node instanceof HTMLElement ? node : null;
  while (current !== null && current.style.overflow !== 'auto') current = current.parentElement;
  return current;
}
const PENDING: PendingComment = {
  file: 'blocks/_intro.qmd', anchor: { exact: 'Body', start: 4, end: 8, prefix: 'The ', suffix: '.' },
  fallback: false, range: { from: 1, to: 5 },
};
const LoadingProbe = () => (
  <span data-testid="review-loading">{String(useReviewContext().loading)}</span>
);
async function renderSidebar(storage: DraftStorage, readOnly = false): Promise<void> {
  const workspace = new MemoryWorkspace();
  const panel = (
    <ReviewSidebar count={0} workspace={workspace} dir={DIR}>
      <ReviewPanel threads={[]} me="budi" canPush={false} blockOrder={[]} />
    </ReviewSidebar>
  );
  render(
    <ReviewProvider workspace={workspace} manuscriptDir={DIR} scope={PROJECT} login="budi" canPush={false} storage={storage} readOnly={readOnly}>
      <LoadingProbe />
      {panel}
    </ReviewProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('review-loading')).toHaveTextContent('false'));
}
async function storedItems(storage: DraftStorage): Promise<Record<string, unknown>[]> {
  const raw = await storage.get(reviewDraftStorageKey(PROJECT, DIR));
  return raw === null ? [] : (JSON.parse(raw) as { items: Record<string, unknown>[] }).items;
}
beforeEach(() => {
  resetReviewSidebar();
  stubWidth(1280);
});
afterEach(() => {
  cleanup();
  resetReviewSidebar();
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
});
const ORDER_DIR = 'manuscripts/order';
const ORDER_ARTICLE = [
  '---', 'metadata-files:', '- _author.yml', '---', '',
  '{{< include blocks/_zeta.qmd >}}', '',
  '{{< include blocks/_alpha.qmd >}}', '',
  '::: {#refs}', ':::', '',
].join('\n');
function orderThread(id: string, file: string): ViewThread {
  return { id, author: 'budi', kind: 'comment', base: 'a'.repeat(40), at: '2026-11-27T10:00:00Z',
    state: 'open', replies: [], file, start: 0, end: 1, comment: `${id} comment` };
}
async function orderWorkspace(): Promise<MemoryWorkspace> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(`${ORDER_DIR}/article.qmd`, ORDER_ARTICLE);
  await workspace.writeFile(`${ORDER_DIR}/blocks/_zeta.qmd`, '# Zeta\n\nZeta body.\n');
  await workspace.writeFile(`${ORDER_DIR}/blocks/_alpha.qmd`, '# Alpha\n\nAlpha body.\n');
  return workspace;
}
function groupLabels(): string[] {
  return [...document.querySelectorAll('[data-testid="thread-group-label"]')].map((node) => node.textContent ?? '');
}
const REVIEWER = { login: 'octocat', id: 583231, name: 'The Octocat' };
const AVATAR_SRC = 'https://avatars.githubusercontent.com/u/583231?s=20';
const PROFILE_DIR = 'manuscripts/profile';
const PROFILE_INTRO = '# Introduction\n\nHello world.\n';
const PROFILE_ARTICLE = [
  '---\nmetadata-files:\n- _author.yml\n---', '{{< include blocks/_intro.qmd >}}', '::: {#refs}\n:::','',
].join('\n\n');const PROFILE_SESSION = serializeSession({
  schema: 'opendraft/review@1', base: 'a'.repeat(40),
  items: [{ id: 'octocat-7k2f', file: 'blocks/_intro.qmd',
    start: PROFILE_INTRO.indexOf('Hello'), end: PROFILE_INTRO.indexOf('Hello') + 5,
    exact: 'Hello', comment: 'My own note.', at: '2026-11-27T10:00:00Z' }],
});
function ownThread(): ViewThread {
  return { ...orderThread('own', 'blocks/_intro.qmd'), author: REVIEWER.login };
}
describe('ReviewSidebar reviewer profile', () => {
  it('injects the reviewer profile into the review panel it hosts', async () => {
    act(() => openReviewSidebar());
    render(
      <ReviewSidebar count={1} reviewer={REVIEWER}>
        <ReviewPanel threads={[ownThread()]} me={REVIEWER.login} canPush={false}
          blockOrder={['blocks/_intro.qmd']} />
      </ReviewSidebar>,
    );
    const row = await screen.findByTestId('thread-row');
    expect(within(row).getByText('The Octocat')).toBeInTheDocument();
    expect(within(row).getByRole('img', { name: 'The Octocat' })).toHaveAttribute('src', AVATAR_SRC);
  });
});
describe('ManuscriptView reviewer profile', () => {
  it('forwards the signed-in reviewer profile into the review panel', async () => {
    const workspace = new MemoryWorkspace();
    await workspace.writeFile(`${PROFILE_DIR}/article.qmd`, PROFILE_ARTICLE);
    await workspace.writeFile(`${PROFILE_DIR}/blocks/_intro.qmd`, PROFILE_INTRO);
    await workspace.writeFile(`${PROFILE_DIR}/_review/20261127-100000-octocat.yml`, PROFILE_SESSION);
    render(<ManuscriptView workspace={workspace} dir={PROFILE_DIR} projectKey={PROJECT} readOnly
      reviewLogin={REVIEWER.login} reviewReviewer={REVIEWER} />);    act(() => openReviewSidebar());
    const row = await screen.findByTestId('thread-row');
    expect(within(row).getByText('The Octocat')).toBeInTheDocument();
    expect(within(row).getByRole('img', { name: 'The Octocat' })).toHaveAttribute('src', AVATAR_SRC);
  });
});
describe('ReviewSidebar thread grouping', () => {
  it('lists thread groups in block include order rather than path order', async () => {
    const workspace = await orderWorkspace();
    act(() => openReviewSidebar());
    render(
      <ReviewSidebar count={2} workspace={workspace} dir={ORDER_DIR}>
        <ReviewPanel threads={[orderThread('alpha', 'blocks/_alpha.qmd'), orderThread('zeta', 'blocks/_zeta.qmd')]}
          me="budi" canPush={false} blockOrder={[]} />
      </ReviewSidebar>,
    );
    await waitFor(() => expect(groupLabels()).toEqual(['zeta', 'alpha']));
  });
});
describe('ReviewSidebar overlay', () => {
  it('opens an absolute sidebar overlay outside the reading column', async () => {
    await renderView();
    const chip = await screen.findByTestId('comments-chip');
    expect(chip).toHaveTextContent('Comments (0)');
    // The reader opens the sidebar on load; close it so the chip toggle is exercised.
    expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();
    act(() => closeReviewSidebar());
    expect(screen.queryByTestId('review-sidebar')).toBeNull();
    fireEvent.click(chip);
    const sidebar = await screen.findByTestId('review-sidebar');
    const readingColumn = document.querySelector('.reading-column');
    expect(readingColumn).not.toBeNull();
    expect(readingColumn?.contains(sidebar)).toBe(false);
    const scrollContainer = scrollContainerOf(readingColumn);
    expect(scrollContainer).not.toBeNull();
    expect(scrollContainer?.contains(sidebar)).toBe(false);
    // The aside is anchored to the shell's viewport-sized positioned app frame
    // (root with `relative` and `h-dvh`), not to a fixed top offset.
    expect(sidebar).toHaveStyle({ position: 'absolute', top: '0px', right: '0px', bottom: '0px' });
    expect(sidebar.style.top).not.toBe('4rem');
    expect(chip).toHaveAttribute('aria-expanded', 'true');
  });
  it('shares its open state through the store and closes from the close button', async () => {
    await renderView();
    expect(await screen.findByTestId('comments-chip')).toBeInTheDocument();
    act(() => openReviewSidebar()); expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close comments' }));
    expect(screen.queryByTestId('review-sidebar')).toBeNull();
    act(() => closeReviewSidebar());
  });
});
describe('ReviewSidebar narrow bottom sheet', () => {
  it('keeps the chip bottom-right on narrow screens and opens a bottom sheet', async () => {
    stubWidth(375);
    await renderView();
    const chip = await screen.findByTestId('comments-chip');
    const wrapper = screen.getByTestId('comments-chip-wrapper'); expect(wrapper).toHaveStyle({ position: 'fixed', right: '1rem', bottom: '1rem' });
    expect(chip).toBeInTheDocument();
    fireEvent.click(chip);
    const sidebar = await screen.findByTestId('review-sidebar');
    expect(sidebar).toHaveStyle({
      position: 'absolute', left: '0px', right: '0px', bottom: '0px',
      width: '100%', height: '45dvh',
    });
    expect(sidebar).toHaveAttribute('data-layout', 'sheet');
  });
});
describe('ReviewSidebar layout', () => {
  it('leaves scrolling to the review list instead of the sidebar aside', async () => {
    await renderView(); act(() => openReviewSidebar());
    const sidebar = await screen.findByTestId('review-sidebar');
    expect(sidebar.style.overflowY).toBe('');
  });
});
describe('ReviewSidebar pending comment', () => {  it('opens the sidebar with a focused composer above the thread list', async () => {
    await renderSidebar(createMemoryDraftStorage());
    act(() => requestComment(PENDING));
    const composer = await screen.findByTestId('review-composer'); expect(screen.getByTestId('composer-comment')).toHaveFocus();
    const list = screen.getByTestId('review-list');
    expect(composer.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });
  it('adds the comment with the pending file and anchor and clears the pending comment', async () => {
    const storage = createMemoryDraftStorage();
    await renderSidebar(storage);
    act(() => requestComment(PENDING));
    fireEvent.change(screen.getByTestId('composer-comment'), { target: { value: 'Needs work' } });
    fireEvent.click(screen.getByTestId('composer-add'));
    expect(pendingComment()).toBeNull();
    await waitFor(async () => expect(await storedItems(storage)).toEqual([
      expect.objectContaining({ file: PENDING.file, start: 4, end: 8, exact: 'Body', comment: 'Needs work' }),
    ]));
  });
  it('clears the pending comment on Cancel without adding', async () => {
    const storage = createMemoryDraftStorage(); await renderSidebar(storage);
    act(() => requestComment(PENDING));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(pendingComment()).toBeNull(); expect(await storedItems(storage)).toEqual([]);
  });
  it('renders no pending-comment composer inside a read-only review context', async () => {
    await renderSidebar(createMemoryDraftStorage(), true);
    act(() => requestComment(PENDING));
    expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();
    expect(pendingComment()).toEqual(PENDING);
    expect(screen.queryByTestId('review-composer')).not.toBeInTheDocument();
  });
  it('notes a fallback pending comment as whole-section', async () => {
    await renderSidebar(createMemoryDraftStorage());
    act(() => requestComment({ file: PENDING.file, anchor: null, fallback: true }));
    expect(await screen.findByText(
      'Could not attach to the selected text; commenting on the whole section.',
    )).toBeInTheDocument();
  });
});
/** Suggestion thread and editor mark used by the two mark tests. */
const SUGGESTION: ViewThread = { id: 'sari-s1', author: 'sari', kind: 'suggestion', base: 'a'.repeat(40),
  at: '2026-11-27T10:00:00Z', state: 'open', replies: [], file: 'blocks/_zeta.qmd', start: 0, end: 4, exact: 'Zeta', replace: 'Reworded' };
/** Render the sidebar with one suggestion thread and its editor mark in the document. */
async function renderSuggestionMark(): Promise<HTMLElement> {
  const workspace = await orderWorkspace();
  document.querySelectorAll('.od-suggest-strike').forEach((el) => el.remove());
  const mark = document.createElement('span');
  mark.className = 'od-suggest-strike'; mark.dataset.threadId = SUGGESTION.id;
  document.body.append(mark);
  act(() => openReviewSidebar());
  const panel = <ReviewSidebar count={1} workspace={workspace} dir={ORDER_DIR} projectKey={PROJECT}><ReviewPanel threads={[SUGGESTION]} me="budi" canPush={false} blockOrder={[]} /></ReviewSidebar>;
  render(<ReviewProvider workspace={workspace} manuscriptDir={ORDER_DIR} scope={PROJECT} login="budi" canPush={false} storage={createMemoryDraftStorage()}>{panel}</ReviewProvider>);
  return mark;
}
describe('ReviewSidebar containing block', () => {
  it('anchors the overlay to a relative viewport-height app frame', () => {
    expect(readFileSync(resolve(__dirname, '../App.tsx'), 'utf8')).toMatch(/relative flex h-dvh flex-col/);
    const css = readFileSync(resolve(__dirname, '../index.css'), 'utf8'); const start = css.indexOf('.manuscript-editor {');
    expect(css.slice(start, css.indexOf('}', start))).not.toMatch(/position\s*:/);
  });
});
describe('ReviewSidebar suggestion marks', () => {
  it('focuses the thread when its suggestion mark is clicked', async () => {
    const mark = await renderSuggestionMark(); fireEvent.click(mark);
    await waitFor(() => expect(screen.getByTestId('thread-row')).toHaveAttribute('aria-current', 'true'));
  });
  it('scrolls the suggestion mark into view when its thread is selected', async () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element): void { scrolled.push(this); };
    const mark = await renderSuggestionMark(); fireEvent.click(screen.getByTestId('thread-compact'));
    expect(scrolled).toContain(mark);
  });
});
