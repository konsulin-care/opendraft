/**
 * Live suggestion tracking for Suggesting mode.
 *
 * Suggesting mode now applies edits to the live ProseMirror document. This
 * plugin keeps a `prosemirror-changeset` set from the block's base document to
 * the current document, so the editor can decorate what a suggestion deleted
 * and inserted without ever leaving the live editing path. Typed characters
 * stay literal because the document is the source of truth.
 */

import { ChangeSet } from '@milkdown/kit/prose/changeset';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { EditorState } from '@milkdown/kit/prose/state';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import { truncate } from './thread-summary';
import { foldChanges } from './suggest-fold';
import type { ChangeRange } from './suggest-fold';

/** Inline highlight class for inserted ranges. */
export const SUGGEST_INS_CLASS = 'od-suggest-ins';

/** Widget class for the struck placeholder of deleted base text. */
export const SUGGEST_GHOST_CLASS = 'od-suggest-ghost';

/** Separator used when a tracked range spans paragraphs. */
export const BLOCK_SEPARATOR = '\n\n';

/** One tracked change, in base-document and current-document positions. */
export interface TrackedChange {
  /** Range start in the base document. */
  fromA: number;
  /** Range end in the base document; equal to `fromA` on a pure insertion. */
  toA: number;
  /** Range start in the current document. */
  fromB: number;
  /** Range end in the current document; equal to `fromB` on a pure deletion. */
  toB: number;
  /** Literal base text the change removed, empty on a pure insertion. */
  deletedText: string;
  /** Literal current text the change added, empty on a pure deletion. */
  insertedText: string;
}

/** Plugin state: the change set and its derived decorations. */
export interface SuggestTrackState {
  /** Changes from the base document to the current document. */
  set: ChangeSet;
  /** Decorations derived from {@link SuggestTrackState.set}. */
  decorations: DecorationSet;
}

/** Meta used to reset the tracked base document, for example on rebuild. */
export interface SuggestTrackMeta {
  /** Discriminator of the reset meta. */
  type: 'RESET_BASE';
  /** New base document; defaults to the current document. */
  baseDoc?: PmNode;
}

/** Key of the suggest tracking plugin. */
export const suggestTrackKey = new PluginKey<SuggestTrackState>('suggest-track');

/** Build the ghost widget that stands in for deleted base text. */
function ghostWidget(fromA: number, fromB: number, deletedText: string): Decoration {
  return Decoration.widget(
    fromB,
    () => {
      const span = document.createElement('span');
      span.className = SUGGEST_GHOST_CLASS;
      span.setAttribute('contenteditable', 'false');
      span.textContent = truncate(deletedText);
      span.setAttribute('title', deletedText);
      return span;
    },
    { side: -1, key: `ghost-${fromA}-${deletedText}` },
  );
}

/**
 * Read the change ranges of a change set, folded per word.
 *
 * @param set - Change set from the base document to the current document.
 * @returns Word-internal folded ranges, in document order.
 */
function foldedRanges(set: ChangeSet): ChangeRange[] {
  return foldChanges(
    set.startDoc,
    set.changes.map((change) => ({
      fromA: change.fromA,
      toA: change.toA,
      fromB: change.fromB,
      toB: change.toB,
    })),
  );
}

/**
 * Derive editor decorations from a change set.
 *
 * Change ranges are folded per word first, so one replaced word paints as a
 * single ghost plus a single insert highlight. Inserted ranges get an inline
 * highlight in the current document; deleted base ranges get a widget at their
 * current position.
 *
 * @param set - Change set from the base document to the current document.
 * @param doc - Current document the decorations belong to.
 * @returns Decorations positioned in the current document.
 */
export function buildTrackDecorations(set: ChangeSet, doc: PmNode): DecorationSet {
  const decorations: Decoration[] = [];
  for (const change of foldedRanges(set)) {
    if (change.toB > change.fromB) {
      decorations.push(
        Decoration.inline(change.fromB, change.toB, { class: SUGGEST_INS_CLASS }),
      );
    }
    if (change.toA > change.fromA) {
      const deletedText = set.startDoc.textBetween(
        change.fromA,
        change.toA,
        BLOCK_SEPARATOR,
      );
      decorations.push(ghostWidget(change.fromA, change.fromB, deletedText));
    }
  }
  return DecorationSet.create(doc, decorations);
}

