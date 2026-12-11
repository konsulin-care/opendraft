/**
 * Comment command shared by the Crepe selection toolbar and the block
 * review wiring.
 *
 * The block body registers one handler for its ProseMirror view when the
 * editor mounts; the toolbar item triggers it with the captured view. A
 * WeakMap keeps the registry per view so unmounted editors leave no entry
 * behind.
 */

import type { EditorView } from '@milkdown/kit/prose/view';

/** Opens the review composer for a view's current selection. */
export type CommentHandler = (view: EditorView) => void;

const handlers = new WeakMap<EditorView, CommentHandler>();

/**
 * Register the comment handler of one editor view.
 *
 * @param view - ProseMirror view the handler belongs to.
 * @param handler - Called by {@link triggerComment} for this view.
 * @returns An unsubscribe function that removes this handler.
 */
export function registerCommentHandler(view: EditorView, handler: CommentHandler): () => void {
  handlers.set(view, handler);
  return () => {
    if (handlers.get(view) === handler) handlers.delete(view);
  };
}

/**
 * Run the comment handler registered for a view, if any.
 *
 * @param view - ProseMirror view whose selection should be commented on.
 */
export function triggerComment(view: EditorView): void {
  handlers.get(view)?.(view);
}
