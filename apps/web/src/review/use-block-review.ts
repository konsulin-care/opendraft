/** Review decorations, comment action and Suggesting edits for one block body. */
/* eslint-disable max-lines-per-function */

import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { Editor } from '@milkdown/kit/core';
import { editorViewCtx } from '@milkdown/kit/core';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { CapturedAnchor } from '@opendraft/review';
import { captureRange, createActiveGutterPlugin, docRanges, flushRanges } from './active-gutter';
import type { CaptureSource, ReviewRawRange } from './active-gutter';
import { rawRanges, splitBlock, flushSuggestions, suggestionPositions, suggestionRawRanges } from './block-ranges';
import type { SuggestionRawRange } from './block-ranges';
import { registerCommentHandler } from './comment-command';
import { useEditorMode } from './editor-mode';
import type { EditorMode } from './editor-mode';
import { useReviewContext } from './review-context';
import { ReviewComposer } from './ReviewComposer';
import { createReviewPlugin } from './review-decorations';
import type { DraftItemInput } from './draft-store';
import { captureEdit } from './suggest-capture';
import { coalesceEdit } from './suggest-coalesce';
import type { CoalesceEdit, CoalesceItem } from './suggest-coalesce';
import { createSuggestPlugin } from './suggest-plugin';
import type { SuggestEdit } from './suggest-plugin';

const reviewKey = new PluginKey('od-block-review');
const suggestKey = new PluginKey('od-block-suggest');

/** Options of {@link useBlockReview}. */
export interface UseBlockReviewOptions {
  editorRef: RefObject<Editor | null>; ready: boolean; file: string; rawText: string | null;
}
/** Result of {@link useBlockReview}. */
export interface UseBlockReviewResult { ui: ReactNode; }
interface ReviewSync extends CaptureSource {
  ranges: readonly ReviewRawRange[]; suggestions: readonly SuggestionRawRange[];
  doc: PmNode | null; anchor: CapturedAnchor | null;
  setAnchor: (anchor: CapturedAnchor | null) => void;
  setComposing: (composing: boolean) => void;
}
function useOptionalReview() {
  try { return useReviewContext(); } catch { return null; }
}
function captureSelection(view: EditorView, source: CaptureSource): CapturedAnchor | null {
  const { selection } = view.state;
  return selection.empty ? null : captureRange(view, selection.from, selection.to, source);
}
function syncView(sync: ReviewSync, view: EditorView): void {
  if (sync.doc !== view.state.doc) {
    sync.doc = view.state.doc;
    flushRanges(view, sync.body, sync.ranges);
    flushSuggestions(view, sync.body, sync.suggestions);
  }
  const anchor = captureSelection(view, sync);
  const previous = sync.anchor;
  if (previous?.start === anchor?.start && previous?.end === anchor?.end && previous?.exact === anchor?.exact) return;
  sync.anchor = anchor;
  sync.setAnchor(anchor);
}

