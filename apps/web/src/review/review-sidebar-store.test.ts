// @vitest-environment jsdom
/**
 * Review sidebar store tests: requestComment replaces any previous pending
 * comment and opens the sidebar, clearPendingComment empties it, and the
 * header inset follows the open, present and wide-viewport combination.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import {
  REVIEW_SIDEBAR_WIDTH,
  clearPendingComment,
  open,
  openReviewSidebar,
  pendingComment,
  requestComment,
  resetReviewSidebar,
  setReviewSidebarPresence,
  useReviewSidebarOverlayInset,
} from './review-sidebar-store';
import type { PendingComment } from './review-sidebar-store';

/** First pending comment of the fixture. */
const FIRST: PendingComment = {
  file: 'blocks/methods.qmd',
  anchor: null,
  fallback: true,
};

/** Replacement pending comment of the fixture. */
const SECOND: PendingComment = {
  file: 'blocks/methods.qmd',
  anchor: {
    exact: 'Body',
    start: 32,
    end: 36,
    prefix: '',
    suffix: ' text.',
  },
  fallback: false,
  range: { from: 1, to: 5 },
};

beforeEach(resetReviewSidebar);
afterEach(resetReviewSidebar);

describe('review sidebar pending comment', () => {
  it('replaces a previous pending comment and opens the sidebar', () => {
    requestComment(FIRST);
    expect(pendingComment()).toEqual(FIRST);
    expect(open()).toBe(true);

    requestComment(SECOND);
    expect(pendingComment()).toEqual(SECOND);
    expect(open()).toBe(true);
  });

  it('empties the pending comment on clear', () => {
    requestComment(FIRST);
    clearPendingComment();
    expect(pendingComment()).toBeNull();
  });
});
/** Original `window.matchMedia` descriptor restored after each test. */
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
/**
 * Install a width-aware `window.matchMedia` stub.
 *
 * @param width - Viewport width in pixels.
 */
function stubWidth(width: number): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true, writable: true,
    value: (media: string): MediaQueryList => {
      const max = /max-width:\s*(\d+)px/.exec(media);
      return {
        matches: max !== null && width <= Number(max[1]), media, onchange: null,
        addEventListener: () => undefined, removeEventListener: () => undefined,
      } as unknown as MediaQueryList;
    },
  });
}
function restoreMatchMedia(): void {
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
}
function insetWith(present: boolean, viewport: number): string | undefined {
  stubWidth(viewport);
  act(() => setReviewSidebarPresence(present));
  return renderHook(() => useReviewSidebarOverlayInset()).result.current;
}
describe('review sidebar overlay inset', () => {
  it('uses the shared sidebar width while open, present and wide', () => {
    act(() => { setReviewSidebarPresence(true); openReviewSidebar(); });
    expect(renderHook(() => useReviewSidebarOverlayInset()).result.current).toBe(REVIEW_SIDEBAR_WIDTH);
    expect(REVIEW_SIDEBAR_WIDTH).toBe('20rem');
  });
  it('is undefined when closed, without a surface, or on a narrow viewport', () => {
    act(() => setReviewSidebarPresence(true));
    expect(renderHook(() => useReviewSidebarOverlayInset()).result.current).toBeUndefined();
    expect(insetWith(false, 1280)).toBeUndefined();
    expect(insetWith(true, 375)).toBeUndefined();
  });
  it('drops the inset once the store resets', () => {
    act(() => { setReviewSidebarPresence(true); openReviewSidebar(); });
    act(() => resetReviewSidebar());
    expect(renderHook(() => useReviewSidebarOverlayInset()).result.current).toBeUndefined();
  });
});
afterEach(restoreMatchMedia);
