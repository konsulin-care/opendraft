// @vitest-environment jsdom
/**
 * Active gutter tests: the plugin draws no comment widget inside the editor
 * content; while focused it reports the selection range or the caret
 * paragraph with its viewport top, and it reports null on blur.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState, TextSelection } from '@milkdown/kit/prose/state';
import { Schema } from '@milkdown/kit/prose/model';
import { EditorView } from '@milkdown/kit/prose/view';

import { captureRange, createActiveGutterPlugin, getActiveGutter } from './active-gutter';
import { createSuggestTrackPlugin } from './suggest-track';
import { trackEditorView } from '../block-editor/editor-liveness';
import { EditorStatus } from '@milkdown/kit/core';
import type { ActiveGutterTarget, ActiveGutterTargetHandler } from './active-gutter';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+', toDOM: () => ['div', 0] },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    text: { group: 'inline', toDOM: () => ['span', 0] },
  },
});

let view: EditorView | null = null;

/** Mount an editor over two paragraphs with the active gutter plugin. */
function mount(onTarget: ActiveGutterTargetHandler = vi.fn()): EditorView {
  const doc = schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, [schema.text('First paragraph')]),
    schema.nodes.paragraph.create(null, [schema.text('Second paragraph')]),
  ]);
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  view = new EditorView(parent, {
    state: EditorState.create({ doc, plugins: [createActiveGutterPlugin({ onTarget })] }),
  });
  return view;
}

/** Report a fixed viewport top for every position. */
function stubTop(editor: EditorView, top = 40): void {
  editor.coordsAtPos = vi.fn(() => ({ top })) as unknown as EditorView['coordsAtPos'];
}

/** Put the caret at the given position of the mounted editor. */
function placeCaret(editor: EditorView, pos: number): void {
  editor.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)));
}

/** Read the last reported target of a spy. */
function lastTarget(spy: ReturnType<typeof vi.fn>): ActiveGutterTarget | null {
  const calls = spy.mock.calls as [EditorView, ActiveGutterTarget | null][];
  const call = calls[calls.length - 1];
  return call === undefined ? null : call[1];
}

afterEach(() => {
  view?.destroy();
  view = null;
  document.body.innerHTML = '';
});

describe('active gutter rendering', () => {
  it('renders no comment widget inside the editor content', () => {
    const editor = mount();
    stubTop(editor);
    placeCaret(editor, 3);
    editor.dom.focus();
    placeCaret(editor, 3);

    expect(getActiveGutter(editor.state).focused).toBe(true);
    expect(editor.dom.querySelector('button')).toBeNull();
    expect(editor.dom.querySelector('.od-comment-gutter')).toBeNull();
  });
});

describe('active gutter reporting', () => {
  it('reports the caret paragraph with its viewport top while focused', () => {
    const onTarget = vi.fn();
    const editor = mount(onTarget);
    stubTop(editor, 42);
    placeCaret(editor, 3);
    editor.dom.focus();
    placeCaret(editor, 20);

    expect(lastTarget(onTarget)).toEqual({ from: 18, to: 34, top: 42 });
  });

  it('reports the selection range when the selection is not empty', () => {
    const onTarget = vi.fn();
    const editor = mount(onTarget);
    stubTop(editor, 17);
    placeCaret(editor, 3);
    editor.dom.focus();

    editor.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2, 6)));

    expect(lastTarget(onTarget)).toEqual({ from: 2, to: 6, top: 17 });
  });

  it('reports null on blur', () => {
    const onTarget = vi.fn();
    const editor = mount(onTarget);
    stubTop(editor);
    placeCaret(editor, 3);
    editor.dom.focus();
    expect(lastTarget(onTarget)).not.toBeNull();

    editor.dom.blur();

    expect(getActiveGutter(editor.state).focused).toBe(false);
    expect(onTarget).toHaveBeenCalled();
    expect(lastTarget(onTarget)).toBeNull();
  });
});

describe('active gutter capture anchors', () => {
  const source = { body: 'Hello world', rawText: 'Hello world\n' };

  /** Mount a one-paragraph editor, optionally tracking suggestions. */
  function mountCapture(track: boolean): EditorView {
    const doc = schema.nodes.doc.create(null, [
      schema.nodes.paragraph.create(null, [schema.text('Hello world')]),
    ]);
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const activeGutter = createActiveGutterPlugin({ onTarget: vi.fn() });
    const state = track
      ? EditorState.create({
          doc,
          plugins: [activeGutter, createSuggestTrackPlugin(doc)],
        })
      : EditorState.create({ doc, plugins: [activeGutter] });
    view = new EditorView(parent, { state });
    return view;
  }

  it('maps a later word through earlier suggestions to its base anchor', () => {
    const editor = mountCapture(true);
    editor.dispatch(editor.state.tr.insertText('Goodbye', 1, 6));

    const anchor = captureRange(editor, 9, 14, source);

    expect(anchor?.exact).toBe('world');
    expect(anchor?.start).toBe(6);
    expect(anchor?.end).toBe(11);
  });

  it('keeps the editing-mode anchor for the same selection', () => {
    const editor = mountCapture(false);

    const anchor = captureRange(editor, 7, 12, source);

    expect(anchor?.exact).toBe('world');
    expect(anchor?.start).toBe(6);
    expect(anchor?.end).toBe(11);
  });
});

describe('active gutter teardown guard', () => {
  it('keeps the gutter state while the owning editor tears down', () => {
    const editor = mount();
    stubTop(editor);
    const stub = { status: EditorStatus.Created };
    trackEditorView(editor, stub);
    placeCaret(editor, 3);
    editor.dom.focus();
    expect(getActiveGutter(editor.state).focused).toBe(true);

    // Milkdown removes editorState before it destroys the view.
    stub.status = EditorStatus.OnDestroy;
    editor.dom.blur();

    expect(editor.isDestroyed).toBe(false);
    expect(getActiveGutter(editor.state).focused).toBe(true);
  });

  it('reports focus changes for a live tracked editor', () => {
    const editor = mount();
    trackEditorView(editor, { status: EditorStatus.Created });

    editor.dom.focus();
    expect(getActiveGutter(editor.state).focused).toBe(true);

    editor.dom.blur();
    expect(getActiveGutter(editor.state).focused).toBe(false);
  });
});
