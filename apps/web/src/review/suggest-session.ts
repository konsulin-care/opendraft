/**
 * Debounced Suggesting-mode session for one block body.
 *
 * Suggesting mode applies edits to the live ProseMirror document, so the
 * review draft has to follow the tracked changes instead of intercepting every
 * keystroke. A session owns the flush scheduler: every tracked doc change
 * restarts a 300ms timer, an editor blur flushes immediately, and the flush
 * turns the tracked changes into draft-store operations.
 */

import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { EditorState } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';

import type { SuggestionRawRange } from './block-ranges';
import { suggestionPositions } from './block-ranges';
import type { Thread } from '@opendraft/review';

import type { DraftItemInput } from './draft-store';
import { createFlushScheduler } from './flush-scheduler';
import type { FlushScheduler } from './flush-scheduler';
import { suggestKey } from './suggest-plugin';
import { planSuggestionFlush } from './suggest-flush';
import type { CoalesceItem } from './suggest-coalesce';
import { getTrackedChanges, suggestTrackKey } from './suggest-track';
import { isEditorViewLive } from '../block-editor/editor-liveness';

/** Key of the plugin that schedules flushes on tracked doc changes. */
export const suggestFlushKey = new PluginKey('od-suggest-flush');

/** External data and store actions a Suggesting session needs. */
export interface SuggestSessionDeps {
  /** File path relative to the manuscript directory. */
  file: string;
  /** Canonical body markdown the base document was parsed from. */
  getBody: () => string;
  /** Raw block file text, including the leading heading. */
  getRawText: () => string;
  /** The viewer's own open draft items for this file. */
  getOwnItems: () => readonly CoalesceItem[];
  /** Raw ranges of the viewer's own open suggestions for this file. */
  getOwnRanges: () => readonly SuggestionRawRange[];
  /** Add a suggestion draft item and return it. */
  addItem: (input: DraftItemInput) => unknown;
  /** Patch an existing suggestion draft item. */
  updateItem: (id: string, patch: Partial<DraftItemInput>) => unknown;
  /** Drop one suggestion draft item. */
  removeItem: (id: string) => unknown;
  /** Idle delay before a scheduled flush runs; defaults to 300ms. */
  delayMs?: number;
}

/** Handle to one block's Suggesting session. */
export interface SuggestSession {
  /** Plugin that schedules flushes and reacts to editor blur. */
  plugin: Plugin;
  /** Re-apply the viewer's own suggestions to the live document. */
  start: () => void;
  /** Run any pending flush now. */
  flush: () => void;
  /** Flush pending work, restore the file document and detach listeners. */
  end: () => void;
  /** Re-derive the live document from the tracked base plus the open suggestions. */
  reconcile: () => void;
  /** Detach lifecycle listeners without touching the document. */
  dispose: () => void;
}

/**
 * Apply the viewer's own open suggestions to the live document.
 *
 * Ranges are mapped against the current base document and applied from the
 * highest position down, so earlier positions stay valid. Transactions are
 * tagged as Suggesting edits and kept out of the native undo history; the
 * tracker records them as the starting change set.
 *
 * @param view - Editor view to edit.
 * @param body - Canonical body markdown the base document was parsed from.
 * @param ranges - Raw ranges of the viewer's own open suggestions.
 * @returns Nothing.
 */
function applyOwn(
  view: EditorView,
  body: string,
  ranges: readonly SuggestionRawRange[],
): void {
  const positions = suggestionPositions(view.state.doc, body, ranges)
    .slice()
    .sort((left, right) => right.from - left.from);
  if (positions.length === 0) return;
  let tr = view.state.tr;
  for (const range of positions) {
    tr = tr.insertText(range.replace, range.from, range.to);
  }
  view.dispatch(
    tr.setMeta(suggestKey, true).setMeta('addToHistory', false),
  );
}

/**
 * Infer the viewer login from the newest open suggestion of one file.
 *
 * @param threads - Threads folded for the manuscript.
 * @param file - Block file the body renders.
 * @returns A login, or the empty string when no suggestion exists.
 */
export function inferLogin(threads: readonly Thread[], file: string): string {
  let newest: Thread | null = null;
  for (const thread of threads) {
    if (thread.file !== file || thread.kind !== 'suggestion' || thread.state !== 'open') continue;
    if (newest === null || thread.at > newest.at
      || (thread.at === newest.at && thread.id > newest.id)) newest = thread;
  }
  return newest?.author ?? '';
}

/**
 * Convert the tracked changes of one view into draft-store operations.
 *
 * The flush is skipped when the view is gone or the tracking plugin is not
 * installed, so a stale scheduler can never delete unrelated draft items.
 *
 * @param deps - File, raw text, own items and store actions.
 * @param view - Editor view holding the tracking plugin, if any.
 * @returns Nothing.
 */
