/**
 * Suggesting-mode ProseMirror plugin.
 *
 * In Suggesting mode every user edit is intercepted before it reaches the
 * document. The plugin reports the raw editor range and literal text instead of
 * applying it, so a review suggestion can be built from the block file without
 * ever serializing the Milkdown document. Transactions that still try to change
 * the document are filtered out as a backstop.
 */

import { Plugin } from '@milkdown/kit/prose/state';
import type { EditorState, Transaction } from '@milkdown/kit/prose/state';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';

/** One intercepted edit, still expressed in editor positions. */
export interface SuggestEdit {
  /** Inclusive editor position of the edit start. */
  from: number;
  /** Exclusive editor position of the edit end; equal to `from` on insert. */
  to: number;
  /** Literal text the edit would insert, kept unescaped. */
  text: string;
  /** Whether the edit inserts, deletes or replaces a range. */
  kind: 'insert' | 'delete' | 'replace';
}

/** A raw editor-range edit before its kind is derived. */
interface RawEdit {
  /** Inclusive editor position of the edit start. */
  from: number;
  /** Exclusive editor position of the edit end. */
  to: number;
  /** Literal text the edit would insert. */
  text: string;
}

/** An edit refused because its range touches a custom node view. */
export interface BlockedEdit {
  /** Inclusive editor position of the refused range. */
  from: number;
  /** Exclusive editor position of the refused range. */
  to: number;
  /** Name of the node type that made the edit unsafe. */
  node: string;
}

/** Source of the current Suggesting-mode flag. */
export type SuggestingSource = boolean | (() => boolean);

/** Options of {@link createSuggestPlugin}. */
export interface SuggestPluginOptions {
  /** Current mode flag, either a value or a getter. */
  isSuggesting: SuggestingSource;
  /** Receives one intercepted edit per user action. */
  onEdit: (edit: SuggestEdit) => void;
  /** Receives an edit refused because it touches a custom node. */
  onBlocked: (edit: BlockedEdit) => void;
}

/** Node types whose raw markdown cannot be edited inline in v1. */
const BLOCKED_NODE_NAMES = new Set([
  'code_block',
  'codeBlock',
  'image-block',
  'imageBlock',
  'image',
  'table',
  'citation',
  'math',
  'math_block',
  'mathBlock',
  'math_inline',
  'mathInline',
]);

/** Read the current suggesting flag. */
function suggesting(options: SuggestPluginOptions): boolean {
  return typeof options.isSuggesting === 'function'
    ? options.isSuggesting()
    : options.isSuggesting;
}

/** Clamp an editor position into the document. */
function clamp(pos: number, doc: PmNode): number {
  return Math.max(0, Math.min(pos, doc.content.size));
}

/** Find a blocked node type containing or crossing the given range. */
function blockedNode(doc: PmNode, from: number, to: number): string | null {
  const start = clamp(from, doc);
  const end = clamp(Math.max(from, to), doc);
  let blocked: string | null = null;

  doc.nodesBetween(start, end, (node) => {
    if (BLOCKED_NODE_NAMES.has(node.type.name)) {
      blocked = node.type.name;
      return false;
    }
    return true;
  });
  if (blocked !== null) return blocked;

  const atomAt = doc.nodeAt(start);
  if (atomAt !== null && BLOCKED_NODE_NAMES.has(atomAt.type.name)) {
    return atomAt.type.name;
  }

  for (const pos of [start, end]) {
    const resolved = doc.resolve(pos);
    for (let depth = resolved.depth; depth >= 0; depth -= 1) {
      const name = resolved.node(depth).type.name;
      if (BLOCKED_NODE_NAMES.has(name)) return name;
    }
  }
  return null;
}

/** Build the edit kind from its range and text. */
function editKind(from: number, to: number, text: string): SuggestEdit['kind'] {
  if (text.length === 0) return 'delete';
  return from === to ? 'insert' : 'replace';
}

/**
 * Report one edit, or block it when its range touches a custom node.
 *
 * @param view - Editor view whose document is inspected.
 * @param options - Plugin callbacks.
 * @param edit - Raw editor-range edit to report or refuse.
 * @returns Always true: the edit was intercepted or refused.
 */
function report(
  view: EditorView,
  options: SuggestPluginOptions,
  edit: RawEdit,
): boolean {
  const { from, to, text } = edit;
  const blocked = blockedNode(view.state.doc, from, to);
  if (blocked !== null) {
    options.onBlocked({ from, to, node: blocked });
    return true;
  }
  options.onEdit({ from, to, text, kind: editKind(from, to, text) });
  return true;
}

/**
 * Handle Enter, Backspace and Delete while Suggesting.
 *
 * @param view - Editor view with the current selection.
 * @param event - Keyboard event to interpret.
 * @param options - Plugin callbacks.
 * @returns True when the key was consumed as a suggestion edit.
 */
function handleKey(
  view: EditorView,
  event: KeyboardEvent,
  options: SuggestPluginOptions,
): boolean {
  const selection = view.state.selection;
  const { from, to } = selection;

  if (event.key === 'Enter') {
    return report(view, options, { from, to, text: '\n\n' });
  }
  if (event.key === 'Backspace') {
    if (from !== to) return report(view, options, { from, to, text: '' });
    if (from <= 1) return false;
    return report(view, options, { from: from - 1, to: from, text: '' });
  }
  if (event.key === 'Delete') {
    if (from !== to) return report(view, options, { from, to, text: '' });
    if (from >= view.state.doc.content.size) return false;
    return report(view, options, { from, to: from + 1, text: '' });
  }
  return false;
}

/**
 * Create the Suggesting-mode plugin.
 *
 * Typed text, Enter, Backspace, Delete and plain-text paste are reported
 * through `onEdit` without changing the document. Ranges touching a code
 * block, image, table, citation or math node go to `onBlocked` instead. A
 * transaction that still changes the document while Suggesting is filtered
 * out. In Editing mode every editor prop returns false and transactions pass
 * through unchanged.
 *
 * @param options - Mode source and edit/block callbacks.
 * @returns ProseMirror plugin that intercepts Suggesting-mode edits.
 */
export function createSuggestPlugin(options: SuggestPluginOptions): Plugin {
  return new Plugin({
    filterTransaction: (tr: Transaction, _state: EditorState) => {
      if (!tr.docChanged) return true;
      return !suggesting(options);
    },
    props: {
      handleTextInput: (view, from, to, text) => {
        if (!suggesting(options)) return false;
        return report(view, options, { from, to, text });
      },
      handleKeyDown: (view, event) => {
        if (!suggesting(options)) return false;
        return handleKey(view, event, options);
      },
      handlePaste: (view, event) => {
        if (!suggesting(options)) return false;
        const text = event.clipboardData?.getData('text/plain');
        if (!text) return false;
        const { from, to } = view.state.selection;
        return report(view, options, {
          from,
          to,
          text: text.replace(/\r\n?/g, '\n'),
        });
      },
    },
  });
}
