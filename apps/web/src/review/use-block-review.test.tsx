// @vitest-environment jsdom
/**
 * Suggesting session hook tests: the effect cleanup must not reconfigure the
 * state of an editor that is already tearing down, because ProseMirror still
 * reports `isDestroyed === false` while Milkdown's context is gone.
 */
import { describe, expect, it, vi } from 'vitest';
import { useRef } from 'react';
import { render } from '@testing-library/react';
import { EditorState } from '@milkdown/kit/prose/state';
import { Schema } from '@milkdown/kit/prose/model';
import { EditorView } from '@milkdown/kit/prose/view';
import { EditorStatus } from '@milkdown/kit/core';
import type { Editor } from '@milkdown/kit/core';
import { trackEditorView } from '../block-editor/editor-liveness';
import { createSuggestRuntime, useSuggestSession } from './use-block-review';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+', toDOM: () => ['div', 0] },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    text: { group: 'inline', toDOM: () => ['span', 0] },
  },
});

/** Mount a bare editor view the Suggesting session can install into. */
function mountView(): EditorView {
  const doc = schema.nodes.doc.create(null, [schema.nodes.paragraph.create(null, [schema.text('Body text.')])]);
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  return new EditorView(parent, { state: EditorState.create({ doc, plugins: [] }) });
}

/** Fake Milkdown editor whose `action` hands out one ProseMirror view. */
function fakeEditor(view: EditorView): Editor {
  return { action: (fn: (ctx: unknown) => unknown) => fn({ get: () => view }) } as unknown as Editor;
}

/** Probe that runs the Suggesting session hook for one fake editor. */
function SuggestProbe(props: { editor: Editor }) {
  const editorRef = useRef<Editor | null>(props.editor);
  const suggestRef = useRef(createSuggestRuntime());
  useSuggestSession({
    ready: true, mode: 'suggesting', editorRef,
    suggestRef: suggestRef as never, ownIds: '',
  });
  return null;
}

describe('useSuggestSession cleanup', () => {
  it('leaves a tearing-down view untouched on unmount', () => {
    const view = mountView();
    const stub = { status: EditorStatus.Created };
    trackEditorView(view, stub);
    const updateState = vi.spyOn(view, 'updateState');

    const { unmount } = render(<SuggestProbe editor={fakeEditor(view)} />);
    updateState.mockClear();

    // Milkdown removes editorState before it destroys the view.
    stub.status = EditorStatus.OnDestroy;
    unmount();

    expect(view.isDestroyed).toBe(false);
    expect(updateState).not.toHaveBeenCalled();
    view.destroy();
  });

  it('reconfigures a live view on unmount', () => {
    const view = mountView();
    trackEditorView(view, { status: EditorStatus.Created });
    const updateState = vi.spyOn(view, 'updateState');

    const { unmount } = render(<SuggestProbe editor={fakeEditor(view)} />);
    updateState.mockClear();
    unmount();

    expect(updateState).toHaveBeenCalledTimes(1);
    view.destroy();
  });
});
