/**
 * ProseMirror decorations for review threads.
 *
 * Thread ranges reach the editor through a meta transaction, so the document
 * itself never carries review marks. Each range becomes one inline
 * decoration tagged with its thread id, which the review margin reads to
 * draw count bubbles and to highlight the anchored text.
 */

import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { EditorState, EditorStateConfig, Transaction } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { Node as PmNode } from '@milkdown/kit/prose/model';

/** Base class applied to every review-thread decoration. */
export const THREAD_CLASS = 'od-thread';

/** Extra class applied to a thread decoration that is out of date. */
export const OUTDATED_CLASS = 'od-thread--outdated';

/** PluginKey for the review decoration plugin. */
export const reviewPluginKey = new PluginKey('review-decorations');

/** A resolved review thread range in editor positions. */
export interface ReviewRange {
  /** Stable thread identifier, rendered as `data-thread-id`. */
  threadId: string;
  /** Inclusive start position in the document. */
  from: number;
  /** Exclusive end position in the document. */
  to: number;
  /** True when the anchor could only be approximated. */
  outdated: boolean;
}

/** Plugin state: the current ranges and their decorations. */
export interface ReviewDecorationState {
  /** Ranges the decorations were built from. */
  ranges: ReviewRange[];
  /** Decorations rendered for the current document. */
  decorations: DecorationSet;
}

/** Meta payload accepted by the plugin. */
interface SetReviewRangesMeta {
  type: 'SET_REVIEW_RANGES';
  ranges: ReviewRange[];
}

/**
 * Build the class attribute for a review decoration.
 *
 * @param outdated - Whether the thread anchor is outdated.
 * @returns Space-separated class list.
 */
function threadClass(outdated: boolean): string {
  return outdated ? `${THREAD_CLASS} ${OUTDATED_CLASS}` : THREAD_CLASS;
}

/**
 * Clamp a range to the document and turn it into an inline decoration.
 *
 * Ranges outside the document or collapsed to an empty span produce no
 * decoration; insertion-point threads are drawn by the margin instead.
 *
 * @param doc - Document the decorations belong to.
 * @param range - Review range to draw.
 * @returns The inline decoration, or null when the range cannot be drawn.
 */
function toDecoration(doc: PmNode, range: ReviewRange): Decoration | null {
  const size = doc.content.size;
  const from = Math.max(0, Math.min(range.from, size));
  const to = Math.max(0, Math.min(range.to, size));
  if (to <= from) return null;

  return Decoration.inline(
    from,
    to,
    {
      class: threadClass(range.outdated),
      'data-thread-id': range.threadId,
    },
    { threadId: range.threadId, outdated: range.outdated },
  );
}

/**
 * Build inline decorations for a set of review thread ranges.
 *
 * @param doc - Document the decorations belong to.
 * @param ranges - Review ranges to decorate.
 * @returns DecorationSet containing one inline decoration per drawable range.
 */
export function buildReviewDecorations(doc: PmNode, ranges: ReviewRange[]): DecorationSet {
  const decorations: Decoration[] = [];
  for (const range of ranges) {
    const decoration = toDecoration(doc, range);
    if (decoration) decorations.push(decoration);
  }
  return DecorationSet.create(doc, decorations);
}

/**
 * Read the review ranges from an editor state.
 *
 * @param state - Editor state that may hold the review plugin.
 * @returns The current ranges, or an empty array when the plugin is absent.
 */
export function getReviewRanges(state: EditorState): ReviewRange[] {
  const pluginState = reviewPluginKey.getState(state) as ReviewDecorationState | null;
  return pluginState?.ranges ?? [];
}

/**
 * Read the review decorations from an editor state.
 *
 * @param state - Editor state that may hold the review plugin.
 * @returns The current decoration set, or the empty set when absent.
 */
export function getReviewDecorations(state: EditorState): DecorationSet {
  const pluginState = reviewPluginKey.getState(state) as ReviewDecorationState | null;
  return pluginState?.decorations ?? DecorationSet.empty;
}

/**
 * Create the review decoration plugin.
 *
 * @param initialRanges - Ranges to decorate before the first update.
 * @returns ProseMirror plugin holding the review decoration set.
 */
export function createReviewPlugin(initialRanges: ReviewRange[] = []): Plugin {
  return new Plugin({
    key: reviewPluginKey,
    state: {
      init: (_config: EditorStateConfig, state: EditorState): ReviewDecorationState => ({
        ranges: initialRanges,
        decorations: buildReviewDecorations(state.doc, initialRanges),
      }),
      apply: (
        tr: Transaction,
        prev: ReviewDecorationState,
      ): ReviewDecorationState => {
        const meta = tr.getMeta(reviewPluginKey) as SetReviewRangesMeta | undefined;
        if (meta?.type === 'SET_REVIEW_RANGES') {
          return {
            ranges: meta.ranges,
            decorations: buildReviewDecorations(tr.doc, meta.ranges),
          };
        }
        if (!tr.docChanged) return prev;
        return {
          ranges: prev.ranges,
          decorations: prev.decorations.map(tr.mapping, tr.doc),
        };
      },
    },
    props: {
      decorations: (state) => getReviewDecorations(state),
    },
  });
}

/**
 * Replace the review decorations on an editor view.
 *
 * Dispatches a meta transaction, so the document, its history and its
 * selection are left untouched.
 *
 * @param view - Editor view to update.
 * @param ranges - Review ranges to decorate.
 */
export function setReviewRanges(view: EditorView, ranges: ReviewRange[]): void {
  if (view.isDestroyed) return;
  const meta: SetReviewRangesMeta = { type: 'SET_REVIEW_RANGES', ranges };
  view.dispatch(view.state.tr.setMeta(reviewPluginKey, meta));
}
