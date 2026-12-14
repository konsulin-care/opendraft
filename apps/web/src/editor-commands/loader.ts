/**
 * On-demand loader for the editor command sets. Both factories import the
 * editor stacks (Milkdown presets, CodeMirror commands), so they are pulled
 * in through dynamic imports and cached: the editor shell can render its
 * toolbar before either stack has been downloaded.
 */
import type { EditorView } from '@codemirror/view';
import type { Editor } from '@milkdown/kit/core';
import { getActiveBlockEditor } from '../caret-mode-switch';
import { INACTIVE_STATE } from './types';
import type { EditorCommands } from './types';

const noop = (): void => undefined;

/**
 * Command set reported while the Milkdown command module has not resolved:
 * every action is a no-op and the toolbar renders as if not ready.
 */
export const UNAVAILABLE_COMMANDS: EditorCommands = {
  canFormat: false,
  undo: noop,
  redo: noop,
  toggleBold: noop,
  toggleItalic: noop,
  toggleStrike: noop,
  toggleInlineCode: noop,
  toggleLink: noop,
  insertCitation: noop,
  inlineMath: noop,
  setHeading: noop,
  bulletList: noop,
  orderedList: noop,
  taskList: noop,
  blockquote: noop,
  codeBlock: noop,
  table: noop,
  hr: noop,
  image: noop,
  activeState: () => INACTIVE_STATE,
};

/** Cached Milkdown command set; the module is evaluated once. */
let milkdownCommands: Promise<EditorCommands> | undefined;

/** Cached source command sets, keyed by the view accessor they bind to. */
const sourceCommands = new WeakMap<
  () => EditorView | null | undefined,
  Promise<EditorCommands>
>();

/**
 * Load the Milkdown command set, evaluating the command module once and
 * returning the same command set on repeat calls.
 *
 * @param getEditor - Returns the active block editor, or undefined.
 * @returns The command set bound to the active block editor.
 */
export function loadMilkdownCommands(
  getEditor: () => Editor | undefined = getActiveBlockEditor,
): Promise<EditorCommands> {
  milkdownCommands ??= import('./milkdown-commands').then((module) =>
    module.createMilkdownCommands(getEditor),
  );
  return milkdownCommands;
}

/**
 * Load the CodeMirror source command set for one view accessor. The module
 * is evaluated once; each distinct accessor gets its own cached command set.
 *
 * @param getView - Returns the mounted CodeMirror view, or null while unmounted.
 * @returns The command set bound to the source editor.
 */
export function loadSourceCommands(
  getView: () => EditorView | null | undefined,
): Promise<EditorCommands> {
  let pending = sourceCommands.get(getView);
  if (pending === undefined) {
    pending = import('./source-commands').then((module) =>
      module.createSourceCommands(getView),
    );
    sourceCommands.set(getView, pending);
  }
  return pending;
}
