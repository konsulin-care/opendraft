// @vitest-environment jsdom
/**
 * Fixed review sidebar and comments chip: opening from the chip or from the
 * shared store shows a fixed overlay that is not part of the reading column,
 * the close button hides it again, and a narrow viewport gets a full-width
 * sidebar instead of a bottom sheet.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import {
  closeReviewSidebar,
  openReviewSidebar,
  resetReviewSidebar,
} from '../review/review-sidebar-store';
import { ManuscriptView } from './ManuscriptView';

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
        matches,
        media,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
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

beforeEach(() => {
  resetReviewSidebar();
  stubWidth(1280);
});

afterEach(() => {
  cleanup();
  resetReviewSidebar();
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
});

describe('ReviewSidebar overlay', () => {
  it('opens a fixed sidebar from the comments chip outside the reading column', async () => {
    await renderView();

    const chip = await screen.findByTestId('comments-chip');
    expect(chip).toHaveTextContent('Comments (0)');
    expect(screen.queryByTestId('review-sidebar')).toBeNull();

    fireEvent.click(chip);

    const sidebar = await screen.findByTestId('review-sidebar');
    const readingColumn = document.querySelector('.reading-column');
    expect(readingColumn).not.toBeNull();
    expect(readingColumn?.contains(sidebar)).toBe(false);
    expect(sidebar).toHaveStyle({ position: 'fixed' });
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

  it('keeps the chip bottom-right on narrow screens and opens a full-width sidebar', async () => {
    stubWidth(375);
    await renderView();

    const chip = await screen.findByTestId('comments-chip');
    const wrapper = screen.getByTestId('comments-chip-wrapper');
    expect(wrapper).toHaveStyle({ position: 'fixed', right: '1rem', bottom: '1rem' });
    expect(chip).toBeInTheDocument();

    fireEvent.click(chip);

    const sidebar = await screen.findByTestId('review-sidebar');
    expect(sidebar).toHaveStyle({ position: 'fixed', width: '100%' });
    expect(screen.queryByTestId('bottom-sheet')).toBeNull();
  });
});
