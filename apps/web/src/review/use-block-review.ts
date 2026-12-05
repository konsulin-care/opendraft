/**
 * Review wiring for one block body editor: registers the review decoration
 * plugin, anchors this block's threads through the source map, and offers a
 * `Comment` action on a text selection. No-op without a ReviewProvider.
 */

import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { Editor } from '@milkdown/kit/core';
import { editorViewCtx } from '@milkdown/kit/core';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import { toCodePoints } from '@opendraft/review';
import type { CapturedAnchor, Thread, ThreadItem } from '@opendraft/review';
import { splitHeading } from '@opendraft/manuscript';

import {
  captureRange,
  createActiveGutterPlugin,
  docRanges,
  flushRanges,
} from './active-gutter';
import type { CaptureSource, ReviewRawRange } from './active-gutter';
import { createAnchorCache } from './anchor-cache';
import { registerCommentHandler } from './comment-command';
import { useEditorMode } from './editor-mode';
import { useReviewContext } from './review-context';
import { ReviewComposer } from './ReviewComposer';
import { createReviewPlugin } from './review-decorations';
import type { DraftItemInput } from './draft-store';

const blockReviewKey = new PluginKey('od-block-review');

/** Options of {@link useBlockReview}. */
export interface UseBlockReviewOptions {
  editorRef: RefObject<Editor | null>;
  ready: boolean;
  file: string;
  rawText: string | null;
}

/** Result of {@link useBlockReview}. */
export interface UseBlockReviewResult {
  ui: ReactNode;
}

interface ReviewSync extends CaptureSource {
  ranges: readonly ReviewRawRange[];
  doc: PmNode | null;
  anchor: CapturedAnchor | null;
  setAnchor: (anchor: CapturedAnchor | null) => void;
  setComposing: (composing: boolean) => void;
}

function useOptionalReview() {
  try {
    return useReviewContext();
  } catch {
    return null;
  }
}

function splitBlock(rawText: string): { body: string; headingCp: number } {
  const body = splitHeading(rawText).body;
  return { body, headingCp: toCodePoints(rawText).length - toCodePoints(body).length };
}

function rawRanges(
  threads: readonly Thread[],
  file: string,
  rawText: string,
): ReviewRawRange[] {
  const files = new Map([[file, rawText]]);
  const cache = createAnchorCache();
  const { headingCp } = splitBlock(rawText);
  const ranges: ReviewRawRange[] = [];
  for (const thread of threads) {
    if (thread.file !== file || thread.start === undefined) continue;
    const located = cache.get(thread as ThreadItem, files);
    if (located.start === undefined || located.end === undefined) continue;
    ranges.push({
      threadId: thread.id,
      start: located.start - headingCp,
      end: located.end - headingCp,
      outdated: located.status !== 'in-place',
    });
  }
  return ranges;
}

/** Anchor the current selection to raw text. */
function captureSelection(view: EditorView, source: CaptureSource): CapturedAnchor | null {
  const { selection } = view.state;
  if (selection.empty) return null;
  return captureRange(view, selection.from, selection.to, source);
}

function syncView(sync: ReviewSync, view: EditorView): void {
  if (sync.doc !== view.state.doc) {
    sync.doc = view.state.doc;
    flushRanges(view, sync.body, sync.ranges);
  }
  const anchor = captureSelection(view, sync);
  const previous = sync.anchor;
  if (
    previous?.start === anchor?.start &&
    previous?.end === anchor?.end &&
    previous?.exact === anchor?.exact
  ) {
    return;
  }
  sync.anchor = anchor;
  sync.setAnchor(anchor);
}

interface ReviewUiOptions {
  anchor: CapturedAnchor | null;
  composing: boolean;
  file: string;
  onAdd: (input: DraftItemInput) => void;
  onCancel: () => void;
}

function reviewUi(options: ReviewUiOptions): ReactNode {
  const { anchor, composing, file, onAdd, onCancel } = options;
  if (anchor === null) return null;
  const composer = composing
    ? createElement(ReviewComposer, {
        key: 'composer',
        anchor: { file, ...anchor },
        onAdd,
        onCancel,
      })
    : null;
  return createElement('div', { 'data-testid': 'block-review-ui' }, composer);
}

function createSync(): ReviewSync {
  return {
    body: '',
    rawText: '',
    ranges: [],
    doc: null,
    anchor: null,
    setAnchor: () => undefined,
    setComposing: () => undefined,
  };
}

