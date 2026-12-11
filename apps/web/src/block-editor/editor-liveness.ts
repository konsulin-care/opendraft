/**
 * Editor liveness: whether a block editor's ProseMirror view may still
 * receive transactions.
 *
 * Milkdown's `Editor.destroy()` sets its status to `OnDestroy` before it
 * removes any context slice, and only later destroys the `EditorView`.
 * `EditorView.destroy()` in turn clears `docView` — and with it
 * `isDestroyed` — only after every plugin view is gone, so a view can look
 * alive while `editorState` is already missing. Dispatching in that window
 * throws `Context "editorState" not found` from ProseMirror's state apply,
 * which escapes React's commit and blanks the app. Editor status is the
 * only reliable signal, so every dispatch site asks this module first.
 */
import type { Editor } from '@milkdown/kit/core';
import { EditorStatus } from '@milkdown/kit/core';
import type { Transaction } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';

/** Lifecycle surface of an editor needed to decide liveness. */
export type EditorLiveness = Pick<Editor, 'status'>;

/** Editors owning each tracked view. */
const editorsByView = new WeakMap<EditorView, EditorLiveness>();

/**
 * Remember which editor owns a view so liveness can follow its status.
 *
 * @param view - ProseMirror view of the editor.
 * @param editor - Editor owning the view.
 */
export function trackEditorView(view: EditorView, editor: EditorLiveness): void {
  editorsByView.set(view, editor);
}

/**
 * Report whether a view may still receive a transaction: it is not
 * destroyed and its editor, when known, is fully created.
 *
 * Untracked views fall back to `!view.isDestroyed` so callers that build
 * bare ProseMirror views behave as before.
 *
 * @param view - View to inspect.
 * @returns True when dispatching to the view is safe.
 */
export function isEditorViewLive(view: EditorView): boolean {
  if (view.isDestroyed) return false;
  const editor = editorsByView.get(view);
  return editor === undefined || editor.status === EditorStatus.Created;
}

/**
 * Dispatch a transaction unless the view is tearing down or destroyed.
 *
 * @param view - Target view.
 * @param tr - Transaction to dispatch.
 */
export function dispatchToView(view: EditorView, tr: Transaction): void {
  if (!isEditorViewLive(view)) return;
  view.dispatch(tr);
}
