/**
 * Comment-target store tests: setCommentTarget publishes the active target to
 * every useCommentTarget subscriber, and null clears it again.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { resetCommentTarget, setCommentTarget, useCommentTarget } from './comment-target';
import type { CommentTarget } from './comment-target';

const trigger = vi.fn();
const target: CommentTarget = { file: 'blocks/methods.qmd', top: 120, trigger };

afterEach(resetCommentTarget);

describe('comment target store', () => {
  it('publishes a target to subscribers and clears it with null', () => {
    const first = renderHook(() => useCommentTarget());
    const second = renderHook(() => useCommentTarget());
    expect(first.result.current).toBeNull();
    expect(second.result.current).toBeNull();

    act(() => setCommentTarget(target));

    expect(first.result.current).toBe(target);
    expect(second.result.current).toBe(target);

    act(() => setCommentTarget(null));

    expect(first.result.current).toBeNull();
    expect(second.result.current).toBeNull();
  });

  it('keeps the published trigger callable', () => {
    const { result } = renderHook(() => useCommentTarget());

    act(() => setCommentTarget(target));
    result.current?.trigger();

    expect(trigger).toHaveBeenCalledTimes(1);
  });
});
