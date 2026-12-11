/**
 * Pending comment highlight for the block editor.
 *
 * While a comment is being composed, the selection it was opened on stays
 * marked with `od-pending-comment`. The shared review-sidebar store is the
 * single source of truth, so a block only highlights a range that belongs to
 * its own file.
 */

import { useEffect } from 'react';
import type { RefObject } from 'react';
import type { Editor } from '@milkdown/kit/core';
import { editorViewCtx } from '@milkdown/kit/core';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { EditorState, Transaction } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import { useReviewSidebar } from './review-sidebar-store';
import { dispatchToView } from '../block-editor/editor-liveness';
import type { PendingComment } from './review-sidebar-store';

/** Class the pending range carries. */
export const PENDING_HIGHLIGHT_CLASS = 'od-pending-comment';

/** Plugin key of the pending highlight. */
export const pendingHighlightKey = new PluginKey('od-pending-highlight');

/** One editor range, in ProseMirror positions. */
export interface PendingRange {
  /** Start position. */
  from: number;
  /** End position. */
  to: number;
}

/** Plugin state holding the pending range and its decorations. */
export interface PendingHighlightState {
  /** Highlighted range, or null when nothing is pending. */
  range: PendingRange | null;
  /** Rendered decorations for the range. */
  decorations: DecorationSet;
}

/** Build the decoration set for one range, clamped to the document. */
function buildDecorations(doc: PmNode, range: PendingRange | null): DecorationSet {
  if (range === null) return DecorationSet.empty;
  const size = doc.content.size;
  if (range.from < 0 || range.from > size) return DecorationSet.empty;
  const from = Math.max(0, Math.min(range.from, size));
  const to = Math.max(from, Math.min(range.to, size));
  if (to <= from) return DecorationSet.empty;
  return DecorationSet.create(doc, [
    Decoration.inline(from, to, { class: PENDING_HIGHLIGHT_CLASS }),
  ]);
}

/** Build the next plugin state from a range. */
function nextState(doc: PmNode, range: PendingRange | null): PendingHighlightState {
  return { range, decorations: buildDecorations(doc, range) };
}

/**
 * Read the highlighted range from an editor state.
 *
 * @param state - Editor state carrying the pending highlight plugin.
 * @returns The pending range, or null when nothing is highlighted.
 */
export function getPendingRange(state: EditorState): PendingRange | null {
  const pluginState = pendingHighlightKey.getState(state) as PendingHighlightState | null;
  return pluginState?.range ?? null;
}

/**
 * Read the pending highlight decorations from an editor state.
 *
 * @param state - Editor state carrying the pending highlight plugin.
 * @returns The rendered decoration set.
 */
export function getPendingHighlight(state: EditorState): DecorationSet {
  const pluginState = pendingHighlightKey.getState(state) as PendingHighlightState | null;
  return pluginState?.decorations ?? DecorationSet.empty;
}

/**
 * Create the pending highlight plugin.
 *
 * @param range - Range to highlight before the first update, if any.
 * @returns ProseMirror plugin holding the pending decoration set.
 */
export function createPendingHighlightPlugin(range: PendingRange | null = null): Plugin {
  return new Plugin({
    key: pendingHighlightKey,
    state: {
      init: (_config, state: EditorState): PendingHighlightState => nextState(state.doc, range),
      apply: (tr: Transaction, prev: PendingHighlightState): PendingHighlightState => {
        const meta = tr.getMeta(pendingHighlightKey) as PendingRange | null | undefined;
        if (meta !== undefined) return nextState(tr.doc, meta);
        if (!tr.docChanged) return prev;
        return { ...prev, decorations: prev.decorations.map(tr.mapping, tr.doc) };
      },
    },
    props: {
      decorations: (state) => getPendingHighlight(state),
    },
  });
}

/**
 * Replace the pending highlight on an editor view. Passing null clears it.
 *
 * @param view - ProseMirror view to decorate.
 * @param range - Range to highlight, or null to clear the highlight.
 * @returns Nothing.
 */
export function setPendingHighlight(view: EditorView, range: PendingRange | null): void {
  dispatchToView(view, view.state.tr.setMeta(pendingHighlightKey, range));
}

/**
 * Pick the range a block should highlight for a pending comment.
 *
 * @param pending - Pending comment from the shared store, or null.
 * @param file - Manuscript-relative file of the block asking for a range.
 * @returns The range when the pending comment targets this file, else null.
 */
export function pendingRangeFor(
  pending: PendingComment | null,
  file: string,
): PendingRange | null {
  if (pending === null || pending.range === undefined || pending.file !== file) return null;
  return pending.range;
}

/** Options of {@link usePendingHighlight}. */
export interface UsePendingHighlightOptions {
  /** Whether the block editor finished mounting. */
  ready: boolean;
  /** Editor holding the pending highlight plugin. */
  editorRef: RefObject<Editor | null>;
  /** Manuscript-relative file of the block. */
  file: string;
}

/**
 * Keep one block editor's pending highlight in sync with the shared store.
 *
 * @param options - See {@link UsePendingHighlightOptions}.
 * @returns Nothing.
 */
export function usePendingHighlight(options: UsePendingHighlightOptions): void {
  const { ready, editorRef, file } = options;
  const { pending } = useReviewSidebar();
  useEffect(() => {
    if (!ready) return undefined;
    const editor = editorRef.current;
    if (editor === null) return undefined;
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    setPendingHighlight(view, pendingRangeFor(pending, file));
    return () => setPendingHighlight(view, null);
  }, [ready, editorRef, file, pending]);
}
