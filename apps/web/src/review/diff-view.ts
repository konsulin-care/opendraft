/**
 * Read-only review diff view built on `@milkdown/plugin-diff`.
 *
 * The editor document holds the base text. Starting a review passes the
 * proposal head markdown to the diff plugin, which renders block diffs and
 * locks editing while the review is active. The accept/reject controls of the
 * component are hidden through the `od-diff-readonly` root marker, because a
 * review diff is informational: decisions are made through threads.
 */

import { diff, startDiffReviewCmd, clearDiffReviewCmd } from '@milkdown/kit/plugin/diff';
import { diffComponent } from '@milkdown/kit/component/diff';
import { callCommand } from '@milkdown/kit/utils';
import type { Editor } from '@milkdown/kit/core';

/** Class that marks a diff root as read-only and hides its controls. */
export const DIFF_READONLY_CLASS = 'od-diff-readonly';

/** Class plugin-diff adds to inserted text and inserted block widgets. */
export const DIFF_ADDED_CLASS = 'milkdown-diff-added';

/** Class plugin-diff adds to deleted text and deleted block nodes. */
export const DIFF_REMOVED_CLASS = 'milkdown-diff-removed';

/** Minimal host exposing the Milkdown editor, as Crepe does. */
export interface DiffEditorHost {
  /** Editor the diff plugins register on. */
  editor: Editor;
}

/**
 * Register the diff plugins on a Crepe editor.
 *
 * Call this before `crepe.create()` so the plugin state and decorations are
 * part of the initial editor configuration.
 *
 * @param host - Crepe-like host whose editor accepts plugins.
 */
export function registerDiffView(host: DiffEditorHost): void {
  host.editor.use(diff).use(diffComponent);
}

/**
 * Start a read-only diff against the markdown currently in the editor.
 *
 * The editor document is the base; `headMarkdown` is the reviewed version.
 * When a root is given it is marked with `od-diff-readonly` so the stylesheet
 * hides the accept/reject controls.
 *
 * @param editor - Editor holding the base text.
 * @param headMarkdown - Reviewed markdown to diff against the base.
 * @param root - Optional diff root to mark read-only.
 * @returns Whether the plugin started the review.
 */
export function startDiffReview(
  editor: Editor,
  headMarkdown: string,
  root?: HTMLElement,
): boolean {
  const started = editor.action(callCommand(startDiffReviewCmd.key, headMarkdown));
  if (started && root !== undefined) markDiffReadonly(root);
  return started;
}

/**
 * Stop the active diff review and return the editor to the base text.
 *
 * @param editor - Editor with an active diff review.
 * @returns Whether the plugin cleared the review.
 */
export function clearDiffReview(editor: Editor): boolean {
  return editor.action(callCommand(clearDiffReviewCmd.key));
}

/**
 * Mark a diff root as read-only.
 *
 * The marker class only changes presentation: the diff plugin already locks
 * editing while its review is active. It hides the component's accept/reject
 * controls, which this review flow does not use.
 *
 * @param root - Diff root element.
 * @returns The same root, for chaining.
 */
export function markDiffReadonly(root: HTMLElement): HTMLElement {
  root.classList.add(DIFF_READONLY_CLASS);
  return root;
}

/**
 * Check whether a root currently renders any diff marks.
 *
 * @param root - Diff root element.
 * @returns True when inserted or deleted content is rendered.
 */
export function hasDiffMarks(root: HTMLElement): boolean {
  return root.querySelector(`.${DIFF_ADDED_CLASS}, .${DIFF_REMOVED_CLASS}`) !== null;
}
