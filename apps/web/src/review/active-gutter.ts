/**
 * Active-gutter reporting for the fixed right comment strip.
 *
 * The plugin draws no widget inside the editor content. While the editor has
 * focus it reports the non-empty selection, or the paragraph holding the
 * caret, together with the viewport top of that range. Blur reports null.
 * The reported range is only decoration-free information for the shared
 * comment-target store; the document, its history and its selection stay
 * untouched.
 */

import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { EditorState, Transaction } from '@milkdown/kit/prose/state';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import { cpToUtf16, utf16ToCp } from '@opendraft/review';
import type { CapturedAnchor } from '@opendraft/review';

import { anchorFromCanonical } from './selection-anchor';
import { dispatchToView } from '../block-editor/editor-liveness';
import { setReviewRanges } from './review-decorations';
import type { ReviewRange } from './review-decorations';
import { buildSourceMap } from './source-map';
import type { SourceMap } from './source-map';
import { committedDoc, toBasePos } from './suggest-track';

/** Plugin key of the active gutter plugin. */
export const activeGutterPluginKey = new PluginKey<ActiveGutterState>('od-active-gutter');

/** A text block range in editor positions. */
export interface ActiveParagraph {
  /** Inclusive start position of the text block content. */
  from: number;
  /** Exclusive end position of the text block content. */
  to: number;
}

/** Range reported to the right comment strip. */
export interface ActiveGutterTarget {
  /** Inclusive start editor position. */
  from: number;
  /** Exclusive end editor position. */
  to: number;
  /** Viewport top of the range, in CSS pixels. */
  top: number;
}

/** Plugin state: whether the editor owns focus. */
export interface ActiveGutterState {
  /** True while the editor owns focus. */
  focused: boolean;
}

/** Called when the reported comment target changes. */
export type ActiveGutterTargetHandler = (
  view: EditorView,
  target: ActiveGutterTarget | null,
) => void;

/** Options of {@link createActiveGutterPlugin}. */
export interface ActiveGutterOptions {
  /** Receives the view and the current target, or null on blur. */
  onTarget: ActiveGutterTargetHandler;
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

/** Read the viewport top of an editor position without crashing in jsdom. */
function topAt(view: EditorView, pos: number): number {
  try {
    return view.coordsAtPos(Math.max(0, Math.min(pos, view.state.doc.content.size))).top;
  } catch {
    return 0;
  }
}

/**
 * Build the target the focused editor currently covers.
 *
 * @param view - Focused editor view.
 * @returns The selection range, the caret paragraph, or null when no text block is active.
 */
export function activeTarget(view: EditorView): ActiveGutterTarget | null {
  const { selection } = view.state;
  if (!selection.empty) {
    return { from: selection.from, to: selection.to, top: topAt(view, selection.from) };
  }
  const paragraph = paragraphAt(view.state.doc, selection.head);
  if (paragraph === null) return null;
  return { from: paragraph.from, to: paragraph.to, top: topAt(view, paragraph.from) };
}

/**
 * Read the active gutter state from an editor state.
 *
 * @param state - Editor state that may hold the plugin.
 * @returns The focus flag, or an unfocused state.
 */
export function getActiveGutter(state: EditorState): ActiveGutterState {
  return activeGutterPluginKey.getState(state) ?? { focused: false };
}

/** Apply one transaction to the gutter state. */
function applyState(
  tr: Transaction,
  prev: ActiveGutterState,
  _oldState: EditorState,
  _next: EditorState,
): ActiveGutterState {
  const meta = tr.getMeta(activeGutterPluginKey) as SetFocusMeta | undefined;
  if (meta?.type === 'SET_FOCUS') return { focused: meta.focused };
  return prev;
}

/** Dispatch a focus change only when the plugin state disagrees. */
function syncFocus(view: EditorView, focused: boolean): void {
  const current = getActiveGutter(view.state);
  if (current.focused === focused) return;
  const meta: SetFocusMeta = { type: 'SET_FOCUS', focused };
  dispatchToView(view, view.state.tr.setMeta(activeGutterPluginKey, meta));
}

/** Report focus and selection changes once each. */
function createReporter(onTarget: ActiveGutterTargetHandler): (view: EditorView) => void {
  let reported: string | null = null;
  return (view: EditorView): void => {
    if (!getActiveGutter(view.state).focused) {
      if (reported !== null) {
        reported = null;
        onTarget(view, null);
      }
      return;
    }
    const target = activeTarget(view);
    const key = target === null ? null : `${target.from}:${target.to}`;
    if (key === reported) return;
    reported = key;
    onTarget(view, target);
  };
}

/**
 * Create the active-gutter plugin.
 *
 * The plugin draws no decorations; it only reports the current range while the
 * editor is focused and null on blur.
 *
 * @param options - See {@link ActiveGutterOptions}.
 * @returns Plugin reporting the active comment target.
 */
export function createActiveGutterPlugin(options: ActiveGutterOptions): Plugin<ActiveGutterState> {
  const report = createReporter(options.onTarget);
  return new Plugin<ActiveGutterState>({
    key: activeGutterPluginKey,
    state: {
      init: (): ActiveGutterState => ({ focused: false }),
      apply: applyState,
    },
    view: () => ({ update: report }),
    props: {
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
  const map = buildSourceMap(committedDoc(view.state), body);
  const baseFrom = toBasePos(view.state, from);
  const baseTo = toBasePos(view.state, to);
  const startMd = map.toMarkdown(baseFrom);
  const lastMd = map.toMarkdown(baseTo - 1);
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
