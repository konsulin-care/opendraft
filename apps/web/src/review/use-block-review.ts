/** Review decorations, comment action and Suggesting sessions for one block body. */

import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { Editor } from '@milkdown/kit/core';
import { editorViewCtx } from '@milkdown/kit/core';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { CapturedAnchor, Thread } from '@opendraft/review';
import { captureRange, createActiveGutterPlugin, docRanges, flushRanges } from './active-gutter';
import type { CaptureSource, ReviewRawRange } from './active-gutter';
import { rawRanges, splitBlock, flushSuggestions, suggestionPositions, suggestionRawRanges } from './block-ranges';
import type { SuggestionRawRange } from './block-ranges';
import { registerCommentHandler } from './comment-command';
import { setCommentTarget } from './comment-target';
import type { DraftItemInput } from './draft-store';
import { isSuggestionMode, useEditorMode } from './editor-mode';
import type { EditorMode } from './editor-mode';
import { createPendingHighlightPlugin, usePendingHighlight } from './pending-highlight';
import { useReviewContext } from './review-context';
import { createReviewPlugin } from './review-decorations';
import { requestComment } from './review-sidebar-store';
import { authorOfItemId } from './suggest-coalesce';
import type { CoalesceItem } from './suggest-coalesce';
import { createSuggestPlugin } from './suggest-plugin';
import { createSuggestSession, inferLogin } from './suggest-session';
import { isEditorViewLive } from '../block-editor/editor-liveness';
import type { SuggestSession } from './suggest-session';
import { createSuggestTrackPlugin } from './suggest-track';

const reviewKey = new PluginKey('od-block-review');
const suggestKey = new PluginKey('od-block-suggest');

/** Options of {@link useBlockReview}. */
export interface UseBlockReviewOptions {
  editorRef: RefObject<Editor | null>; ready: boolean; file: string; rawText: string | null;
}
/** Result of {@link useBlockReview}. */
export interface UseBlockReviewResult { ui: ReactNode; }
interface ReviewSync extends CaptureSource {
  file: string; ranges: readonly ReviewRawRange[]; suggestions: readonly SuggestionRawRange[];
  flushed: string; anchor: CapturedAnchor | null;
  setAnchor: (anchor: CapturedAnchor | null) => void;
}
function publishPending(file: string, anchor: CapturedAnchor | null, range?: { from: number; to: number }): void {
  requestComment(anchor === null
    ? { file, anchor: null, fallback: true }
    : { file, anchor, fallback: false, ...(range !== undefined ? { range } : {}) });
}
function useOptionalReview() {
  try { return useReviewContext(); } catch { return null; }
}
function captureSelection(view: EditorView, source: CaptureSource): CapturedAnchor | null {
  const { selection } = view.state;
  return selection.empty ? null : captureRange(view, selection.from, selection.to, source);
}
/** Signature of the raw inputs a review flush derives decoration positions from. */
function reviewSignature(sync: ReviewSync): string {
  const ranges = sync.ranges.map((r) => `${r.threadId}:${r.start}:${r.end}:${r.outdated}`).join('|');
  const suggestions = sync.suggestions.map((s) => `${s.threadId}:${s.start}:${s.end}:${s.own}:${s.replace}`).join('|');
  return `${sync.body}\u0000${ranges}\u0000${suggestions}`;
}

/** Re-derive the review decorations from the current raw range inputs. */
function flushReview(sync: ReviewSync, view: EditorView): void {
  sync.flushed = reviewSignature(sync);
  if (sync.body !== '') { flushRanges(view, sync.body, sync.ranges); flushSuggestions(view, sync.body, sync.suggestions); }
}
function syncView(sync: ReviewSync, view: EditorView): void {
  if (sync.flushed !== reviewSignature(sync)) flushReview(sync, view);
  const anchor = captureSelection(view, sync);
  const previous = sync.anchor;
  if (previous?.start === anchor?.start && previous?.end === anchor?.end && previous?.exact === anchor?.exact) return;
  sync.anchor = anchor; sync.setAnchor(anchor);
}

