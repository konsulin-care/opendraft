/**
 * ProseMirror decorations for review threads and suggestions. Ranges reach
 * the editor through a meta transaction, so the document never carries review
 * marks. Collapsed thread ranges become a caret widget; overlaps get a capped
 * depth class. Suggestion replacements may render a `¶` marker.
 */
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { EditorState, EditorStateConfig, Transaction } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import { buildThreadCountDecorations } from './margin-counts';
import { dispatchToView } from '../block-editor/editor-liveness';
import type { ParagraphThreadCount } from './margin-counts';
export { THREAD_COUNT_CLASS } from './margin-counts';
export type { ParagraphThreadCount } from './margin-counts';
export const THREAD_CLASS = 'od-thread';
export const SUGGEST_DEL_CLASS = 'od-suggest-del';
export const SUGGEST_INS_CLASS = 'od-suggest-ins';
export const SUGGEST_MARKER_CLASS = 'od-suggest-marker';
export const SUGGEST_STRIKE_CLASS = 'od-suggest-strike';
export const PARAGRAPH_MARK = '¶';
export const ACTIVE_CLASS = 'od-thread--active';
export const OUTDATED_CLASS = 'od-thread--outdated';
export const CARET_CLASS = 'od-thread-caret';
export const MAX_DEPTH = 3;
export const reviewPluginKey = new PluginKey('review-decorations');
export interface ReviewRange {
  threadId: string;
  from: number;
  to: number;
  outdated: boolean;
  active?: boolean;
}
export interface SuggestionRange {
  threadId: string;
  from: number;
  to: number;
  replace: string;
  own?: boolean;
  active?: boolean;
}
interface ReviewInputs {
  ranges: ReviewRange[];
  counts: ParagraphThreadCount[];
  suggestions: SuggestionRange[];
  activeThreadId: string | null;
}
export interface ReviewDecorationState extends ReviewInputs {
  decorations: DecorationSet;
}
type ReviewMeta =
  | { type: 'SET_REVIEW_RANGES'; ranges: ReviewRange[] }
  | { type: 'SET_THREAD_COUNTS'; counts: ParagraphThreadCount[] }
  | { type: 'SET_SUGGESTIONS'; suggestions: SuggestionRange[] }
  | { type: 'SET_ACTIVE_THREAD'; threadId: string | null };
