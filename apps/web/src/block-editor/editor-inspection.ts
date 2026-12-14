/**
 * Milkdown-backed editor inspection helpers: the imperative test API, caret
 * placement and the pending-focus handshake. Kept apart from the block-editor
 * registry so the registry stays free of the milkdown runtime while the
 * editor shell can still read the active view.
 */
import { editorViewCtx } from '@milkdown/kit/core';
import type { Editor } from '@milkdown/kit/core';
import { getMarkdown, replaceAll } from '@milkdown/kit/utils';
import { Selection, TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { takePendingFocus, type EditorTestApi } from '../caret-mode-switch';

/**
 * Fulfil an outstanding focus request by focusing a newly registered
 * block editor's surface; no-op while no request is pending or while
 * the registering body's short differs from the requested one (a
 * concurrent lazy-mount of another block must not steal the request).
 *
 * @param editor - The block editor that just registered.
 * @param short - Short name of the block body that just registered.
 */
export function fulfillPendingFocus(editor: Editor, short: string): void {
  if (!takePendingFocus(short)) return;
  editor.action((ctx) => ctx.get(editorViewCtx).focus());
}

/**
 * Build the imperative test/external API around a milkdown editor.
 *
 * The second parameter is accepted for callers that still pass a surface
 * switch callback; with the editor-mode system removed it is ignored.
 *
 * @param editor - The Milkdown editor instance to wrap.
 * @param _syncContent - Unused legacy mode-switch callback.
 * @returns The imperative API bound to the editor.
 */
export function createTestApi(
  editor: Editor,
  _syncContent?: (mode: 'wysiwyg' | 'source') => void,
): EditorTestApi {
  return {
    insertText: (text) => {
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const position = view.state.doc.content.size;
        view.dispatch(view.state.tr.insertText(text, position));
      });
    },
    getMarkdown: () => editor.action(getMarkdown()),
    setMarkdown: (markdown) => editor.action(replaceAll(markdown)),
    getCaret: () => editor.action((ctx) => ctx.get(editorViewCtx).state.selection.from),
    setCaret: (pos) => editor.action((ctx) => placeVisualCaret(ctx.get(editorViewCtx), pos)),
  };
}

/**
 * Place the ProseMirror selection and scroll it into view.
 *
 * @param view - ProseMirror view of the visual editor.
 * @param pos - Target position, clamped to the document; null places the caret at document start.
 */
function placeVisualCaret(view: EditorView, pos: number | null): void {
  const { doc } = view.state;
  const selection = pos === null
    ? Selection.atStart(doc)
    : TextSelection.near(doc.resolve(Math.max(0, Math.min(pos, doc.content.size))));
  view.dispatch(view.state.tr.setSelection(selection).scrollIntoView());
}