/** Fields of a draft item that Suggesting mode mutates. */
const SUGGESTION_FIELDS = ['start', 'end', 'exact', 'prefix', 'suffix', 'replace', 'comment', 'base'] as const;
type ItemSnapshot = Record<string, unknown>;
interface SuggestHistoryEntry { kind: 'add' | 'update'; id: string; snapshot?: ItemSnapshot; }
interface SuggestRuntime {
  enabled: boolean; mode: EditorMode; body: string; rawText: string; file: string; login: string;
  items: CoalesceItem[]; history: SuggestHistoryEntry[];
  addItem: (input: DraftItemInput) => unknown; bump: (id: string) => void;
  toggleMode: () => void; onBlocked: () => void;
}
function createSuggestRuntime(): SuggestRuntime {
  return {
    enabled: false, mode: 'editing', body: '', rawText: '', file: '', login: '',
    items: [], history: [], addItem: () => undefined, bump: () => undefined,
    toggleMode: () => undefined, onBlocked: () => undefined,
  };
}
function snapshotOf(item: Record<string, unknown>): ItemSnapshot {
  const snapshot: ItemSnapshot = {};
  for (const field of SUGGESTION_FIELDS) if (item[field] !== undefined) snapshot[field] = item[field];
  return snapshot;
}
function captureRaw(runtime: SuggestRuntime, edit: SuggestEdit, view: EditorView): CoalesceEdit | null {
  if (runtime.rawText === '' || runtime.body === '') return null;
  try {
    const captured = captureEdit({
      doc: view.state.doc, body: runtime.body, rawText: runtime.rawText,
      from: edit.from, to: edit.to, text: edit.text, storedMarks: view.state.storedMarks,
    });
    return {
      start: captured.start, end: captured.end, exact: captured.exact, file: runtime.file,
      prefix: captured.prefix, suffix: captured.suffix, replace: captured.replace,
    };
  } catch {
    runtime.onBlocked();
    return null;
  }
}
function addSuggestion(runtime: SuggestRuntime, raw: CoalesceEdit): void {
  const item = runtime.addItem({
    file: runtime.file, start: raw.start, end: raw.end, replace: raw.replace,
    ...(raw.exact !== undefined ? { exact: raw.exact } : {}),
    ...(raw.prefix !== undefined ? { prefix: raw.prefix } : {}),
    ...(raw.suffix !== undefined ? { suffix: raw.suffix } : {}),
  });
  if (item === null || typeof item !== 'object') return;
  const entry = item as CoalesceItem;
  if (typeof entry.id !== 'string') return;
  const cut = entry.id.lastIndexOf('-');
  runtime.login = cut > 0 ? entry.id.slice(0, cut) : entry.id;
  runtime.items.push(entry);
  runtime.history.push({ kind: 'add', id: entry.id });
}
function applySuggestion(runtime: SuggestRuntime, view: EditorView, edit: SuggestEdit): void {
  const raw = captureRaw(runtime, edit, view);
  if (raw === null) return;
  const result = coalesceEdit(runtime.items, runtime.login, raw);
  if (result.kind === 'add') {
    addSuggestion(runtime, raw);
    return;
  }
  const item = runtime.items.find((entry) => entry.id === result.id) as
    | (CoalesceItem & Record<string, unknown>) | undefined;
  if (item === undefined) return;
  runtime.history.push({ kind: 'update', id: result.id, snapshot: snapshotOf(item) });
  Object.assign(item, result.patch);
  runtime.bump(result.id);
}
function undoSuggestion(runtime: SuggestRuntime): boolean {
  const entry = runtime.history.pop();
  if (entry === undefined) return false;
  const item = runtime.items.find((candidate) => candidate.id === entry.id) as
    | (CoalesceItem & Record<string, unknown>) | undefined;
  if (item === undefined) return false;
  for (const field of SUGGESTION_FIELDS) delete item[field];
  if (entry.kind === 'update' && entry.snapshot !== undefined) Object.assign(item, entry.snapshot);
  else {
    item.comment = '';
    runtime.items = runtime.items.filter((candidate) => candidate.id !== entry.id);
  }
  runtime.bump(entry.id);
  return true;
}
function suggestKeysPlugin(runtimeRef: RefObject<SuggestRuntime>): Plugin {
  return new Plugin({
    key: suggestKey,
    props: {
      handleKeyDown: (_view, event) => {
        const runtime = runtimeRef.current;
        if (!runtime.enabled) return false;
        const mod = event.metaKey || event.ctrlKey;
        if (mod && event.altKey && event.key.toLowerCase() === 's') { runtime.toggleMode(); return true; }
        if (runtime.mode !== 'suggesting' || !mod || event.altKey) return false;
        if (event.key.toLowerCase() !== 'z') return false;
        return undoSuggestion(runtime);
      },
    },
  });
}
interface ReviewSyncOptions {
  split: { body: string } | null; rawText: string | null;
  ranges: readonly ReviewRawRange[]; suggestions: readonly SuggestionRawRange[];
  setAnchor: (anchor: CapturedAnchor | null) => void;
  setComposing: (composing: boolean) => void;
}
function useReviewSync(options: ReviewSyncOptions): RefObject<ReviewSync> {
  const { split, rawText, ranges, suggestions, setAnchor, setComposing } = options;
  const syncRef = useRef<ReviewSync>({ body: '', rawText: '', ranges: [], suggestions: [],
    doc: null, anchor: null, setAnchor: () => undefined, setComposing: () => undefined });
  syncRef.current.body = split?.body ?? '';
  syncRef.current.rawText = rawText ?? '';
  syncRef.current.ranges = ranges;
  syncRef.current.suggestions = suggestions;
  syncRef.current.setAnchor = (next) => { setAnchor(next); if (next === null) setComposing(false); };
  syncRef.current.setComposing = setComposing;
  return syncRef;
}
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
      sync.doc = view.state.doc;
      const initial = sync.body === '' ? [] : docRanges(view.state.doc, sync.body, sync.ranges);
      const initialSuggestions = sync.body === ''
        ? []
        : suggestionPositions(view.state.doc, sync.body, sync.suggestions);
      view.updateState(view.state.reconfigure({
        plugins: [
          ...view.state.plugins,
          createReviewPlugin(initial, [], null, initialSuggestions),
          plugin,
          gutterPlugin(syncRef),
          createSuggestPlugin({
            isSuggesting: () => suggestRef.current.enabled && suggestRef.current.mode === 'suggesting',
            onEdit: (edit: SuggestEdit) => applySuggestion(suggestRef.current, view, edit),
            onBlocked: () => suggestRef.current.onBlocked(),
          }),
          suggestKeysPlugin(suggestRef),
        ],
      }));
      if (sync.body !== '') {
        flushRanges(view, sync.body, sync.ranges);
        flushSuggestions(view, sync.body, sync.suggestions);
      }
    });
    return () => { sync.doc = null; sync.anchor = null; syncRef.current.setAnchor(null); };
  }, [ready, editorRef, syncRef, suggestRef]);
  useEffect(() => {
    if (!ready) return;
    const editor = editorRef.current;
    const sync = syncRef.current;
    if (editor === null || sync.body === '') return;
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      flushRanges(view, sync.body, sync.ranges);
      flushSuggestions(view, sync.body, sync.suggestions);
    });
  }, [key, ready, editorRef, syncRef]);
}