/** Mutable Suggesting state shared with the installed plugins. */
interface SuggestRuntime {
  enabled: boolean; mode: EditorMode; body: string; rawText: string; file: string; login: string;
  threads: readonly Thread[]; ownSuggestions: readonly SuggestionRawRange[];
  addItem: (input: DraftItemInput) => unknown;
  updateItem: (id: string, patch: Partial<DraftItemInput>) => unknown;
  removeItem: (id: string) => unknown;
  toggleMode: () => void; onBlocked: () => void;
}
/** Create the mutable Suggesting runtime kept in a ref, with no-op store actions. */
export function createSuggestRuntime(): SuggestRuntime {
  const noop = () => undefined;
  return { enabled: false, mode: 'editing', body: '', rawText: '', file: '', login: '',
    threads: [], ownSuggestions: [], addItem: noop, updateItem: noop, removeItem: noop,
    toggleMode: noop, onBlocked: noop };
}
/** The viewer's own open suggestions of this file, as coalescing items. */
function ownItemsOf(runtime: SuggestRuntime): CoalesceItem[] {
  if (runtime.login === '') return [];
  return runtime.threads.filter((thread) => thread.file === runtime.file
    && thread.kind === 'suggestion'
    && thread.state === 'open'
    && thread.author === runtime.login);
}
/** Plugin that keeps Mod+Alt+S toggling the shared editor mode. */
function suggestKeysPlugin(runtimeRef: RefObject<SuggestRuntime>): Plugin {
  return new Plugin({
    key: suggestKey,
    props: {
      handleKeyDown: (_view, event) => {
        const runtime = runtimeRef.current;
        if (!runtime.enabled) return false;
        const mod = event.metaKey || event.ctrlKey;
        if (mod && event.altKey && event.key.toLowerCase() === 's') { runtime.toggleMode(); return true; }
        return false;
      },
    },
  });
}
interface ReviewSyncOptions {
  split: { body: string } | null; rawText: string | null; file: string;
  ranges: readonly ReviewRawRange[]; suggestions: readonly SuggestionRawRange[];
  setAnchor: (anchor: CapturedAnchor | null) => void;
}
function useReviewSync(options: ReviewSyncOptions): RefObject<ReviewSync> {
  const { split, rawText, file, ranges, suggestions, setAnchor } = options;
  const syncRef = useRef<ReviewSync>({ body: '', rawText: '', file: '', ranges: [], suggestions: [],
    flushed: '', anchor: null, setAnchor: () => undefined });
  const sync = syncRef.current;
  sync.body = split?.body ?? ''; sync.rawText = rawText ?? ''; sync.file = file;
  sync.ranges = ranges; sync.suggestions = suggestions; sync.setAnchor = setAnchor;
  return syncRef;
}
function targetPlugin(syncRef: RefObject<ReviewSync>): Plugin {
  return createActiveGutterPlugin({ onTarget: (view, target) => {
    const sync = syncRef.current;
    if (target === null) { setCommentTarget(null); return; }
    const { from, to, top } = target;
    setCommentTarget({ file: sync.file, top, trigger: () => {
      publishPending(sync.file, captureRange(view, from, to, sync), { from, to });
    } });
  } });
}
interface ReviewPluginOptions {
  ready: boolean; editorRef: RefObject<Editor | null>; syncRef: RefObject<ReviewSync>;
  suggestRef: RefObject<SuggestRuntime>; key: string;
}
function useReviewPlugin(options: ReviewPluginOptions): void {
  const { ready, editorRef, syncRef, suggestRef, key } = options;
  useEffect(() => {
    if (!ready) return undefined;
    const editor = editorRef.current;
    if (editor === null) return undefined;
    const sync = syncRef.current;
    const plugin = new Plugin({ key: reviewKey, view: () => ({ update: (view: EditorView): void => syncView(sync, view) }) });
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const initial = sync.body === '' ? [] : docRanges(view.state.doc, sync.body, sync.ranges);
      const initialSuggestions = sync.body === ''
        ? []
        : suggestionPositions(view.state.doc, sync.body, sync.suggestions);
      view.updateState(view.state.reconfigure({
        plugins: [
          ...view.state.plugins,
          createReviewPlugin(initial, [], null, initialSuggestions),
          createPendingHighlightPlugin(),
          plugin,
          targetPlugin(syncRef),
          createSuggestPlugin({
            isSuggesting: () => suggestRef.current.enabled && isSuggestionMode(suggestRef.current.mode),
            onBlocked: () => suggestRef.current.onBlocked(),
          }),
          suggestKeysPlugin(suggestRef),
        ],
      }));
      flushReview(sync, view);
    });
    return () => { sync.flushed = ''; sync.anchor = null; syncRef.current.setAnchor(null); };
  }, [ready, editorRef, syncRef, suggestRef]);
  useEffect(() => {
    if (!ready) return;
    const editor = editorRef.current;
    const sync = syncRef.current;
    if (editor === null || sync.body === '') return;
    editor.action((ctx) => {
      flushReview(sync, ctx.get(editorViewCtx));
    });
  }, [key, ready, editorRef, syncRef]);
}
/** Install the change tracker and flush session while Suggesting, then remove both. */
export function useSuggestSession(options: { ready: boolean; mode: EditorMode; editorRef: RefObject<Editor | null>;
  suggestRef: RefObject<SuggestRuntime>; ownIds: string }): void {
  const { ready, mode, editorRef, suggestRef, ownIds } = options;
  const sessionRef = useRef<SuggestSession | null>(null);
  const appliedRef = useRef('');
  useEffect(() => {
    if (!ready || !isSuggestionMode(mode)) return undefined;
    const editor = editorRef.current;
    if (editor === null) return undefined;
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    const session = createSuggestSession({
      file: suggestRef.current.file,
      getBody: () => suggestRef.current.body, getRawText: () => suggestRef.current.rawText,
      getOwnItems: () => ownItemsOf(suggestRef.current),
      getOwnRanges: () => suggestRef.current.ownSuggestions,
      addItem: (input) => {
        const item = suggestRef.current.addItem(input);
        const id = (item as { id?: unknown } | undefined)?.id;
        if (typeof id === 'string') suggestRef.current.login = authorOfItemId(id);
        return item;
      },
      updateItem: (id, patch) => suggestRef.current.updateItem(id, patch),
      removeItem: (id) => suggestRef.current.removeItem(id),
    });
    const trackPlugin = createSuggestTrackPlugin(view.state.doc); const flushPlugin = session.plugin;
    view.updateState(view.state.reconfigure({ plugins: [...view.state.plugins, trackPlugin, flushPlugin] }));
    sessionRef.current = session;
    appliedRef.current = suggestRef.current.ownSuggestions.map((range) => range.threadId).join('|');
    session.start();
    return () => {
      sessionRef.current = null; session.end(); session.dispose();
      if (!isEditorViewLive(view)) return;
      view.updateState(view.state.reconfigure({
        plugins: view.state.plugins.filter((plugin) => plugin !== trackPlugin && plugin !== flushPlugin),
      }));
    };
  }, [ready, mode, editorRef, suggestRef]);
  useEffect(() => {
    const previous = appliedRef.current;
    appliedRef.current = ownIds;
    const open = new Set(ownIds.split('|'));
    const lost = previous.split('|').filter((id) => id !== '' && !open.has(id)
      && suggestRef.current.threads.some((thread) => thread.id === id && thread.state === 'rejected'));
    if (isSuggestionMode(mode) && lost.length > 0) sessionRef.current?.reconcile();
  }, [ownIds, mode, suggestRef]);
}
/** Register the comment command handler on the block editor's view. */
function useCommentHandler(options: {
  ready: boolean; editorRef: RefObject<Editor | null>; syncRef: RefObject<ReviewSync>;
}): void {
  const { ready, editorRef, syncRef } = options;
  useEffect(() => {
    if (!ready) return undefined;
    const editor = editorRef.current; if (editor === null) return undefined;
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    return registerCommentHandler(view, () => {
      const sync = syncRef.current;
      syncView(sync, view);
      const { from, to } = view.state.selection;
      publishPending(sync.file, sync.anchor, { from, to });
    });
  }, [ready, editorRef, syncRef]);
}