interface ReviewSyncOptions {
  split: { body: string } | null;
  rawText: string | null;
  ranges: readonly ReviewRawRange[];
  setAnchor: (anchor: CapturedAnchor | null) => void;
  setComposing: (composing: boolean) => void;
}

function useReviewSync(options: ReviewSyncOptions): RefObject<ReviewSync> {
  const { split, rawText, ranges, setAnchor, setComposing } = options;
  const syncRef = useRef<ReviewSync>(createSync());
  syncRef.current.body = split?.body ?? '';
  syncRef.current.rawText = rawText ?? '';
  syncRef.current.ranges = ranges;
  syncRef.current.setAnchor = (next) => {
    setAnchor(next);
    if (next === null) setComposing(false);
  };
  syncRef.current.setComposing = setComposing;
  return syncRef;
}

/** Build the gutter plugin that anchors a clicked paragraph to raw text. */
function gutterPlugin(syncRef: RefObject<ReviewSync>): Plugin {
  return createActiveGutterPlugin({
    onComment: (view, paragraph) => {
      const sync = syncRef.current;
      const anchor = captureRange(view, paragraph.from, paragraph.to, sync);
      if (anchor === null) return;
      sync.setAnchor(anchor);
      sync.setComposing(true);
    },
  });
}

interface ReviewPluginOptions {
  ready: boolean;
  editorRef: RefObject<Editor | null>;
  syncRef: RefObject<ReviewSync>;
  key: string;
}

/** Register the review plugins and redraw when the thread ranges change. */
function useReviewPlugin({ ready, editorRef, syncRef, key }: ReviewPluginOptions): void {
  useEffect(() => {
    if (!ready) return undefined;
    const editor = editorRef.current;
    if (editor === null) return undefined;
    const sync = syncRef.current;
    const plugin = new Plugin({
      key: blockReviewKey,
      view: () => ({ update: (view: EditorView): void => syncView(sync, view) }),
    });
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      sync.doc = view.state.doc;
      const initial = sync.body === '' ? [] : docRanges(view.state.doc, sync.body, sync.ranges);
      view.updateState(
        view.state.reconfigure({
          plugins: [
            ...view.state.plugins,
            createReviewPlugin(initial),
            plugin,
            gutterPlugin(syncRef),
          ],
        }),
      );
      if (sync.body !== '') flushRanges(view, sync.body, sync.ranges);
    });
    return () => {
      sync.doc = null;
      sync.anchor = null;
      syncRef.current.setAnchor(null);
    };
  }, [ready, editorRef, syncRef]);

  useEffect(() => {
    if (!ready) return;
    const editor = editorRef.current;
    const sync = syncRef.current;
    if (editor === null || sync.body === '') return;
    editor.action((ctx) => flushRanges(ctx.get(editorViewCtx), sync.body, sync.ranges));
  }, [key, ready, editorRef, syncRef]);
}

type ReviewState = ReturnType<typeof useReviewContext>;

/**
 * Wire review decorations and the comment action into one block body.
 *
 * @param options - See {@link UseBlockReviewOptions}.
 * @returns The selection/composer UI of the block body.
 */
export function useBlockReview(options: UseBlockReviewOptions): UseBlockReviewResult {
  const { editorRef, ready, file, rawText } = options;
  const review: ReviewState | null = useOptionalReview();
  const { showComments } = useEditorMode();
  const threads = review?.threads ?? [];
  const [anchor, setAnchor] = useState<CapturedAnchor | null>(null);
  const [composing, setComposing] = useState(false);
  const split = useMemo(() => (rawText === null ? null : splitBlock(rawText)), [rawText]);
  const ranges = useMemo(
    () => (rawText === null || !showComments ? [] : rawRanges(threads, file, rawText)),
    [threads, file, rawText, showComments],
  );
  const syncRef = useReviewSync({ split, rawText, ranges, setAnchor, setComposing });
  const key = ranges.map((range) => `${range.threadId}:${range.start}:${range.end}`).join('|');
  useReviewPlugin({ ready, editorRef, syncRef, key });
  useEffect(() => {
    if (!ready) return undefined;
    const editor = editorRef.current;
    if (editor === null) return undefined;
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    return registerCommentHandler(view, () => {
      const sync = syncRef.current;
      syncView(sync, view);
      if (sync.anchor !== null) setComposing(true);
    });
  }, [ready, editorRef, syncRef]);
  const ui =
    review === null || !showComments
      ? null
      : reviewUi({
          anchor,
          composing,
          file,
          onAdd: (input) => {
            review.addItem(input);
            setComposing(false);
          },
          onCancel: () => setComposing(false),
        });
  return { ui };
}
