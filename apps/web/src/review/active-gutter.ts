/**
 * Gutter comment button for the paragraph holding the caret.
 *
 * The plugin draws exactly one widget button at the end of the active text
 * block while the editor has focus. Clicking it reports the whole paragraph
 * range, which the block review wiring turns into a raw-text anchor. The
 * button only exists in the plugin's decoration set: it never touches the
 * document, its history or its selection.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessageSquarePlus } from 'lucide-react';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { EditorState, Transaction } from '@milkdown/kit/prose/state';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import type { EditorView } from '@milkdown/kit/prose/view';
import { cpToUtf16, utf16ToCp } from '@opendraft/review';
import type { CapturedAnchor } from '@opendraft/review';

import { anchorFromCanonical } from './selection-anchor';
import { setReviewRanges } from './review-decorations';
import type { ReviewRange } from './review-decorations';
import { buildSourceMap } from './source-map';
import type { SourceMap } from './source-map';

/** CSS class of the active-line comment button. */
export const COMMENT_GUTTER_CLASS = 'od-comment-gutter';

/** Plugin key of the active gutter plugin. */
export const activeGutterPluginKey = new PluginKey<ActiveGutterState>('od-active-gutter');

/** A text block range in editor positions. */
export interface ActiveParagraph {
  /** Inclusive start position of the text block content. */
  from: number;
  /** Exclusive end position of the text block content. */
  to: number;
}

/** Plugin state: focus plus the text block holding the caret. */
export interface ActiveGutterState {
  /** True while the editor owns focus. */
  focused: boolean;
  /** Text block holding the caret, or null when none is active. */
  paragraph: ActiveParagraph | null;
}

/** Called when the gutter button is pressed. */
export type ActiveGutterHandler = (view: EditorView, paragraph: ActiveParagraph) => void;

/** Options of {@link createActiveGutterPlugin}. */
export interface ActiveGutterOptions {
  /** Receives the view and the whole paragraph the button was drawn for. */
  onComment: ActiveGutterHandler;
}

/** Meta payload that records the editor focus state. */
interface SetFocusMeta {
  type: 'SET_FOCUS';
  focused: boolean;
}

/** Find the text block containing an editor position. */
function paragraphAt(doc: PmNode, pos: number): ActiveParagraph | null {
  const size = doc.content.size;
  if (size === 0) return null;
  const safe = Math.max(1, Math.min(pos, size));
  const resolved = doc.resolve(safe);
  const parent = resolved.parent;
  if (!parent.isTextblock) return null;
  return { from: resolved.start(), to: resolved.end() };
}

/** Build the decorative button element for one paragraph. */
function gutterButton(
  view: EditorView,
  paragraph: ActiveParagraph,
  onComment: ActiveGutterHandler,
): HTMLElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = COMMENT_GUTTER_CLASS;
  button.dataset.paragraphFrom = String(paragraph.from);
  button.dataset.paragraphTo = String(paragraph.to);
  button.setAttribute('aria-label', 'Comment on this paragraph');
  button.title = 'Comment on this paragraph';
  button.innerHTML = renderToStaticMarkup(createElement(MessageSquarePlus, { size: 16 }));
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    onComment(view, paragraph);
  });
  return button;
}

/**
 * Build the gutter decorations for one active paragraph.
 *
 * @param doc - Document the decoration belongs to.
 * @param paragraph - Text block the caret sits in, or null for none.
 * @param onComment - Handler invoked when the button is pressed.
 * @returns DecorationSet with at most one comment widget.
 */
export function buildActiveGutterDecorations(
  doc: PmNode,
  paragraph: ActiveParagraph | null,
  onComment: ActiveGutterHandler,
): DecorationSet {
  if (paragraph === null) return DecorationSet.empty;
  const size = doc.content.size;
  const from = Math.max(0, Math.min(paragraph.to, size));
  const widget = Decoration.widget(
    from,
    (view) => gutterButton(view, paragraph, onComment),
    {
      class: COMMENT_GUTTER_CLASS,
      from: paragraph.from,
      to: paragraph.to,
      side: 1,
      key: `od-comment-gutter-${paragraph.from}-${paragraph.to}`,
    },
  );
  return DecorationSet.create(doc, [widget]);
}

/**
 * Read the active gutter state from an editor state.
 *
 * @param state - Editor state that may hold the plugin.
 * @returns The focus flag and active paragraph, or an idle state.
 */
export function getActiveGutter(state: EditorState): ActiveGutterState {
  return (
    activeGutterPluginKey.getState(state) ?? { focused: false, paragraph: null }
  );
}