/** Wire review, the comment action and Suggesting edits into one block body. See {@link UseBlockReviewOptions}. */
export function useBlockReview(options: UseBlockReviewOptions): UseBlockReviewResult {
  const { editorRef, ready, file, rawText } = options;
  const review = useOptionalReview();
  const { mode, showComments, toggleMode } = useEditorMode();
  const threads = review?.threads ?? [];
  const [anchor, setAnchor] = useState<CapturedAnchor | null>(null);
  const [composing, setComposing] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const split = useMemo(() => (rawText === null ? null : splitBlock(rawText)), [rawText]);
  const suggestRef = useRef<SuggestRuntime>(createSuggestRuntime());
  const runtime = suggestRef.current;
  const viewer = runtime.login;
  const ranges = useMemo(
    () => (rawText === null || !showComments ? [] : rawRanges(threads, file, rawText)),
    [threads, file, rawText, showComments]);
  const suggestions = useMemo(
    () => (rawText === null ? [] : suggestionRawRanges(threads, file, rawText, viewer)),
    [threads, file, rawText, viewer]);
  const syncRef = useReviewSync({ split, rawText, ranges, suggestions, setAnchor, setComposing });
  runtime.enabled = review !== null && rawText !== null && split !== null && split.body !== '';
  runtime.mode = mode;
  runtime.body = split?.body ?? '';
  runtime.rawText = rawText ?? '';
  runtime.file = file;
  runtime.addItem = (input) => review?.addItem(input);
  runtime.bump = (id) => { void review?.stageDecision(id, null); };
  runtime.toggleMode = toggleMode;
  runtime.onBlocked = () => setBlocked(true);
  const key = ranges.map((range) => `${range.threadId}:${range.start}:${range.end}`).join('|')
    + suggestions.map((range) => `~${range.threadId}:${range.start}:${range.end}:${range.own}`).join('|');
  useReviewPlugin({ ready, editorRef, syncRef, suggestRef, key });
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
  const visible = review !== null && showComments && anchor !== null;
  const composer = visible && composing
    ? createElement(ReviewComposer, {
        key: 'composer', anchor: { file, ...anchor },
        onAdd: (input: DraftItemInput) => { review.addItem(input); setComposing(false); },
        onCancel: () => setComposing(false),
      })
    : null;
  const ui = visible ? createElement('div', { 'data-testid': 'block-review-ui' }, composer) : null;
  const hint = blocked ? createElement('div', { 'data-testid': 'block-suggest-hint' }, 'Use a comment for this edit.') : null;
  return { ui: createElement('div', null, ui, hint) };
}
