/**
 * Review sidebar store tests: requestComment replaces any previous pending
 * comment and opens the sidebar, clearPendingComment empties it.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  clearPendingComment,
  open,
  pendingComment,
  requestComment,
  resetReviewSidebar,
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
