/**
 * Suggesting-mode ProseMirror plugin.
 *
 * In Suggesting mode edits are applied to the live ProseMirror document with
 * transactions tagged on {@link suggestKey}. The change tracker reads those
 * tagged transactions to build review suggestions, while the document paints
 * in the same frame with native caret, IME composition and undo/redo.
 *
 * Untagged document changes are filtered out while suggesting. Transactions
 * that touch a code block, image, table, citation or math node are refused so
 * their raw markdown is never rewritten inline.
 */

import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import type { Command, EditorState, Transaction } from '@milkdown/kit/prose/state';
import { joinBackward, joinForward } from '@milkdown/kit/prose/commands';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';

/** Tag identifying Suggesting-mode transactions. */
export const suggestKey = new PluginKey('od-suggest-edit');

/** One applied edit notification, expressed in editor positions. */
export interface SuggestEdit {
  from: number;
  to: number;
  text: string;
  kind: 'insert' | 'delete' | 'replace';
}

/** An edit refused because its range touches a custom node view. */
export interface BlockedEdit {
  from: number;
  to: number;
  node: string;
}

/** Source of the current Suggesting-mode flag. */
export type SuggestingSource = boolean | (() => boolean);

/** Options of {@link createSuggestPlugin}. */
export interface SuggestPluginOptions {
  isSuggesting: SuggestingSource;
  onEdit?: (edit: SuggestEdit) => void;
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

/** Report an applied edit to the optional listener. */
function notifyEdit(options: SuggestPluginOptions, from: number, to: number, text: string): void {
  options.onEdit?.({ from, to, text, kind: editKind(from, to, text) });
}

/** A range plus the action to run when the range is editable. */
interface GuardedEdit {
  from: number;
  to: number;
  action: () => boolean;
}

/** A range plus the literal text an insert or replace would apply. */
interface TextEdit {
  from: number;
  to: number;
  text: string;
}

/** Refuse a range that touches a blocked node, or run an action. */
function guard(view: EditorView, options: SuggestPluginOptions, edit: GuardedEdit): boolean {
  const blocked = blockedNode(view.state.doc, edit.from, edit.to);
  if (blocked !== null) {
    options.onBlocked({ from: edit.from, to: edit.to, node: blocked });
    return true;
  }
  return edit.action();
}

/** Dispatch a transaction tagged as a Suggesting-mode edit. */
function dispatchTagged(view: EditorView, tr: Transaction): void {
  view.dispatch(tr.setMeta(suggestKey, true));
}

/** Apply one insert-or-replace edit to the live document. */
function insertText(
  view: EditorView,
  options: SuggestPluginOptions,
  edit: TextEdit,
): boolean {
  const { from, to, text } = edit;
  return guard(view, options, {
    from,
    to,
    action: () => {
      dispatchTagged(view, view.state.tr.insertText(text, from, to));
      notifyEdit(options, from, to, text);
      return true;
    },
  });
}

/** Delete a selected range or one adjacent character. */
function deleteRange(
  view: EditorView,
  options: SuggestPluginOptions,
  from: number,
  to: number,
): boolean {
  return guard(view, options, {
    from,
    to,
    action: () => {
      dispatchTagged(view, view.state.tr.delete(from, to));
      notifyEdit(options, from, to, '');
      return true;
    },
  });
}

/** Run a ProseMirror command with the Suggesting tag on its transaction. */
function runTaggedCommand(view: EditorView, command: Command): boolean {
  return command(view.state, (tr) => dispatchTagged(view, tr), view);
}

/** Apply a tagged paragraph split on Enter, deleting any selection first. */
function handleEnter(view: EditorView, options: SuggestPluginOptions): boolean {
  const { from, to, empty } = view.state.selection;
  return guard(view, options, {
    from,
    to,
    action: () => {
      const tr = view.state.tr;
      if (!empty) tr.deleteSelection();
      tr.split(tr.selection.from);
      dispatchTagged(view, tr);
      notifyEdit(options, from, to, '\n\n');
      return true;
    },
  });
}

/** Handle Enter, Backspace and Delete while Suggesting. */
function handleKey(
  view: EditorView,
  event: KeyboardEvent,
  options: SuggestPluginOptions,
): boolean {
  const { from, to, empty } = view.state.selection;
  const doc = view.state.doc;

  if (event.key === 'Enter') return handleEnter(view, options);

  if (event.key === 'Backspace') {
    if (!empty) return deleteRange(view, options, from, to);
    if (from <= 1) return false;
    const resolved = doc.resolve(from);
    if (resolved.parentOffset === 0 && resolved.depth > 0) {
      return guard(view, options, {
        from: from - 1,
        to: from,
        action: () => runTaggedCommand(view, joinBackward),
      });
    }
    return deleteRange(view, options, from - 1, from);
  }

  if (event.key === 'Delete') {
    if (!empty) return deleteRange(view, options, from, to);
    const resolved = doc.resolve(from);
    if (resolved.parentOffset === resolved.parent.content.size && resolved.depth > 0) {
      return guard(view, options, {
        from,
        to: from + 1,
        action: () => runTaggedCommand(view, joinForward),
      });
    }
    if (from + 1 > doc.content.size) return false;
    return deleteRange(view, options, from, from + 1);
  }

  return false;
}

/**
 * Create the Suggesting-mode plugin: typed text, Enter, Backspace, Delete and
 * plain-text paste apply to the live document through tagged transactions,
 * blocked nodes are refused, untagged changes are filtered out, and Editing
 * mode leaves every prop and transaction untouched.
 */
export function createSuggestPlugin(options: SuggestPluginOptions): Plugin {
  let currentView: EditorView | null = null;

  return new Plugin({
    view: (view) => {
      currentView = view;
      return {
        update: (next) => {
          currentView = next;
        },
        destroy: () => {
          currentView = null;
        },
      };
    },
    filterTransaction: (tr: Transaction, _state: EditorState) => {
      if (!tr.docChanged) return true;
      if (!suggesting(options)) return true;
      if (tr.getMeta(suggestKey) === true) return true;
      if (tr.getMeta('history$') !== undefined) return true;
      if (currentView?.composing === true) return true;
      return false;
    },
    props: {
      handleTextInput: (view, from, to, text) => {
        if (!suggesting(options)) return false;
        return insertText(view, options, { from, to, text });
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
        return insertText(view, options, {
          from,
          to,
          text: text.replace(/\r\n?/g, '\n'),
        });
      },
    },
  });
}
