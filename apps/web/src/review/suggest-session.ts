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

import type { DraftItemInput } from './draft-store';
import { createFlushScheduler } from './flush-scheduler';
import { planSuggestionFlush } from './suggest-flush';
import type { CoalesceItem } from './suggest-coalesce';
import { getTrackedChanges, suggestTrackKey } from './suggest-track';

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
  /** Run any pending flush now. */
  flush: () => void;
  /** Flush pending work and detach lifecycle listeners. */
  dispose: () => void;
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
  if (view === null || view.isDestroyed) return;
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
  let view: EditorView | null = null;
  const scheduler = createFlushScheduler({
    delayMs: deps.delayMs ?? 300,
    flush: () => flushTracked(deps, view),
  });
  const plugin = new Plugin({
    key: suggestFlushKey,
    view: (editorView) => {
      view = editorView;
      return {
        update: (next: EditorView, previous: EditorState): void => {
          view = next;
          if (next.state.doc !== previous.doc) scheduler.schedule();
        },
        destroy: (): void => {
          view = null;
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
  return {
    plugin,
    flush: () => scheduler.flushNow(),
    dispose: () => {
      scheduler.dispose();
      view = null;
    },
  };
}
