/**
 * ProseMirror decorations for review threads.
 *
 * Thread ranges reach the editor through a meta transaction, so the document
 * never carries review marks. Each range becomes one inline decoration
 * tagged with its thread id; collapsed ranges (insertion points) become a
 * caret widget, and overlapping ranges get a capped depth class.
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
/** Extra class applied to the focused review thread. */
export const ACTIVE_CLASS = 'od-thread--active';
/** Extra class applied to a thread decoration that is out of date. */
export const OUTDATED_CLASS = 'od-thread--outdated';
/** Class of the widget marking a zero-length (insertion point) thread. */
export const CARET_CLASS = 'od-thread-caret';
/** Highest overlap depth rendered; deeper overlaps reuse this level. */
export const MAX_DEPTH = 3;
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
  /** True when this thread currently has focus. */
  active?: boolean;
}

/** Plugin state: ranges, paragraph counts, focus and their decorations. */
export interface ReviewDecorationState {
  /** Ranges the decorations were built from. */
  ranges: ReviewRange[];
  /** Paragraph counts the widgets were built from. */
  counts: ParagraphThreadCount[];
  /** Thread id currently focused, or null. */
  activeThreadId: string | null;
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
/** Meta payload that focuses or clears a thread. */
interface SetActiveThreadMeta {
  type: 'SET_ACTIVE_THREAD';
  threadId: string | null;
}
/** Meta payloads accepted by the plugin. */
type ReviewMeta = SetReviewRangesMeta | SetThreadCountsMeta | SetActiveThreadMeta;

/** Clamped range positions. */
interface Span {
  /** Clamped inclusive start. */
  from: number;
  /** Clamped exclusive end. */
  to: number;
}

/** Build the capped `od-thread--depth-N` class for an overlap depth. */
export function depthClass(depth: number): string {
  return `od-thread--depth-${Math.min(Math.max(depth, 1), MAX_DEPTH)}`;
}

/** Test whether two spans overlap; a collapsed span is an insertion point. */
function overlaps(a: Span, b: Span): boolean {
  if (a.from === a.to) return b.from <= a.from && a.from <= b.to;
  if (b.from === b.to) return a.from <= b.from && b.from <= a.to;
  return a.from < b.to && b.from < a.to;
}

/** Assign a one-based overlap depth to each span, based on earlier spans. */
function computeDepths(spans: readonly Span[]): number[] {
  return spans.map(
    (span, index) => 1 + spans.slice(0, index).filter((o) => overlaps(o, span)).length,
  );
}

/** Build the class attribute for a review decoration. */
function threadClass(outdated: boolean, depth: number, active: boolean): string {
  const classes = [THREAD_CLASS];
  if (outdated) classes.push(OUTDATED_CLASS);
  if (depth > 1) classes.push(depthClass(depth));
  if (active) classes.push(ACTIVE_CLASS);
  return classes.join(' ');
}

/** Build the caret widget decoration for a zero-length thread range. */
function toCaretDecoration(pos: number, range: ReviewRange, classes: string): Decoration {
  const attrs = { class: classes, 'data-thread-id': range.threadId };
  return Decoration.widget(
    pos,
    () => {
      const span = document.createElement('span');
      span.className = classes;
      span.setAttribute('data-thread-id', range.threadId);
      return span;
    },
    { ...attrs, threadId: range.threadId, outdated: range.outdated, key: `od-caret-${range.threadId}` },
  );
}

/** Turn a range into an inline decoration or, when collapsed, a caret. */
function toDecoration(
  doc: PmNode,
  range: ReviewRange,
  depth: number,
  activeThreadId: string | null,
): Decoration | null {
  const size = doc.content.size;
  if (range.from < 0 || range.from > size) return null;
  const from = Math.max(0, Math.min(range.from, size));
  const to = Math.max(from, Math.min(range.to, size));
  const active = range.active === true || range.threadId === activeThreadId;
  const classes = threadClass(range.outdated, depth, active);
  if (to === from) return toCaretDecoration(from, range, `${classes} ${CARET_CLASS}`);
  return Decoration.inline(
    from,
    to,
    { class: classes, 'data-thread-id': range.threadId },
    { threadId: range.threadId, outdated: range.outdated, active },
  );
}

/** Build inline and caret decorations for a set of review thread ranges. */
export function buildReviewDecorations(
  doc: PmNode,
  ranges: ReviewRange[],
  activeThreadId: string | null = null,
): DecorationSet {
  const size = doc.content.size;
  const spans = ranges.map((range) => ({
    from: Math.max(0, Math.min(range.from, size)),
    to: Math.max(0, Math.min(range.to, size)),
  }));
  const depths = computeDepths(spans);
  const decorations: Decoration[] = [];
  ranges.forEach((range, index) => {
    const decoration = toDecoration(doc, range, depths[index]!, activeThreadId);
    if (decoration) decorations.push(decoration);
  });
  return DecorationSet.create(doc, decorations);
}

/** Build all review decorations: thread ranges plus count widgets. */
function buildAllDecorations(
  doc: PmNode,
  ranges: ReviewRange[],
  counts: ParagraphThreadCount[],
  activeThreadId: string | null,
): DecorationSet {
  return buildReviewDecorations(doc, ranges, activeThreadId).add(
    doc,
    buildThreadCountDecorations(doc, counts).find(),
  );
}

/** Build a plugin state from its inputs. */
function nextState(
  doc: PmNode,
  ranges: ReviewRange[],
  counts: ParagraphThreadCount[],
  activeThreadId: string | null,
): ReviewDecorationState {
  return {
    ranges,
    counts,
    activeThreadId,
    decorations: buildAllDecorations(doc, ranges, counts, activeThreadId),
  };
}

/** Read the paragraph thread counts from an editor state. */
export function getThreadCounts(state: EditorState): ParagraphThreadCount[] {
  const pluginState = reviewPluginKey.getState(state) as ReviewDecorationState | null;
  return pluginState?.counts ?? [];
}

/** Read the review ranges from an editor state. */
export function getReviewRanges(state: EditorState): ReviewRange[] {
  const pluginState = reviewPluginKey.getState(state) as ReviewDecorationState | null;
  return pluginState?.ranges ?? [];
}

/** Read the focused thread id from an editor state, or null. */
export function getActiveThread(state: EditorState): string | null {
  const pluginState = reviewPluginKey.getState(state) as ReviewDecorationState | null;
  return pluginState?.activeThreadId ?? null;
}

/** Read the review decorations from an editor state. */
export function getReviewDecorations(state: EditorState): DecorationSet {
  const pluginState = reviewPluginKey.getState(state) as ReviewDecorationState | null;
  return pluginState?.decorations ?? DecorationSet.empty;
}

/**
 * Create the review decoration plugin.
 *
 * @param initialRanges - Ranges to decorate before the first update.
 * @param initialCounts - Paragraph thread counts to draw before the first update.
 * @param initialActiveThread - Thread to focus before the first update.
 * @returns ProseMirror plugin holding the review decoration set.
 */
export function createReviewPlugin(
  initialRanges: ReviewRange[] = [],
  initialCounts: ParagraphThreadCount[] = [],
  initialActiveThread: string | null = null,
): Plugin {
  return new Plugin({
    key: reviewPluginKey,
    state: {
      init: (_config: EditorStateConfig, state: EditorState): ReviewDecorationState =>
        nextState(state.doc, initialRanges, initialCounts, initialActiveThread),
      apply: (tr: Transaction, prev: ReviewDecorationState): ReviewDecorationState => {
        const meta = tr.getMeta(reviewPluginKey) as ReviewMeta | undefined;
        if (meta?.type === 'SET_REVIEW_RANGES') {
          return nextState(tr.doc, meta.ranges, prev.counts, prev.activeThreadId);
        }
        if (meta?.type === 'SET_THREAD_COUNTS') {
          return nextState(tr.doc, prev.ranges, meta.counts, prev.activeThreadId);
        }
        if (meta?.type === 'SET_ACTIVE_THREAD') {
          return nextState(tr.doc, prev.ranges, prev.counts, meta.threadId);
        }
        if (!tr.docChanged) return prev;
        return { ...prev, decorations: prev.decorations.map(tr.mapping, tr.doc) };
      },
    },
    props: {
      decorations: (state) => getReviewDecorations(state),
    },
  });
}

/** Dispatch a review meta transaction without touching document or history. */
function dispatchMeta(view: EditorView, meta: ReviewMeta): void {
  if (view.isDestroyed) return;
  view.dispatch(view.state.tr.setMeta(reviewPluginKey, meta));
}

/** Replace the review decorations on an editor view. */
export function setReviewRanges(view: EditorView, ranges: ReviewRange[]): void {
  dispatchMeta(view, { type: 'SET_REVIEW_RANGES', ranges });
}

/** Replace the paragraph thread counts on an editor view. */
export function setThreadCounts(view: EditorView, counts: ParagraphThreadCount[]): void {
  dispatchMeta(view, { type: 'SET_THREAD_COUNTS', counts });
}

/** Focus one thread, or clear the focus with null. */
export function setActiveThread(view: EditorView, threadId: string | null): void {
  dispatchMeta(view, { type: 'SET_ACTIVE_THREAD', threadId });
}