function flushTracked(deps: SuggestSessionDeps, view: EditorView | null): void {
  if (view === null || !isEditorViewLive(view)) return;
  const track = suggestTrackKey.getState(view.state);
  if (!track) return;
  const ops = planSuggestionFlush({
    baseDoc: track.set.startDoc,
    body: deps.getBody(),
    rawText: deps.getRawText(),
    file: deps.file,
    changes: getTrackedChanges(view.state),
    ownItems: deps.getOwnItems(),
  });
  for (const op of ops) {
    if (op.kind === 'add') deps.addItem(op.input);
    else if (op.kind === 'update') deps.updateItem(op.id, op.patch);
    else deps.removeItem(op.id);
  }
}

/** Mutable lifecycle state shared by the session helpers. */
interface SessionState {
  view: EditorView | null;
  started: boolean;
  applying: boolean;
}

/**
 * Apply the viewer's own suggestions once, without scheduling a flush.
 *
 * @param state - Shared session lifecycle.
 * @param deps - File, raw text, own ranges and store actions.
 * @returns Nothing.
 */
function startSession(state: SessionState, deps: SuggestSessionDeps): void {
  const view = state.view;
  if (state.started || view === null || !isEditorViewLive(view)) return;
  state.started = true;
  state.applying = true;
  try {
    applyOwn(view, deps.getBody(), deps.getOwnRanges());
  } finally {
    state.applying = false;
  }
}

/**
 * Replace the live document with the tracked base document.
 *
 * @param state - Shared session lifecycle.
 * @returns Nothing.
 */
function restoreBaseDoc(state: SessionState): void {
  const current = state.view;
  if (current === null || !isEditorViewLive(current)) return;
  const base = suggestTrackKey.getState(current.state)?.set.startDoc;
  if (base === undefined || base === current.state.doc) return;
  current.dispatch(
    current.state.tr
      .replaceWith(0, current.state.doc.content.size, base.content)
      .setMeta(suggestKey, true)
      .setMeta('addToHistory', false),
  );
}

/**
 * Reset the live document to the tracked base document.
 *
 * @param state - Shared session lifecycle.
 * @returns Nothing.
 */
function restoreBase(state: SessionState): void {
  state.applying = true;
  try {
    restoreBaseDoc(state);
  } finally {
    state.applying = false;
  }
}

/**
 * Re-derive the live document from the tracked base and the open suggestions.
 *
 * A closed suggestion (for example one the viewer withdrew) has to leave the
 * live document, not just the review draft: its tracked change is reverted to
 * the base text, the tracker restarts from that base so the revert is not
 * itself a change, and the still-open own suggestions are re-applied.
 *
 * @param state - Shared session lifecycle.
 * @param deps - File, raw text and the viewer's own open ranges.
 * @returns Nothing.
 */
function reconcileSession(state: SessionState, deps: SuggestSessionDeps): void {
  const view = state.view;
  if (view === null || !isEditorViewLive(view)) return;
  state.applying = true;
  try {
    restoreBaseDoc(state);
    view.dispatch(
      view.state.tr
        .setMeta(suggestTrackKey, { type: 'RESET_BASE' })
        .setMeta('addToHistory', false),
    );
    applyOwn(view, deps.getBody(), deps.getOwnRanges());
  } finally {
    state.applying = false;
  }
}

/**
 * Build the plugin that tracks the view and schedules flushes.
 *
 * @param state - Shared session lifecycle.
 * @param scheduler - Idle flush scheduler.
 * @returns The session plugin.
 */
function sessionPlugin(state: SessionState, scheduler: FlushScheduler): Plugin {
  return new Plugin({
    key: suggestFlushKey,
    view: (editorView) => {
      state.view = editorView;
      return {
        update: (next: EditorView, previous: EditorState): void => {
          state.view = next;
          if (!state.applying && next.state.doc !== previous.doc) scheduler.schedule();
        },
        destroy: (): void => {
          state.view = null;
        },
      };
    },
    props: {
      handleDOMEvents: {
        blur: () => {
          scheduler.flushNow();
          return false;
        },
      },
    },
  });
}

/**
 * Create the flush session of one block body.
 *
 * Install {@link SuggestSession.plugin} while Suggesting and call
 * {@link SuggestSession.dispose} when leaving the mode; the plugin keeps the
 * active view, restarts the idle timer on every doc change and flushes on blur.
 *
 * @param deps - File, raw text, own items, store actions and delay.
 * @returns Session with its plugin and flush/dispose handles.
 */
export function createSuggestSession(deps: SuggestSessionDeps): SuggestSession {
  const state: SessionState = { view: null, started: false, applying: false };
  const scheduler = createFlushScheduler({
    delayMs: deps.delayMs ?? 300,
    flush: () => flushTracked(deps, state.view),
  });
  return {
    plugin: sessionPlugin(state, scheduler),
    start: () => startSession(state, deps),
    flush: () => scheduler.flushNow(),
    reconcile: () => reconcileSession(state, deps),
    end: () => {
      scheduler.flushNow();
      restoreBase(state);
    },
    dispose: () => {
      scheduler.dispose();
      state.view = null;
    },
  };
}
