// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { EditorState, TextSelection } from '@milkdown/kit/prose/state';
import type { Transaction } from '@milkdown/kit/prose/state';
import { Schema, Slice } from '@milkdown/kit/prose/model';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';

import { createSuggestPlugin, suggestKey } from './suggest-plugin';
import type { SuggestPluginOptions } from './suggest-plugin';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    text: { group: 'inline' },
    code_block: { group: 'block', content: 'text*', code: true, marks: '' },
    'image-block': { group: 'block', atom: true, selectable: true },
    table: { group: 'block', atom: true },
    citation: { group: 'block', atom: true },
    math: { group: 'block', atom: true },
  },
  marks: { strong: {} },
});

/** Build a document with one paragraph plus every custom node type. */
function buildDoc(): PmNode {
  return schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, [schema.text('Hello world')]),
    schema.nodes.code_block.create(null, [schema.text('let x = 1')]),
    schema.nodes['image-block'].create(),
    schema.nodes.table.create(),
    schema.nodes.citation.create(),
    schema.nodes.math.create(),
  ]);
}

/** Build a one-paragraph document. */
function oneParagraph(): PmNode {
  return schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, [schema.text('Hello world')]),
  ]);
}

/** Build a two-paragraph document. */
function twoParagraphs(): PmNode {
  return schema.nodes.doc.create(null, [
    schema.nodes.paragraph.create(null, [schema.text('Hello')]),
    schema.nodes.paragraph.create(null, [schema.text('Second')]),
  ]);
}

/** A mutable view whose dispatch really applies transactions to its state. */
interface Harness {
  /** Plugin under test. */
  plugin: ReturnType<typeof createSuggestPlugin>;
  /** Fake editor view sharing the live state. */
  view: EditorView;
  /** Blocked-edit spy. */
  onBlocked: ReturnType<typeof vi.fn>;
  /** Every dispatched transaction, in order. */
  transactions: Transaction[];
}

/** Create plugin, live state and a dispatching fake view for one test. */
function makeView(
  isSuggesting: SuggestPluginOptions['isSuggesting'],
  doc: PmNode = buildDoc(),
): Harness {
  const onBlocked = vi.fn();
  const plugin = createSuggestPlugin({ isSuggesting, onBlocked });
  let state = EditorState.create({ doc, plugins: [plugin] });
  const transactions: Transaction[] = [];
  const view = {
    get state() {
      return state;
    },
    composing: false,
    dispatch(tr: Transaction) {
      transactions.push(tr);
      state = state.apply(tr);
    },
    endOfTextblock(direction: string) {
      const { $from } = state.selection;
      if (direction === 'backward') return $from.parentOffset === 0;
      if (direction === 'forward') return $from.parentOffset === $from.parent.content.size;
      return false;
    },
  } as unknown as EditorView;
  return { plugin, view, onBlocked, transactions };
}

/** Move the selection without changing the document. */
function select(view: EditorView, from: number, to = from): void {
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
}

/** Call the plugin's text-input prop. */
function typeText(
  { plugin, view }: Harness,
  from: number,
  to: number,
  text: string,
): boolean {
  const handler = plugin.props!.handleTextInput!;
  return handler.call(plugin, view, from, to, text, () => view.state.tr) === true;
}

/** Call the plugin's paste prop with plain text on the clipboard. */
function pasteText({ plugin, view }: Harness, text: string): boolean {
  const event = { clipboardData: { getData: () => text } } as unknown as ClipboardEvent;
  const handler = plugin.props!.handlePaste!;
  return handler.call(plugin, view, event, Slice.empty) === true;
}

/** Call the plugin's keydown prop for one key. */
function pressKey({ plugin, view }: Harness, key: string): boolean {
  const handler = plugin.props!.handleKeyDown!;
  return handler.call(plugin, view, { key } as KeyboardEvent) === true;
}

/** Whether any inline node in the given subtree carries a strong mark. */
function hasStrongMark(node: PmNode): boolean {
  let found = false;
  node.descendants((child) => {
    if (child.marks.some((mark) => mark.type.name === 'strong')) found = true;
    return !found;
  });
  return found;
}

/** Find the start position of the first node with the given type name. */
function positionOf(doc: PmNode, name: string): number {
  let found = -1;
  doc.descendants((node, pos) => {
    if (found >= 0) return false;
    if (node.type.name === name) {
      found = pos;
      return false;
    }
    return true;
  });
  if (found < 0) throw new Error(`No node: ${name}`);
  return found;
}

