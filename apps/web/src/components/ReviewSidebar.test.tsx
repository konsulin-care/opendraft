// @vitest-environment jsdom
/**
 * Review sidebar and comments chip: opening from the chip or from the
 * shared store shows an absolute overlay that is not part of the reading
 * column, the close button hides it again, and a narrow viewport gets a
 * full-width sidebar instead of a bottom sheet.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import { createMemoryDraftStorage, reviewDraftStorageKey } from '../review/draft-store';
import type { DraftStorage } from '../review/draft-store';
import { ReviewPanel } from '../review/ReviewPanel';
import { ReviewProvider, useReviewContext } from '../review/review-context';
import {
  closeReviewSidebar,
  openReviewSidebar,
  pendingComment,
  requestComment,
  resetReviewSidebar,
} from '../review/review-sidebar-store';
import type { PendingComment } from '../review/review-sidebar-store';
import type { ViewThread } from '../review/thread-view';
import { ManuscriptView } from './ManuscriptView';
import { ReviewSidebar } from './ReviewSidebar';

/** Manuscript directory used by every fixture. */
const DIR = 'manuscripts/sidebar';

/** Project key scoping the persisted block-editor state. */
const PROJECT = 'project-sidebar';

/** Assembly with no included blocks. */
const ARTICLE = '---\nmetadata-files:\n- _author.yml\n---\n\n::: {#refs}\n:::\n';

/** Original `window.matchMedia` descriptor restored after each test. */
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');

/**
 * Install a width-aware `window.matchMedia` stub.
 *
 * @param width - Viewport width in pixels.
 */
function stubWidth(width: number): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (media: string): MediaQueryList => {
      const max = /max-width:\s*(\d+)px/.exec(media);
      const min = /min-width:\s*(\d+)px/.exec(media);
      const matches = max !== null ? width <= Number(max[1]) : min !== null ? width >= Number(min[1]) : false;
      return {
        matches, media, onchange: null,
        addEventListener: () => undefined, removeEventListener: () => undefined,
        addListener: () => undefined, removeListener: () => undefined,
        dispatchEvent: () => false,
      } as unknown as MediaQueryList;
    },
  });
}

/**
 * Render the manuscript view over an empty workspace in read-only mode.
 *
 * @returns The rendered view.
 */
async function renderView() {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(`${DIR}/article.qmd`, ARTICLE);
  return render(<ManuscriptView workspace={workspace} dir={DIR} projectKey={PROJECT} readOnly />);
}

/**
 * Find the nearest scroll container above a node.
 *
 * @param node - Node to start from.
 * @returns The scroll container, or null.
 */
function scrollContainerOf(node: Element | null): HTMLElement | null {
  let current = node instanceof HTMLElement ? node : null;
  while (current !== null && current.style.overflow !== 'auto') current = current.parentElement;
  return current;
}

