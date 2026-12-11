/**
 * Shared comment-target store for the fixed right comment strip.
 *
 * The active-gutter plugin reports the range the caret or selection covers
 * while the editor has focus. The strip subscribes through
 * {@link useCommentTarget} and positions its button at the reported viewport
 * top without touching the editor document or its selection.
 */

import { useSyncExternalStore } from 'react';

/** Comment entry point reported by a focused editor. */
export interface CommentTarget {
  /** Manuscript-relative file the target belongs to. */
  file: string;
  /** Viewport top of the target range, in CSS pixels. */
  top: number;
  /** Publish the pending comment for the reported range. */
  trigger: () => void;
}

let current: CommentTarget | null = null;

const listeners = new Set<() => void>();

/**
 * Subscribe to store changes for {@link useSyncExternalStore}.
 *
 * @param listener - Callback invoked after every change.
 * @returns Unsubscribe function.
 */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Read the current target snapshot for {@link useSyncExternalStore}.
 *
 * @returns The reported target, or null when no editor is focused.
 */
function getSnapshot(): CommentTarget | null {
  return current;
}

/**
 * Publish the active comment target, or clear it with null.
 *
 * @param target - Target reported by the focused editor, or null on blur.
 * @returns Nothing.
 */
export function setCommentTarget(target: CommentTarget | null): void {
  if (target === current) {
    return;
  }
  current = target;
  for (const listener of listeners) {
    listener();
  }
}

/**
 * Restore the initial store state. Test helper only.
 *
 * @returns Nothing.
 */
export function resetCommentTarget(): void {
  setCommentTarget(null);
}

/**
 * Subscribe to the active comment target.
 *
 * @returns The target of the focused editor, or null on blur.
 */
export function useCommentTarget(): CommentTarget | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