describe('createSuggestPlugin — Suggesting typing', () => {
  it('inserts typed characters in order, leaves the caret after them and tags each transaction', () => {
    const harness = makeView(() => true);
    select(harness.view, 6);

    for (const char of 'abc') {
      const from = harness.view.state.selection.from;
      expect(typeText(harness, from, from, char)).toBe(true);
    }

    expect(harness.view.state.doc.firstChild!.textContent).toBe('Helloabc world');
    expect(harness.view.state.selection.from).toBe(9);
    const changed = harness.transactions.filter((tr) => tr.docChanged);
    expect(changed).toHaveLength(3);
    for (const tr of changed) expect(tr.getMeta(suggestKey)).toBe(true);
  });

  it('keeps typed markdown characters literal without creating a strong mark', () => {
    const harness = makeView(() => true);
    select(harness.view, 6);

    for (const char of '**x**') {
      const from = harness.view.state.selection.from;
      expect(typeText(harness, from, from, char)).toBe(true);
    }

    const paragraph = harness.view.state.doc.firstChild!;
    expect(paragraph.textContent).toBe('Hello**x** world');
    expect(hasStrongMark(paragraph)).toBe(false);
  });
});

describe('createSuggestPlugin — Suggesting keys and paste', () => {
  it('splits a paragraph on Enter', () => {
    const harness = makeView(() => true, oneParagraph());
    select(harness.view, 6);

    expect(pressKey(harness, 'Enter')).toBe(true);
    expect(harness.view.state.doc.childCount).toBe(2);
    expect(harness.view.state.doc.firstChild!.textContent).toBe('Hello');
    expect(harness.view.state.doc.lastChild!.textContent).toBe(' world');
  });

  it('joins paragraphs when Backspace is pressed at a paragraph start', () => {
    const harness = makeView(() => true, twoParagraphs());
    const secondStart = harness.view.state.doc.child(0).nodeSize + 1;
    select(harness.view, secondStart);

    expect(pressKey(harness, 'Backspace')).toBe(true);
    expect(harness.view.state.doc.childCount).toBe(1);
    expect(harness.view.state.doc.textContent).toBe('HelloSecond');
  });

  it('inserts normalised plain text on paste', () => {
    const harness = makeView(() => true);
    select(harness.view, 6);

    expect(pasteText(harness, 'a\r\nb')).toBe(true);
    expect(harness.view.state.doc.firstChild!.textContent).toBe('Helloa\nb world');
    expect(harness.transactions.filter((tr) => tr.docChanged)[0]!.getMeta(suggestKey)).toBe(true);
  });
});

describe('createSuggestPlugin — filters', () => {
  it('filters untagged changes while suggesting but lets history through', () => {
    const harness = makeView(() => true);
    const plain = harness.view.state.tr.insertText('X', 6, 6);
    const history = harness.view.state.tr.insertText('X', 6, 6).setMeta('history$', {});

    expect(harness.plugin.spec.filterTransaction!(plain, harness.view.state)).toBe(false);
    expect(harness.plugin.spec.filterTransaction!(history, harness.view.state)).toBe(true);
  });
});

describe('createSuggestPlugin — Editing mode', () => {
  it('passes transactions through unchanged and does not report edits', () => {
    const harness = makeView(false);
    const tr = harness.view.state.tr.insertText('X', 6, 6);

    expect(harness.plugin.spec.filterTransaction!(tr, harness.view.state)).toBe(true);
    expect(typeText(harness, 6, 6, 'X')).toBe(false);
    expect(pressKey(harness, 'Enter')).toBe(false);
    expect(pasteText(harness, 'pasted')).toBe(false);
    expect(harness.transactions).toHaveLength(0);
    expect(harness.onBlocked).not.toHaveBeenCalled();
  });
});

describe('createSuggestPlugin — blocked custom nodes', () => {
  const blocked = ['code_block', 'image-block', 'table', 'citation', 'math'];

  for (const name of blocked) {
    it(`blocks edits touching a ${name} node and changes nothing`, () => {
      const harness = makeView(() => true);
      const pos = positionOf(harness.view.state.doc, name);
      const before = harness.view.state.doc;

      const handled = typeText(harness, pos, pos + 1, 'x');

      expect(handled).toBe(true);
      expect(harness.onBlocked).toHaveBeenCalledTimes(1);
      expect(harness.onBlocked).toHaveBeenCalledWith({ from: pos, to: pos + 1, node: name });
      expect(harness.view.state.doc).toBe(before);
      expect(harness.transactions).toHaveLength(0);
    });
  }
});
