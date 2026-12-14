import type { Editor } from '@milkdown/kit/core';
import type { EditorView } from '@milkdown/kit/prose/view';

/**
 * Registry of mounted block editors. Type-only milkdown imports keep this
 * module free of the milkdown runtime so the editor shell can reach the
 * active editor and its view without loading the editor vendor chunks.
 */
interface RegisteredEditor {
  /** The mounted block editor. */
  editor: Editor;
  /** Reads the editor's ProseMirror view, when the caller supplied one. */
  getView?: () => EditorView;
}

/** Registered block editors, most recently registered last. */
const blockEditors: RegisteredEditor[] = [];

/** Entry whose surface most recently received DOM focus; validated on read. */
let focusedBlockEditor: RegisteredEditor | null = null;

/**
 * Register a mounted block editor so toolbar commands can target it.
 *
 * @param editor - The Milkdown editor of a mounted block.
 * @param getView - Reads the editor's ProseMirror view; optional so tests
 *   that only exercise command dispatch can register a bare editor.
 * @returns Callback removing the editor from the registry (idempotent).
 */
export function registerBlockEditor(
  editor: Editor,
  getView?: () => EditorView,
): () => void {
  const entry: RegisteredEditor = { editor, getView };
  if (!blockEditors.some((registered) => registered.editor === editor)) {
    blockEditors.push(entry);
  }
  return () => unregisterBlockEditor(editor);
}

/**
 * Remove a block editor from the registry. The focus pointer survives a
 * remove/re-add churn of the same editor and is dropped only once no
 * block editors remain.
 *
 * @param editor - The editor to remove.
 */
function unregisterBlockEditor(editor: Editor): void {
  const index = blockEditors.findIndex((entry) => entry.editor === editor);
  if (index >= 0) blockEditors.splice(index, 1);
  if (blockEditors.length === 0) focusedBlockEditor = null;
}

/**
 * Record DOM focus on a block editor's surface as the active target.
 *
 * @param editor - The editor whose surface received focus.
 */
export function focusBlockEditor(editor: Editor): void {
  focusedBlockEditor =
    blockEditors.find((entry) => entry.editor === editor) ?? null;
}

/** Short name of the block whose editor should receive DOM focus next. */
let pendingFocusShort: string | null = null;

/**
 * Request DOM focus for a freshly created block. The request names the
 * block's short and is fulfilled with a real DOM focus when a block
 * body registers its editor via the pending-focus handshake.
 *
 * @param short - Short name of the block that was just created.
 */
export function requestFocusForShort(short: string): void {
  pendingFocusShort = short;
}

/**
 * Consume the pending focus request when it names the given block short.
 * A mismatch leaves the request pending so a concurrent lazy-mount of
 * another block cannot steal it.
 *
 * @param short - Short name of the block that just registered.
 * @returns True when the request named this block and was consumed.
 */
export function takePendingFocus(short: string): boolean {
  if (pendingFocusShort === null || pendingFocusShort !== short) return false;
  pendingFocusShort = null;
  return true;
}

/** The entry toolbar commands and view reads target. */
function activeEntry(): RegisteredEditor | undefined {
  if (
    focusedBlockEditor !== null &&
    blockEditors.some((entry) => entry.editor === focusedBlockEditor?.editor)
  ) {
    return focusedBlockEditor;
  }
  return blockEditors[blockEditors.length - 1];
}

/**
 * The block editor toolbar commands target: the most recently focused
 * registered editor, falling back to the most recently registered one.
 * Exported for {@link useEditorCommands}, which binds the Milkdown command
 * set to it.
 *
 * @returns The active block editor, or undefined when none is registered.
 */
export function getActiveBlockEditor(): Editor | undefined {
  return activeEntry()?.editor;
}

/**
 * The ProseMirror view of the active block editor, when its registration
 * carried a view accessor.
 *
 * @returns The active editor's view, or undefined when there is none.
 */
export function getActiveEditorView(): EditorView | undefined {
  return activeEntry()?.getView?.();
}

/** Imperative handle exposed for tests and external tools. */
export interface EditorTestApi {
  /** Insert text at the end of the document through the editor state. */
  insertText(text: string): void;
  /** Current markdown as seen by the editor. */
  getMarkdown(): string;
  /** Replace the entire editor content with new markdown. */
  setMarkdown(markdown: string): void;
  /** Current visual (ProseMirror) selection position. */
  getCaret(): number;
  /** Place the visual caret; values past the end clamp to the document end. */
  setCaret(pos: number): void;
}