/** Apply one transaction to the gutter state. */
function applyState(
  tr: Transaction,
  prev: ActiveGutterState,
  _oldState: EditorState,
  next: EditorState,
): ActiveGutterState {
  const meta = tr.getMeta(activeGutterPluginKey) as SetFocusMeta | undefined;
  if (meta?.type === 'SET_FOCUS') {
    return {
      focused: meta.focused,
      paragraph: meta.focused
        ? paragraphAt(next.doc, next.selection.head)
        : null,
    };
  }
  if (!prev.focused) return prev;
  return {
    focused: true,
    paragraph: paragraphAt(next.doc, next.selection.head),
  };
}

/** Dispatch a focus change only when the plugin state disagrees. */
function syncFocus(view: EditorView, focused: boolean): void {
  const current = getActiveGutter(view.state);
  if (current.focused === focused) return;
  const meta: SetFocusMeta = { type: 'SET_FOCUS', focused };
  view.dispatch(view.state.tr.setMeta(activeGutterPluginKey, meta));
}

/**
 * Create the active-gutter plugin.
 *
 * The widget is rendered only while the editor is focused; blurring hides it.
 *
 * @param options - See {@link ActiveGutterOptions}.
 * @returns Plugin drawing the paragraph comment button.
 */
export function createActiveGutterPlugin(options: ActiveGutterOptions): Plugin<ActiveGutterState> {
  const { onComment } = options;
  return new Plugin<ActiveGutterState>({
    key: activeGutterPluginKey,
    state: {
      init: (): ActiveGutterState => ({ focused: false, paragraph: null }),
      apply: applyState,
    },
    props: {
      decorations: (state) => {
        const active = getActiveGutter(state);
        if (!active.focused) return null;
        return buildActiveGutterDecorations(state.doc, active.paragraph, onComment);
      },
      handleDOMEvents: {
        focus: (view) => {
          syncFocus(view, true);
          return false;
        },
        blur: (view) => {
          syncFocus(view, false);
          return false;
        },
      },
    },
  });
}

/** Raw document text used to map an editor range into a raw-text anchor. */
export interface CaptureSource {
  body: string;
  rawText: string;
}

/** A thread range in raw-text code points. */
export interface ReviewRawRange {
  threadId: string;
  start: number;
  end: number;
  outdated: boolean;
}

/**
 * Anchor an editor range to the equivalent raw-text range.
 *
 * @param view - Editor view the range belongs to.
 * @param from - Inclusive editor position.
 * @param to - Exclusive editor position.
 * @param source - Canonical body and original raw text of the block.
 * @returns The captured anchor, or null when unmappable.
 */
export function captureRange(
  view: EditorView,
  from: number,
  to: number,
  source: CaptureSource,
): CapturedAnchor | null {
  if (to <= from) return null;
  const { body, rawText } = source;
  const map = buildSourceMap(view.state.doc, body);
  const startMd = map.toMarkdown(from);
  const lastMd = map.toMarkdown(to - 1);
  if (startMd === null || lastMd === null) return null;
  const endMd = lastMd + ((body.codePointAt(lastMd) ?? 0) > 0xffff ? 2 : 1);
  return anchorFromCanonical({
    canonical: body,
    raw: rawText,
    start: utf16ToCp(body, startMd),
    end: utf16ToCp(body, endMd),
  });
}

/** Binary-search the first editor position mapping to at least an offset. */
function docPosition(map: SourceMap, offset: number, size: number): number {
  let low = 0;
  let high = size;
  while (low < high) {
    const mid = (low + high) >> 1;
    const mapped = map.toMarkdown(mid);
    if (mapped !== null && mapped >= offset) high = mid;
    else low = mid + 1;
  }
  return low;
}

/**
 * Map raw-text thread ranges into editor decorations ranges.
 *
 * @returns Decorations ranges in editor positions.
 */
export function docRanges(
  doc: PmNode,
  body: string,
  ranges: readonly ReviewRawRange[],
): ReviewRange[] {
  const map = buildSourceMap(doc, body);
  const size = doc.content.size;
  const result: ReviewRange[] = [];
  for (const range of ranges) {
    if (range.start < 0 || range.end <= range.start) continue;
    result.push({
      threadId: range.threadId,
      from: docPosition(map, cpToUtf16(body, range.start), size),
      to: docPosition(map, cpToUtf16(body, range.end), size),
      outdated: range.outdated,
    });
  }
  return result;
}

/**
 * Push thread ranges into the review decoration plugin.
 */
export function flushRanges(
  view: EditorView,
  body: string,
  ranges: readonly ReviewRawRange[],
): void {
  setReviewRanges(view, docRanges(view.state.doc, body, ranges));
}
