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
import { buildThreadCountDecorations } from './margin-counts';
import type { ParagraphThreadCount } from './margin-counts';

export { THREAD_COUNT_CLASS } from './margin-counts';
export type { ParagraphThreadCount } from './margin-counts';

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

/** Plugin state: ranges, paragraph counts and their decorations. */
export interface ReviewDecorationState {
  /** Ranges the inline decorations were built from. */
  ranges: ReviewRange[];
  /** Paragraph counts the widget decorations were built from. */
  counts: ParagraphThreadCount[];
  /** All decorations rendered for the current document. */
  decorations: DecorationSet;
}

/** Meta payload that replaces the review ranges. */
interface SetReviewRangesMeta {
  type: 'SET_REVIEW_RANGES';
  ranges: ReviewRange[];
}

/** Meta payload that replaces the paragraph thread counts. */
interface SetThreadCountsMeta {
  type: 'SET_THREAD_COUNTS';
  counts: ParagraphThreadCount[];
}

/** Meta payloads accepted by the plugin. */
type ReviewMeta = SetReviewRangesMeta | SetThreadCountsMeta;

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
 * Build all review decorations: inline thread ranges plus count widgets.
 *
 * @param doc - Document the decorations belong to.
 * @param ranges - Review ranges to decorate.
 * @param counts - Paragraph counts to draw as widgets.
 * @returns Combined decoration set for the review plugin.
 */
function buildAllDecorations(
  doc: PmNode,
  ranges: ReviewRange[],
  counts: ParagraphThreadCount[],
): DecorationSet {
  return buildReviewDecorations(doc, ranges).add(
    doc,
    buildThreadCountDecorations(doc, counts).find(),
  );
}

/**
 * Read the paragraph thread counts from an editor state.
 *
 * @param state - Editor state that may hold the review plugin.
 * @returns The current counts, or an empty array when the plugin is absent.
 */
export function getThreadCounts(state: EditorState): ParagraphThreadCount[] {
  const pluginState = reviewPluginKey.getState(state) as ReviewDecorationState | null;
  return pluginState?.counts ?? [];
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
 * @param initialCounts - Paragraph thread counts to draw before the first update.
 * @returns ProseMirror plugin holding the review decoration set.
 */
export function createReviewPlugin(
  initialRanges: ReviewRange[] = [],
  initialCounts: ParagraphThreadCount[] = [],
): Plugin {
  return new Plugin({
    key: reviewPluginKey,
    state: {
      init: (_config: EditorStateConfig, state: EditorState): ReviewDecorationState => ({
        ranges: initialRanges,
        counts: initialCounts,
        decorations: buildAllDecorations(state.doc, initialRanges, initialCounts),
      }),
      apply: (
        tr: Transaction,
        prev: ReviewDecorationState,
      ): ReviewDecorationState => {
        const meta = tr.getMeta(reviewPluginKey) as ReviewMeta | undefined;
        if (meta?.type === 'SET_REVIEW_RANGES') {
          return {
            ranges: meta.ranges,
            counts: prev.counts,
            decorations: buildAllDecorations(tr.doc, meta.ranges, prev.counts),
          };
        }
        if (meta?.type === 'SET_THREAD_COUNTS') {
          return {
            ranges: prev.ranges,
            counts: meta.counts,
            decorations: buildAllDecorations(tr.doc, prev.ranges, meta.counts),
          };
        }
        if (!tr.docChanged) return prev;
        return {
          ranges: prev.ranges,
          counts: prev.counts,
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

/**
 * Replace the paragraph thread counts on an editor view.
 *
 * Dispatching a meta transaction keeps the document and its history intact.
 *
 * @param view - Editor view to update.
 * @param counts - Paragraph counts to draw as widgets.
 */
export function setThreadCounts(view: EditorView, counts: ParagraphThreadCount[]): void {
  if (view.isDestroyed) return;
  const meta: SetThreadCountsMeta = { type: 'SET_THREAD_COUNTS', counts };
  view.dispatch(view.state.tr.setMeta(reviewPluginKey, meta));
}
