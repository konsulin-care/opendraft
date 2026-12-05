// @vitest-environment jsdom
/**
 * Active gutter tests: the plugin draws one comment button for the paragraph
 * holding the caret while the editor is focused, hides it on blur, and
 * reports the whole paragraph when the button is clicked.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from '@milkdown/kit/prose/state';
import { Schema } from '@milkdown/kit/prose/model';
import { TextSelection } from '@milkdown/kit/prose/state';
import { EditorView } from '@milkdown/kit/prose/view';

import {
  COMMENT_GUTTER_CLASS,
  createActiveGutterPlugin,
  getActiveGutter,
} from './active-gutter';
import type { ActiveParagraph } from './active-gutter';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+', toDOM: () => ['div', 0] },
    paragraph: {
      group: 'block',
      content: 'inline*',
      toDOM: () => ['p', 0],
    },
    text: { group: 'inline', toDOM: () => ['span', 0] },
  },
});

let view: EditorView | null = null;

/** Mount an editor over two paragraphs with the active gutter plugin. */
function mount(onComment = vi.fn()): EditorView {
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, [schema.text('First paragraph')]),
    schema.nodes.paragraph.create(null, [schema.text('Second paragraph')]),
  ]);
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  view = new EditorView(parent, {
    state: EditorState.create({
      doc,
      plugins: [createActiveGutterPlugin({ onComment })],
    }),
  });
  return view;
}

/** Put the caret at the given position of the mounted editor. */
function placeCaret(editor: EditorView, pos: number): void {
  editor.dispatch(
    editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)),
  );
}

/** Collect the rendered comment buttons. */
function buttons(editor: EditorView): HTMLButtonElement[] {
  return Array.from(
    editor.dom.querySelectorAll<HTMLButtonElement>(`.${COMMENT_GUTTER_CLASS}`),
  );
}

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.innerHTML = '';
});

describe('active gutter visibility', () => {
  it('renders no comment button while the editor is not focused', () => {
    const editor = mount();
    placeCaret(editor, 3);

    expect(getActiveGutter(editor.state).focused).toBe(false);
    expect(buttons(editor)).toHaveLength(0);
  });

  it('renders one comment button for the paragraph holding the caret only', () => {
    const editor = mount();
    placeCaret(editor, 3);
    editor.dom.focus();
    placeCaret(editor, 3);

    const found = buttons(editor);
    expect(found).toHaveLength(1);
    expect(found[0]!.dataset.paragraphFrom).toBe('1');
    expect(found[0]!.dataset.paragraphTo).toBe('16');
    expect(found[0]!.querySelector('svg')).not.toBeNull();

    placeCaret(editor, 20);
    expect(getActiveGutter(editor.state).paragraph).toEqual({ from: 18, to: 34 });
    const moved = buttons(editor);
    expect(moved).toHaveLength(1);
    expect(moved[0]!.dataset.paragraphFrom).toBe('18');
  });

  it('removes the button when the editor loses focus', () => {
    const editor = mount();
    placeCaret(editor, 3);
    editor.dom.focus();
    placeCaret(editor, 3);
    expect(buttons(editor)).toHaveLength(1);

    editor.dom.blur();

    expect(getActiveGutter(editor.state).focused).toBe(false);
    expect(buttons(editor)).toHaveLength(0);
  });
});

describe('active gutter click', () => {
  it('reports the whole paragraph holding the caret', () => {
    const onComment = vi.fn();
    const editor = mount(onComment);
    placeCaret(editor, 4);
    editor.dom.focus();
    placeCaret(editor, 4);

    buttons(editor)[0]!.click();

    expect(onComment).toHaveBeenCalledTimes(1);
    const [receivedView, paragraph] = onComment.mock.calls[0] as [
      EditorView,
      ActiveParagraph,
    ];
    expect(receivedView).toBe(editor);
    expect(paragraph).toEqual({ from: 1, to: 16 });
  });
});

describe('active gutter plugin state', () => {
  it('tracks the active paragraph and clears it on blur', () => {
    const editor = mount();
    placeCaret(editor, 20);
    editor.dom.focus();
    placeCaret(editor, 20);

    expect(getActiveGutter(editor.state)).toEqual({
      focused: true,
      paragraph: { from: 18, to: 34 },
    });

    editor.dom.blur();
    expect(getActiveGutter(editor.state)).toEqual({
      focused: false,
      paragraph: null,
    });
  });
});