/**
 * Read the tracked changes from an editor state.
 *
 * Change ranges are folded per word first, so one replaced word reaches the
 * suggestion flush as one change carrying the whole word on both sides.
 *
 * @param state - Editor state that carries the suggest tracking plugin.
 * @returns One entry per tracked change, or an empty array without the plugin.
 */
export function getTrackedChanges(state: EditorState): TrackedChange[] {
  const track = suggestTrackKey.getState(state);
  if (!track) return [];
  const tracker = track.set;
  return foldedRanges(tracker).map((change) => ({
    fromA: change.fromA,
    toA: change.toA,
    fromB: change.fromB,
    toB: change.toB,
    deletedText: tracker.startDoc.textBetween(
      change.fromA,
      change.toA,
      BLOCK_SEPARATOR,
    ),
    insertedText: state.doc.textBetween(change.fromB, change.toB, BLOCK_SEPARATOR),
  }));
}

/**
 * Read the document that should be committed to the block file.
 *
 * While Suggesting tracks changes, the tracked base document is the committed
 * content (suggestions never reach the file). Outside Suggesting, the current
 * document is committed.
 *
 * @param state - Editor state that may carry the suggest tracking plugin.
 * @returns The base document when tracking is active, otherwise the live doc.
 */
export function committedDoc(state: EditorState): PmNode {
  const track = suggestTrackKey.getState(state);
  return track ? track.set.startDoc : state.doc;
}

/**
 * Map a live-document position back to its base-document position.
 *
 * Changes map `fromB`/`toB` to `fromA`/`toA`. A position inside an inserted
 * span clamps into that change's base range. Without the tracking plugin the
 * position is returned unchanged.
 *
 * @param state - Editor state that may carry the suggest tracking plugin.
 * @param pos - Position in the live document.
 * @returns The corresponding position in the tracked base document.
 */
export function toBasePos(state: EditorState, pos: number): number {
  const track = suggestTrackKey.getState(state);
  if (!track) return pos;
  const changes = track.set.changes;
  for (const change of changes) {
    if (pos < change.fromB) {
      return pos + (change.fromA - change.fromB);
    }
    if (pos <= change.toB) {
      if (change.fromA === change.toA) return change.fromA;
      const offset = pos - change.fromB;
      return Math.max(change.fromA, Math.min(change.toA, change.fromA + offset));
    }
  }
  const last = changes[changes.length - 1];
  return last ? pos + (last.toA - last.toB) : pos;
}

/**
 * Read the suggestion decorations from an editor state.
 *
 * @param state - Editor state that carries the suggest tracking plugin.
 * @returns The current decorations, or an empty set without the plugin.
 */
export function getSuggestDecorations(state: EditorState): DecorationSet {
  return suggestTrackKey.getState(state)?.decorations ?? DecorationSet.empty;
}

/** Build the plugin state for a base document. */
function createState(baseDoc: PmNode): SuggestTrackState {
  return {
    set: ChangeSet.create(baseDoc),
    decorations: DecorationSet.empty,
  };
}

/**
 * Create the suggest tracking plugin.
 *
 * Pass the document as loaded from the file; every subsequent doc-changing
 * transaction extends the change set. Dispatch a `RESET_BASE` meta transaction
 * to start tracking from a new base.
 *
 * @param baseDoc - Base document the change set starts from.
 * @returns Plugin that exposes {@link SuggestTrackState} under {@link suggestTrackKey}.
 */
export function createSuggestTrackPlugin(baseDoc: PmNode): Plugin<SuggestTrackState> {
  return new Plugin<SuggestTrackState>({
    key: suggestTrackKey,
    state: {
      init: () => createState(baseDoc),
      apply(tr, previous) {
        const meta = tr.getMeta(suggestTrackKey) as SuggestTrackMeta | undefined;
        if (meta?.type === 'RESET_BASE') {
          return createState(meta.baseDoc ?? tr.doc);
        }
        if (!tr.docChanged) return previous;
        const set = previous.set.addSteps(tr.doc, tr.mapping.maps, null);
        return { set, decorations: buildTrackDecorations(set, tr.doc) };
      },
    },
    props: {
      decorations(state) {
        return getSuggestDecorations(state);
      },
    },
  });
}