/** Build the capped `od-thread--depth-N` class for an overlap depth. */
export function depthClass(depth: number): string {
  return `od-thread--depth-${Math.min(Math.max(depth, 1), MAX_DEPTH)}`;
}
/** Test whether two spans overlap; a collapsed span is an insertion point. */
function overlaps(a: { from: number; to: number }, b: { from: number; to: number }): boolean {
  if (a.from === a.to) return b.from <= a.from && a.from <= b.to;
  if (b.from === b.to) return a.from <= b.from && b.from <= a.to;
  return a.from < b.to && b.from < a.to;
}
/** Assign a one-based overlap depth to each span, based on earlier spans. */
function computeDepths(spans: readonly { from: number; to: number }[]): number[] {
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
  return Decoration.widget(
    pos,
    () => {
      const span = document.createElement('span');
      span.className = classes;
      span.setAttribute('data-thread-id', range.threadId);
      return span;
    },
    {
      class: classes,
      'data-thread-id': range.threadId,
      threadId: range.threadId,
      outdated: range.outdated,
      key: `od-caret-${range.threadId}`,
    },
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
/** Build the insertion widget for a suggestion's replacement text. */
function toInsertDecoration(pos: number, suggestion: SuggestionRange): Decoration {
  const hasBreak = /\n\s*\n/.test(suggestion.replace);
  const text = hasBreak
    ? suggestion.replace.replace(/\n\s*\n/g, ` ${PARAGRAPH_MARK} `)
    : suggestion.replace;
  return Decoration.widget(
    pos,
    () => {
      const span = document.createElement('span');
      span.className = SUGGEST_INS_CLASS;
      span.setAttribute('data-thread-id', suggestion.threadId);
      span.textContent = text;
      if (hasBreak) {
        const marker = document.createElement('span');
        marker.className = SUGGEST_MARKER_CLASS;
        marker.textContent = PARAGRAPH_MARK;
        span.append(marker);
      }
      return span;
    },
    {
      class: SUGGEST_INS_CLASS,
      text,
      replace: suggestion.replace,
      marker: hasBreak ? PARAGRAPH_MARK : null,
      'data-thread-id': suggestion.threadId,
      threadId: suggestion.threadId,
      key: `od-suggest-ins-${suggestion.threadId}-${suggestion.replace}`,
    },
  );
}
/**
 * Build decorations for review suggestions. An own or focused suggestion is
 * expanded: exact text struck through and the replacement appended as a
 * widget. Another author's unfocused suggestion only gets a strikethrough.
 *
 * @param doc - Document the decorations belong to.
 * @param suggestions - Suggestions to render.
 * @returns DecorationSet with deletion, insertion and marker decorations.
 */
export function buildSuggestionDecorations(
  doc: PmNode,
  suggestions: SuggestionRange[],
): DecorationSet {
  const size = doc.content.size;
  const decorations: Decoration[] = [];
  for (const suggestion of suggestions) {
    if (suggestion.from < 0 || suggestion.from > size) continue;
    const from = Math.max(0, Math.min(suggestion.from, size));
    const to = Math.max(from, Math.min(suggestion.to, size));
    const expanded = suggestion.own === true || suggestion.active === true;
    const classes = expanded ? SUGGEST_DEL_CLASS : SUGGEST_STRIKE_CLASS;
    if (to > from) {
      decorations.push(
        Decoration.inline(
          from,
          to,
          { class: classes, 'data-thread-id': suggestion.threadId },
          { threadId: suggestion.threadId, own: suggestion.own === true },
        ),
      );
    }
    if (expanded) decorations.push(toInsertDecoration(to, suggestion));
  }
  return DecorationSet.create(doc, decorations);
}
/** Build a plugin state from its inputs. */
function nextState(doc: PmNode, inputs: ReviewInputs): ReviewDecorationState {
  const decorations = buildReviewDecorations(doc, inputs.ranges, inputs.activeThreadId)
    .add(doc, buildThreadCountDecorations(doc, inputs.counts).find())
    .add(doc, buildSuggestionDecorations(doc, inputs.suggestions).find());
  return { ...inputs, decorations };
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
/** Read the rendered suggestions from an editor state. */
export function getSuggestions(state: EditorState): SuggestionRange[] {
  const pluginState = reviewPluginKey.getState(state) as ReviewDecorationState | null;
  return pluginState?.suggestions ?? [];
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
 * @param initialSuggestions - Suggestions to render before the first update.
 * @returns ProseMirror plugin holding the review decoration set.
 */
export function createReviewPlugin(
  initialRanges: ReviewRange[] = [],
  initialCounts: ParagraphThreadCount[] = [],
  initialActiveThread: string | null = null,
  initialSuggestions: SuggestionRange[] = [],
): Plugin {
  const init: ReviewInputs = {
    ranges: initialRanges,
    counts: initialCounts,
    suggestions: initialSuggestions,
    activeThreadId: initialActiveThread,
  };
  return new Plugin({
    key: reviewPluginKey,
    state: {
      init: (_config: EditorStateConfig, state: EditorState): ReviewDecorationState =>
        nextState(state.doc, init),
      apply: (tr: Transaction, prev: ReviewDecorationState): ReviewDecorationState => {
        const meta = tr.getMeta(reviewPluginKey) as ReviewMeta | undefined;
        if (meta?.type === 'SET_REVIEW_RANGES') return nextState(tr.doc, { ...prev, ranges: meta.ranges });
        if (meta?.type === 'SET_THREAD_COUNTS') return nextState(tr.doc, { ...prev, counts: meta.counts });
        if (meta?.type === 'SET_SUGGESTIONS') return nextState(tr.doc, { ...prev, suggestions: meta.suggestions });
        if (meta?.type === 'SET_ACTIVE_THREAD') return nextState(tr.doc, { ...prev, activeThreadId: meta.threadId });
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
  dispatchToView(view, view.state.tr.setMeta(reviewPluginKey, meta));
}
/** Replace the review decorations on an editor view. */
export function setReviewRanges(view: EditorView, ranges: ReviewRange[]): void {
  dispatchMeta(view, { type: 'SET_REVIEW_RANGES', ranges });
}
/** Replace the paragraph thread counts on an editor view. */
export function setThreadCounts(view: EditorView, counts: ParagraphThreadCount[]): void {
  dispatchMeta(view, { type: 'SET_THREAD_COUNTS', counts });
}
/** Replace the rendered suggestions on an editor view. */
export function setSuggestions(view: EditorView, suggestions: SuggestionRange[]): void {
  dispatchMeta(view, { type: 'SET_SUGGESTIONS', suggestions });
}
/** Focus one thread, or clear the focus with null. */
export function setActiveThread(view: EditorView, threadId: string | null): void {
  dispatchMeta(view, { type: 'SET_ACTIVE_THREAD', threadId });
}
