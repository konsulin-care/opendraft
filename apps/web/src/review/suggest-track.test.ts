import { describe, it, expect } from 'vitest';
import { EditorState, TextSelection } from '@milkdown/kit/prose/state';
import { Schema } from '@milkdown/kit/prose/model';
import type { Decoration } from '@milkdown/kit/prose/view';
import {
  createSuggestTrackPlugin,
  getSuggestDecorations,
  getTrackedChanges,
  SUGGEST_GHOST_CLASS,
  SUGGEST_INS_CLASS,
} from './suggest-track';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    text: { group: 'inline' },
  },
});

/** Build a one-paragraph document from plain text. */
function docWith(text: string) {
  return schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, text ? [schema.text(text)] : []),
  ]);
}

/** Create an editor state whose base document is the given plain text. */
function createState(text: string): EditorState {
  const doc = docWith(text);
  return EditorState.create({ doc, plugins: [createSuggestTrackPlugin(doc)] });
}

/** Type one character at a position and return the next state. */
function typeAt(state: EditorState, position: number, character: string): EditorState {
  return state.apply(state.tr.insertText(character, position));
}

/** Read the attribute bag of an inline decoration type. */
function attrsOf(decoration: Decoration): Record<string, string> {
  const withType = decoration as unknown as { type: { attrs: Record<string, string> } };
  return withType.type.attrs;
}

/** Whether a decoration is a widget with its own toDOM factory. */
function isWidget(decoration: Decoration): boolean {
  const withType = decoration as unknown as { type: { toDOM?: unknown } };
  return typeof withType.type.toDOM === 'function';
}

/** Render a widget decoration's DOM node. */
function renderWidget(decoration: Decoration): HTMLElement {
  const withType = decoration as unknown as { type: { toDOM: () => HTMLElement } };
  return withType.type.toDOM();
}

describe('suggest track changes', () => {
  it('tracks consecutive typed characters as one insertion', () => {
    let state = createState('Hello');
    for (const [index, character] of ['T', 'h', 'i', 's'].entries()) {
      state = typeAt(state, 1 + index, character);
    }

    const changes = getTrackedChanges(state);
    expect(changes).toHaveLength(1);
    expect(changes[0]!.fromA).toBe(1);
    expect(changes[0]!.toA).toBe(1);
    expect(changes[0]!.insertedText).toBe('This');
    expect(changes[0]!.deletedText).toBe('');
    expect(changes[0]!.fromB).toBe(1);
    expect(changes[0]!.toB).toBe(5);
  });

  it('tracks a replaced selection plus following typing as one change', () => {
    let state = createState('Hello world');
    state = state.apply(state.tr.insertText('Goodbye', 1, 6));
    state = typeAt(state, 8, ',');

    const changes = getTrackedChanges(state);
    expect(changes).toHaveLength(1);
    expect(changes[0]!.fromA).toBe(1);
    expect(changes[0]!.toA).toBe(6);
    expect(changes[0]!.deletedText).toBe('Hello');
    expect(changes[0]!.insertedText).toBe('Goodbye,');
  });
});

describe('suggest track word replacement', () => {
  /** Type text one character per transaction at the current selection. */
  function typeText(state: EditorState, text: string): EditorState {
    let next = state;
    for (const character of [...text]) {
      next = next.apply(next.tr.insertText(character));
    }
    return next;
  }

  /** Replace the word "Indonesia" by typing over a selection of it. */
  function replaceIndonesia(): EditorState {
    const start = createState('In Indonesia, analysis');
    const selected = start.apply(
      start.tr.setSelection(TextSelection.create(start.doc, 4, 13)),
    );
    return typeText(selected, 'Andalusia');
  }

  it('tracks a typed word replacement as one change', () => {
    const changes = getTrackedChanges(replaceIndonesia());

    expect(changes).toHaveLength(1);
    expect(changes[0]!.deletedText).toBe('Indonesia');
    expect(changes[0]!.insertedText).toBe('Andalusia');
  });

  it('paints one ghost holding the whole deleted word', () => {
    const widgets = getSuggestDecorations(replaceIndonesia())
      .find()
      .filter(isWidget);

    expect(widgets).toHaveLength(1);
    expect(renderWidget(widgets[0]!).getAttribute('title')).toBe('Indonesia');
  });

  it('paints one insert highlight covering the whole replacement', () => {
    const state = replaceIndonesia();
    const inline = getSuggestDecorations(state)
      .find()
      .filter((decoration) => !isWidget(decoration));

    expect(inline).toHaveLength(1);
    expect(attrsOf(inline[0]!)['class']).toBe(SUGGEST_INS_CLASS);
    expect(state.doc.textBetween(inline[0]!.from, inline[0]!.to)).toBe('Andalusia');
  });
});

describe('suggest track decorations', () => {
  it('marks insertions inline and renders deleted base text as a ghost widget', () => {
    let state = createState('Hello world');
    state = state.apply(state.tr.insertText('Goodbye', 1, 6));

    const decorations = getSuggestDecorations(state).find();

    const inline = decorations.filter((decoration) => !isWidget(decoration));
    expect(inline).toHaveLength(1);
    expect(inline[0]!.from).toBe(1);
    expect(inline[0]!.to).toBe(8);
    expect(attrsOf(inline[0]!)['class']).toBe(SUGGEST_INS_CLASS);

    const widgets = decorations.filter(isWidget);
    expect(widgets).toHaveLength(1);
    expect(widgets[0]!.from).toBe(1);
    const span = renderWidget(widgets[0]!);
    expect(span.className).toBe(SUGGEST_GHOST_CLASS);
    expect(span.getAttribute('contenteditable')).toBe('false');
    expect(span.textContent).toBe('Hello');
    expect(span.getAttribute('title')).toBe('Hello');
  });

  it('caps a long deletion in the ghost while the title keeps the full text', () => {
    const deleted = 'x'.repeat(50);
    let state = createState(`${deleted} tail`);
    state = state.apply(state.tr.insertText('', 1, 1 + deleted.length));

    const widgets = getSuggestDecorations(state)
      .find()
      .filter(isWidget);
    expect(widgets).toHaveLength(1);
    const span = renderWidget(widgets[0]!);
    expect(span.textContent).toBe(`${'x'.repeat(40)}…`);
    expect(Array.from(span.textContent ?? '')).toHaveLength(41);
    expect(span.getAttribute('title')).toBe(deleted);
  });
});