/** Wire review, the comment action and Suggesting edits into one block body. See {@link UseBlockReviewOptions}. */
export function useBlockReview(options: UseBlockReviewOptions): UseBlockReviewResult {
  const { editorRef, ready, file, rawText } = options;
  const review = useOptionalReview();
  const { mode, showComments, toggleMode } = useEditorMode();
  const threads = review?.threads ?? [];
  const [, setAnchor] = useState<CapturedAnchor | null>(null);
  const [blocked, setBlocked] = useState(false);
  const split = useMemo(() => (rawText === null ? null : splitBlock(rawText)), [rawText]);
  const suggestRef = useRef<SuggestRuntime>(createSuggestRuntime());
  const runtime = suggestRef.current;
  if (runtime.login === '') runtime.login = inferLogin(threads, file);
  const viewer = runtime.login;
  const ranges = useMemo(
    () => (rawText === null || !showComments ? [] : rawRanges(threads, file, rawText)),
    [threads, file, rawText, showComments]);
  const allSuggestions = useMemo(
    () => (rawText === null ? [] : suggestionRawRanges(threads, file, rawText, viewer)),
    [threads, file, rawText, viewer],
  );
  const suggestions = useMemo(
    () => (isSuggestionMode(mode)
      ? allSuggestions.filter((range) => !range.own)
      : allSuggestions),
    [allSuggestions, mode],
  );
  const syncRef = useReviewSync({ split, rawText, file, ranges, suggestions, setAnchor });
  runtime.enabled = review !== null && rawText !== null && split !== null && split.body !== '';
  runtime.mode = mode;
  runtime.body = split?.body ?? '';
  runtime.rawText = rawText ?? '';
  runtime.file = file;
  runtime.threads = threads;
  runtime.ownSuggestions = allSuggestions.filter((range) => range.own);
  const ownIds = runtime.ownSuggestions.map((range) => range.threadId).join('|');
  runtime.addItem = (input) => review?.addItem(input);
  runtime.updateItem = (id, patch) => review?.updateItem(id, patch);
  runtime.removeItem = (id) => review?.removeItem(id);
  runtime.toggleMode = toggleMode;
  runtime.onBlocked = () => setBlocked(true);
  const key = ranges.map((range) => `${range.threadId}:${range.start}:${range.end}`).join('|')
    + suggestions.map((range) => `~${range.threadId}:${range.start}:${range.end}:${range.own}:${range.replace}`).join('|')
    + (isSuggestionMode(mode) ? '|suggesting' : '');
  useReviewPlugin({ ready, editorRef, syncRef, suggestRef, key });
  useSuggestSession({ ready, mode, editorRef, suggestRef, ownIds });
  usePendingHighlight({ ready, editorRef, file });
  useCommentHandler({ ready, editorRef, syncRef });
  const hint = blocked ? createElement('div', { 'data-testid': 'block-suggest-hint' }, 'Use a comment for this edit.') : null;
  return { ui: hint };
}
