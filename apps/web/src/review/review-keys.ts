/**
 * Keyboard navigation and staging commands of the review sidebar.
 *
 * The reducer is pure: it takes the current focus and the visible thread ids,
 * a pressed key and the caller context (typing state plus a permission
 * predicate) and returns the next focus together with an optional action the
 * caller has to perform. Nothing is staged here; the caller applies the
 * decision and re-renders.
 */

import type { ReviewDecision } from '@opendraft/review';

/** Focus state the reducer starts from. */
export interface ReviewKeyState {
  /** Id of the focused thread, or `null` when nothing is focused. */
  focusId: string | null;
  /** Ids of the threads currently visible, in reading order. */
  visibleIds: readonly string[];
}

/** Caller context the reducer needs to decide on a key press. */
export interface ReviewKeyContext {
  /** True while the user types in an input, textarea or contenteditable. */
  isTyping: boolean;
  /**
   * Permission predicate: tells whether a decision may be recorded on a
   * thread. Unauthorized decisions are not staged.
   */
  canDecide: (threadId: string, decision: ReviewDecision) => boolean;
}

/** Action the caller has to perform after a key press. */
export type ReviewKeyAction =
  | { type: 'stage'; decision: ReviewDecision }
  | { type: 'reply' };

/** Result of {@link reduceReviewKey}. */
export interface ReviewKeyResult {
  /** Focus after the key press; unchanged when the key did nothing. */
  focusId: string | null;
  /** Work the caller performs on the focused thread, if any. */
  action?: ReviewKeyAction;
}

/** Decisions staged by the single-letter keys. */
const DECISION_KEYS: ReadonlyMap<string, ReviewDecision> = new Map<
  string,
  ReviewDecision
>([
  ['a', 'accepted'],
  ['r', 'rejected'],
  ['e', 'resolved'],
]);

/**
 * Move focus to the previous or next visible thread.
 *
 * The focus wraps around, so `j` on the last thread goes back to the first and
 * `k` on the first goes to the last. A focus that is not part of the visible
 * list (filtered out or stale) restarts at the corresponding end.
 *
 * @param state - Current focus and visible thread ids.
 * @param step - `1` for next, `-1` for previous.
 * @returns The id to focus next, or `null` when nothing is visible.
 */
function moveFocus(state: ReviewKeyState, step: 1 | -1): string | null {
  const { visibleIds } = state;
  if (visibleIds.length === 0) return null;
  const index =
    state.focusId === null ? -1 : visibleIds.indexOf(state.focusId);
  if (index === -1) return step === 1 ? visibleIds[0]! : visibleIds.at(-1)!;
  const next = (index + step + visibleIds.length) % visibleIds.length;
  return visibleIds[next]!;
}

/**
 * Reduce one key press of the review list.
 *
 * `j`/`k` move the focus, `a`/`r`/`e` stage accept/reject/resolve on the
 * focused thread when the permission predicate allows it, and `Enter` opens
 * the reply editor. Every key is ignored while the user types in an input or
 * when no thread is focused.
 *
 * @param state - Current focus and visible thread ids.
 * @param key - Pressed key (`KeyboardEvent.key`).
 * @param ctx - Typing state and decision permission predicate.
 * @returns The next focus and, for staging keys, the action to perform.
 */
export function reduceReviewKey(
  state: ReviewKeyState,
  key: string,
  ctx: ReviewKeyContext,
): ReviewKeyResult {
  if (ctx.isTyping) return { focusId: state.focusId };

  if (key === 'j' || key === 'k') {
    return { focusId: moveFocus(state, key === 'j' ? 1 : -1) };
  }
  if (state.focusId === null) return { focusId: state.focusId };

  if (key === 'Enter') {
    return { focusId: state.focusId, action: { type: 'reply' } };
  }

  const decision = DECISION_KEYS.get(key);
  if (decision === undefined) return { focusId: state.focusId };
  if (!ctx.canDecide(state.focusId, decision)) {
    return { focusId: state.focusId };
  }
  return { focusId: state.focusId, action: { type: 'stage', decision } };
}