/** Pending comment anchored to a block-level selection. */
const PENDING: PendingComment = {
  file: 'blocks/_intro.qmd',
  anchor: { exact: 'Body', start: 4, end: 8, prefix: 'The ', suffix: '.' },
  fallback: false, range: { from: 1, to: 5 },
};
function LoadingProbe() {
  const review = useReviewContext();
  return <span data-testid="review-loading">{String(review.loading)}</span>;
}
async function renderSidebar(storage: DraftStorage): Promise<void> {
  const workspace = new MemoryWorkspace();
  render(
    <ReviewProvider workspace={workspace} manuscriptDir={DIR} scope={PROJECT} login="budi" canPush={false} storage={storage}>
      <LoadingProbe />
      <ReviewSidebar count={0} workspace={workspace} dir={DIR}>
        <ReviewPanel threads={[]} me="budi" canPush={false} blockOrder={[]} />
      </ReviewSidebar>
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
/** Manuscript directory of the include-order fixture. */
const ORDER_DIR = 'manuscripts/order';

/** Assembly including `_zeta` before `_alpha`, so path order would disagree. */
const ORDER_ARTICLE = [
  '---', 'metadata-files:', '- _author.yml', '---', '',
  '{{< include blocks/_zeta.qmd >}}', '',
  '{{< include blocks/_alpha.qmd >}}', '',
  '::: {#refs}', ':::', '',
].join('\n');
/**
 * Build a view thread anchored to one block file.
 *
 * @param id - Thread id.
 * @param file - Manuscript-relative block path.
 * @returns The fixture thread.
 */
function orderThread(id: string, file: string): ViewThread {
  return {
    id,
    author: 'budi', kind: 'comment',
    base: 'a'.repeat(40), at: '2026-11-27T10:00:00Z',
    state: 'open', replies: [],
    file, start: 0, end: 1,
    comment: `${id} comment`,
  };
}
/**
 * Write the include-order fixture into a memory workspace.
 *
 * @returns The populated workspace.
 */
async function orderWorkspace(): Promise<MemoryWorkspace> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile(`${ORDER_DIR}/article.qmd`, ORDER_ARTICLE);
  await workspace.writeFile(`${ORDER_DIR}/blocks/_zeta.qmd`, '# Zeta\n\nZeta body.\n');
  await workspace.writeFile(`${ORDER_DIR}/blocks/_alpha.qmd`, '# Alpha\n\nAlpha body.\n');
  return workspace;
}

/** Labels of the rendered thread group headers, in document order. */
function groupLabels(): string[] {
  return [...document.querySelectorAll('[data-testid="thread-group-label"]')].map(
    (node) => node.textContent ?? '',
  );
}

describe('ReviewSidebar thread grouping', () => {
  it('lists thread groups in block include order rather than path order', async () => {
    const workspace = await orderWorkspace();
    act(() => openReviewSidebar());

    render(
      <ReviewSidebar count={2} workspace={workspace} dir={ORDER_DIR}>
        <ReviewPanel
          threads={[
            orderThread('alpha', 'blocks/_alpha.qmd'),
            orderThread('zeta', 'blocks/_zeta.qmd'),
          ]}
          me="budi"
          canPush={false}
          blockOrder={[]}
        />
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
    expect(screen.queryByTestId('review-sidebar')).toBeNull();
    fireEvent.click(chip);

    const sidebar = await screen.findByTestId('review-sidebar');
    const readingColumn = document.querySelector('.reading-column');
    expect(readingColumn).not.toBeNull();
    expect(readingColumn?.contains(sidebar)).toBe(false);
    const scrollContainer = scrollContainerOf(readingColumn);
    expect(scrollContainer).not.toBeNull();
    expect(scrollContainer?.contains(sidebar)).toBe(false);
    // The aside overlays its positioned scroll-area wrapper: it is pinned to
    // the wrapper's top and bottom instead of using a fixed top offset.
    expect(sidebar).toHaveStyle({
      position: 'absolute',
      top: '0px',
      right: '0px',
      bottom: '0px',
    });
    expect(sidebar.style.top).not.toBe('4rem');
    expect(chip).toHaveAttribute('aria-expanded', 'true');
  });

  it('shares its open state through the store and closes from the close button', async () => {
    await renderView();
    expect(await screen.findByTestId('comments-chip')).toBeInTheDocument();
    act(() => openReviewSidebar());
    expect(await screen.findByTestId('review-sidebar')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close comments' }));
    expect(screen.queryByTestId('review-sidebar')).toBeNull();

    act(() => closeReviewSidebar());
  });
});

describe('ReviewSidebar narrow overlay', () => {
  it('keeps the chip bottom-right on narrow screens and opens a full-width sidebar', async () => {
    stubWidth(375);
    await renderView();
    const chip = await screen.findByTestId('comments-chip');
    const wrapper = screen.getByTestId('comments-chip-wrapper');
    expect(wrapper).toHaveStyle({ position: 'fixed', right: '1rem', bottom: '1rem' });
    expect(chip).toBeInTheDocument();
    fireEvent.click(chip);

    const sidebar = await screen.findByTestId('review-sidebar');
    expect(sidebar).toHaveStyle({ position: 'absolute', width: '100%' });
    expect(screen.queryByTestId('bottom-sheet')).toBeNull();
  });
});

describe('ReviewSidebar layout', () => {
  it('leaves scrolling to the review list instead of the sidebar aside', async () => {
    await renderView();
    act(() => openReviewSidebar());
    const sidebar = await screen.findByTestId('review-sidebar');
    expect(sidebar.style.overflowY).toBe('');
  });
});

describe('ReviewSidebar pending comment', () => {
  it('opens the sidebar with a focused composer above the thread list', async () => {
    await renderSidebar(createMemoryDraftStorage());
    act(() => requestComment(PENDING));
    const composer = await screen.findByTestId('review-composer');
    expect(screen.getByTestId('composer-comment')).toHaveFocus();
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
    await waitFor(async () =>
      expect(await storedItems(storage)).toEqual([
        expect.objectContaining({
          file: PENDING.file, start: 4, end: 8, exact: 'Body', comment: 'Needs work',
        }),
      ]),
    );
  });

  it('clears the pending comment on Cancel without adding', async () => {
    const storage = createMemoryDraftStorage();
    await renderSidebar(storage);
    act(() => requestComment(PENDING));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(pendingComment()).toBeNull();
    expect(await storedItems(storage)).toEqual([]);
  });

  it('notes a fallback pending comment as whole-section', async () => {
    await renderSidebar(createMemoryDraftStorage());
    act(() => requestComment({ file: PENDING.file, anchor: null, fallback: true }));

    expect(
      await screen.findByText('Could not attach to the selected text; commenting on the whole section.'),
    ).toBeInTheDocument();
  });
});
