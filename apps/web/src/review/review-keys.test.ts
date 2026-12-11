import type { ReviewDecision } from '@opendraft/review';
import { describe, expect, it, vi } from 'vitest';

import { reduceReviewKey } from './review-keys';
import type { ReviewKeyContext } from './review-keys';

/** Visible thread ids used by the fixtures. */
const VISIBLE = ['t1', 't2', 't3'];

/** Context that allows every decision and is not typing. */
function context(overrides: Partial<ReviewKeyContext> = {}): ReviewKeyContext {
  return {
    isTyping: false,
    canDecide: () => true,
    ...overrides,
  };
}

describe('reduceReviewKey navigation', () => {
  it('moves focus to the next and previous visible thread', () => {
    expect(reduceReviewKey({ focusId: 't1', visibleIds: VISIBLE }, 'j', context())).toEqual({
      focusId: 't2',
    });
    expect(reduceReviewKey({ focusId: 't2', visibleIds: VISIBLE }, 'k', context())).toEqual({
      focusId: 't1',
    });
  });

  it('wraps around at both ends', () => {
    expect(reduceReviewKey({ focusId: 't3', visibleIds: VISIBLE }, 'j', context()).focusId).toBe(
      't1',
    );
    expect(reduceReviewKey({ focusId: 't1', visibleIds: VISIBLE }, 'k', context()).focusId).toBe(
      't3',
    );
  });

  it('starts from the first thread on j and the last on k without focus', () => {
    expect(reduceReviewKey({ focusId: null, visibleIds: VISIBLE }, 'j', context()).focusId).toBe(
      't1',
    );
    expect(reduceReviewKey({ focusId: null, visibleIds: VISIBLE }, 'k', context()).focusId).toBe(
      't3',
    );
  });

  it('restarts at the end when the focused thread is not visible', () => {
    const state = { focusId: 'gone', visibleIds: VISIBLE };
    expect(reduceReviewKey(state, 'j', context()).focusId).toBe('t1');
    expect(reduceReviewKey(state, 'k', context()).focusId).toBe('t3');
  });

  it('clears focus when nothing is visible', () => {
    const state = { focusId: 't1', visibleIds: [] };
    expect(reduceReviewKey(state, 'j', context())).toEqual({ focusId: null });
    expect(reduceReviewKey(state, 'k', context())).toEqual({ focusId: null });
  });
});

describe('reduceReviewKey staging', () => {
  it('stages accept, reject and resolve on the focused thread', () => {
    const state = { focusId: 't2', visibleIds: VISIBLE };
    expect(reduceReviewKey(state, 'a', context())).toEqual({
      focusId: 't2',
      action: { type: 'stage', decision: 'accepted' },
    });
    expect(reduceReviewKey(state, 'r', context())).toEqual({
      focusId: 't2',
      action: { type: 'stage', decision: 'rejected' },
    });
    expect(reduceReviewKey(state, 'e', context())).toEqual({
      focusId: 't2',
      action: { type: 'stage', decision: 'resolved' },
    });
  });

  it('asks the permission predicate for the focused thread only', () => {
    const canDecide = vi.fn((threadId: string, decision: ReviewDecision) => {
      return threadId === 't2' && decision === 'accepted';
    });
    const state = { focusId: 't2', visibleIds: VISIBLE };

    expect(reduceReviewKey(state, 'a', context({ canDecide }))).toEqual({
      focusId: 't2',
      action: { type: 'stage', decision: 'accepted' },
    });
    expect(canDecide).toHaveBeenCalledWith('t2', 'accepted');

    canDecide.mockClear();
    expect(reduceReviewKey(state, 'r', context({ canDecide }))).toEqual({ focusId: 't2' });
    expect(canDecide).toHaveBeenCalledWith('t2', 'rejected');
    expect(canDecide).not.toHaveBeenCalledWith('t1', expect.anything());
  });

  it('does not stage when the permission predicate denies it', () => {
    const state = { focusId: 't1', visibleIds: VISIBLE };
    const denied = context({ canDecide: () => false });

    expect(reduceReviewKey(state, 'a', denied)).toEqual({ focusId: 't1' });
    expect(reduceReviewKey(state, 'r', denied)).toEqual({ focusId: 't1' });
    expect(reduceReviewKey(state, 'e', denied)).toEqual({ focusId: 't1' });
  });
});

describe('reduceReviewKey focused actions', () => {
  it('does nothing without a focused thread', () => {
    const state = { focusId: null, visibleIds: VISIBLE };

    expect(reduceReviewKey(state, 'a', context())).toEqual({ focusId: null });
    expect(reduceReviewKey(state, 'r', context())).toEqual({ focusId: null });
    expect(reduceReviewKey(state, 'e', context())).toEqual({ focusId: null });
    expect(reduceReviewKey(state, 'Enter', context())).toEqual({ focusId: null });
  });

  it('opens the reply editor on Enter', () => {
    const state = { focusId: 't3', visibleIds: VISIBLE };

    expect(reduceReviewKey(state, 'Enter', context())).toEqual({
      focusId: 't3',
      action: { type: 'reply' },
    });
  });

  it('ignores unrelated keys', () => {
    const state = { focusId: 't2', visibleIds: VISIBLE };

    expect(reduceReviewKey(state, 'x', context())).toEqual({ focusId: 't2' });
    expect(reduceReviewKey(state, 'Escape', context())).toEqual({ focusId: 't2' });
  });
});

describe('reduceReviewKey typing guard', () => {
  it('ignores every key while the user types in an input', () => {
    const typing = context({ isTyping: true });
    const canDecide = vi.fn(() => true);
    const state = { focusId: 't2', visibleIds: VISIBLE };

    for (const key of ['j', 'k', 'a', 'r', 'e', 'Enter']) {
      expect(reduceReviewKey(state, key, { ...typing, canDecide })).toEqual({
        focusId: 't2',
      });
    }
    expect(canDecide).not.toHaveBeenCalled();
  });
});
