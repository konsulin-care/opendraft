// @vitest-environment jsdom
/**
 * Pending highlight tests: the plugin marks one editor range with the
 * `od-pending-comment` class and clears it again on null.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorState } from '@milkdown/kit/prose/state';
import { Schema } from '@milkdown/kit/prose/model';
import { EditorView } from '@milkdown/kit/prose/view';

import { EditorStatus } from '@milkdown/kit/core';
import { trackEditorView } from '../block-editor/editor-liveness';
import {
  createPendingHighlightPlugin,
  getPendingRange,
  PENDING_HIGHLIGHT_CLASS,
  setPendingHighlight,
} from './pending-highlight';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+', toDOM: () => ['div', 0] },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    text: { group: 'inline', toDOM: () => ['span', 0] },
  },
});

let view: EditorView | null = null;

/** Mount an editor over one paragraph with the pending highlight plugin. */
function mount(): EditorView {
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, [schema.text('Hello pending world')]),
  ]);
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  view = new EditorView(parent, {
    state: EditorState.create({ doc, plugins: [createPendingHighlightPlugin()] }),
  });
  return view;
}

/** Collect every rendered pending highlight. */
function marks(editor: EditorView): HTMLElement[] {
  return Array.from(editor.dom.querySelectorAll<HTMLElement>(`.${PENDING_HIGHLIGHT_CLASS}`));
}

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.innerHTML = '';
});

describe('pending highlight', () => {
  it('decorates the given range with the pending class', () => {
    const editor = mount();

    setPendingHighlight(editor, { from: 1, to: 6 });

    expect(marks(editor)).toHaveLength(1);
    expect(marks(editor)[0]?.textContent).toBe('Hello');
    expect(getPendingRange(editor.state)).toEqual({ from: 1, to: 6 });
  });

  it('removes the highlight when set to null', () => {
    const editor = mount();
    setPendingHighlight(editor, { from: 7, to: 14 });
    expect(marks(editor)).toHaveLength(1);

    setPendingHighlight(editor, null);

    expect(marks(editor)).toHaveLength(0);
    expect(getPendingRange(editor.state)).toBeNull();
  });

  it('keeps the highlight while the owning editor tears down', () => {
    const editor = mount();
    const stub = { status: EditorStatus.Created };
    trackEditorView(editor, stub);
    setPendingHighlight(editor, { from: 1, to: 6 });

    // Milkdown removes editorState before it destroys the view.
    stub.status = EditorStatus.OnDestroy;
    setPendingHighlight(editor, null);

    expect(editor.isDestroyed).toBe(false);
    expect(getPendingRange(editor.state)).toEqual({ from: 1, to: 6 });
    expect(marks(editor)).toHaveLength(1);
  });

  it('clears the highlight for a live tracked editor', () => {
    const editor = mount();
    trackEditorView(editor, { status: EditorStatus.Created });
    setPendingHighlight(editor, { from: 1, to: 6 });

    setPendingHighlight(editor, null);

    expect(getPendingRange(editor.state)).toBeNull();
    expect(marks(editor)).toHaveLength(0);
  });
});
