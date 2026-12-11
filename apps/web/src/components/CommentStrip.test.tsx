// @vitest-environment jsdom
/**
 * Right comment strip: on non-narrow viewports it shows one Comment button
 * pinned to the active comment target's top, keeps the editor focused by
 * preventing the mousedown default, and calls the target trigger on click.
 * Narrow viewports and a missing target render nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import { createMemoryDraftStorage } from '../review/draft-store';
import { ReviewProvider } from '../review/review-context';
import { resetCommentTarget, setCommentTarget } from '../review/comment-target';
import { openReviewSidebar, resetReviewSidebar } from '../review/review-sidebar-store';
import { CommentStrip } from './CommentStrip';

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
      const matches =
        max !== null ? width <= Number(max[1]) : min !== null ? width >= Number(min[1]) : false;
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

beforeEach(() => {
  resetCommentTarget();
  resetReviewSidebar();
  stubWidth(1280);
});

afterEach(() => {
  cleanup();
  resetCommentTarget();
  resetReviewSidebar();
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
});

describe('CommentStrip', () => {
  it('renders a Comment button positioned at the target top on a wide viewport', () => {
    setCommentTarget({ file: 'blocks/_intro.qmd', top: 120, trigger: () => undefined });
    render(<CommentStrip />);
    const button = screen.getByRole('button', { name: 'Comment' });
    expect(button).toBeInTheDocument();
    expect(button).toHaveStyle({ top: '120px' });
  });

  it('keeps editor focus by preventing mousedown and calls the target trigger on click', () => {
    const trigger = vi.fn();
    setCommentTarget({ file: 'blocks/_intro.qmd', top: 120, trigger });
    render(<CommentStrip />);
    const button = screen.getByRole('button', { name: 'Comment' });
    const notPrevented = fireEvent.mouseDown(button);
    expect(notPrevented).toBe(false);
    fireEvent.click(button);
    expect(trigger).toHaveBeenCalledTimes(1);
  });

  it('shifts left of the open sidebar on wide screens', () => {
    openReviewSidebar();
    setCommentTarget({ file: 'blocks/_intro.qmd', top: 40, trigger: () => undefined });
    render(<CommentStrip />);
    expect(screen.getByTestId('comment-strip')).toHaveStyle({ right: '20rem' });
  });

  it('renders nothing on a narrow viewport', () => {
    stubWidth(400);
    setCommentTarget({ file: 'blocks/_intro.qmd', top: 120, trigger: () => undefined });
    render(<CommentStrip />);
    expect(screen.queryByRole('button', { name: 'Comment' })).toBeNull();
    expect(screen.queryByTestId('comment-strip')).toBeNull();
  });

  it('renders nothing without an active target', () => {
    render(<CommentStrip />);
    expect(screen.queryByRole('button', { name: 'Comment' })).toBeNull();
    expect(screen.queryByTestId('comment-strip')).toBeNull();
  });
});

describe('CommentStrip in a read-only review context', () => {
  it('renders nothing inside a read-only review context', () => {
    setCommentTarget({ file: 'blocks/_intro.qmd', top: 120, trigger: () => undefined });
    render(
      <ReviewProvider
        workspace={new MemoryWorkspace()}
        manuscriptDir="manuscripts/demo"
        login="budi"
        canPush={false}
        storage={createMemoryDraftStorage()}
        base={'a'.repeat(40)}
        readOnly
      >
        <CommentStrip />
      </ReviewProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Comment' })).toBeNull();
    expect(screen.queryByTestId('comment-strip')).toBeNull();
  });
});
