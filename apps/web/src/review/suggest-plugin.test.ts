// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { EditorState } from '@milkdown/kit/prose/state';
import { Schema, Slice } from '@milkdown/kit/prose/model';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';

import { createSuggestPlugin } from './suggest-plugin';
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

/** Create plugin, state and callback spies for one test. */
function setup(
  isSuggesting: SuggestPluginOptions['isSuggesting'],
  doc = buildDoc(),
) {
  const onEdit = vi.fn();
  const onBlocked = vi.fn();
  const plugin = createSuggestPlugin({ isSuggesting, onEdit, onBlocked });
  const state = EditorState.create({ doc, plugins: [plugin] });
  const view = { state, dispatch: vi.fn() } as unknown as EditorView;
  return { plugin, state, view, onEdit, onBlocked };
}

/** Arguments shared by the plugin prop helpers. */
interface PluginCall {
  /** Plugin built by `createSuggestPlugin`. */
  plugin: ReturnType<typeof createSuggestPlugin>;
  /** Editor view handed to the prop handler. */
  view: EditorView;
}

/** Call the plugin's text-input prop. */
function typeText(
  { plugin, view }: PluginCall,
  from: number,
  to: number,
  text: string,
): boolean {
  const handler = plugin.props!.handleTextInput!;
  const deflt = () => view.state.tr;
  return handler.call(plugin, view, from, to, text, deflt) === true;
}

/** Call the plugin's paste prop with plain text on the clipboard. */
function pasteText({ plugin, view }: PluginCall, text: string): boolean {
  const event = {
    clipboardData: { getData: () => text },
  } as unknown as ClipboardEvent;
  const handler = plugin.props!.handlePaste!;
  return handler.call(plugin, view, event, Slice.empty) === true;
}

/** Call the plugin's keydown prop for one key. */
function pressKey({ plugin, view }: PluginCall, key: string): boolean {
  const handler = plugin.props!.handleKeyDown!;
  return handler.call(plugin, view, { key } as KeyboardEvent) === true;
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

describe('createSuggestPlugin — Suggesting mode', () => {
  it('reports one raw edit for typed text and leaves the document unchanged', () => {
    const { plugin, state, view, onEdit } = setup(() => true);
    const before = state.doc;

    const handled = typeText({ plugin, view }, 6, 6, 'X');

    expect(handled).toBe(true);
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledWith({
      from: 6,
      to: 6,
      text: 'X',
      kind: 'insert',
    });
    expect(view.state.doc).toBe(before);
    expect(view.state.doc.textContent).toBe(before.textContent);
  });
});

describe('createSuggestPlugin — Suggesting transactions and paste', () => {
  it('filters document-changing transactions while suggesting', () => {
    const { plugin, state } = setup(true);
    const tr = state.tr.insertText('X', 6, 6);

    expect(plugin.spec.filterTransaction!(tr, state)).toBe(false);
  });

  it('reports plain-text paste as one replacement edit', () => {
    const { plugin, view, onEdit } = setup(true);

    const handled = pasteText({ plugin, view }, 'pasted');

    expect(handled).toBe(true);
    expect(onEdit).toHaveBeenCalledWith({
      from: view.state.selection.from,
      to: view.state.selection.to,
      text: 'pasted',
      kind: 'insert',
    });
  });
});

describe('createSuggestPlugin — Suggesting keys', () => {
  it('reports Enter as a paragraph split and Backspace/Delete as deletions', () => {
    const { plugin, view, onEdit } = setup(true);

    expect(pressKey({ plugin, view }, 'Enter')).toBe(true);
    expect(onEdit).toHaveBeenNthCalledWith(1, {
      from: 1,
      to: 1,
      text: '\n\n',
      kind: 'insert',
    });

    expect(pressKey({ plugin, view }, 'Backspace')).toBe(false);
    expect(pressKey({ plugin, view }, 'Delete')).toBe(true);
    expect(onEdit).toHaveBeenLastCalledWith({
      from: 1,
      to: 2,
      text: '',
      kind: 'delete',
    });
  });
});

describe('createSuggestPlugin — Editing mode', () => {
  it('passes transactions through unchanged and does not report edits', () => {
    const { plugin, state, view, onEdit, onBlocked } = setup(false);
    const tr = state.tr.insertText('X', 6, 6);

    expect(plugin.spec.filterTransaction!(tr, state)).toBe(true);
    expect(typeText({ plugin, view }, 6, 6, 'X')).toBe(false);
    expect(pressKey({ plugin, view }, 'Enter')).toBe(false);
    expect(pasteText({ plugin, view }, 'pasted')).toBe(false);
    expect(onEdit).not.toHaveBeenCalled();
    expect(onBlocked).not.toHaveBeenCalled();
  });
});

describe('createSuggestPlugin — blocked custom nodes', () => {
  const blocked = ['code_block', 'image-block', 'table', 'citation', 'math'];

  for (const name of blocked) {
    it(`blocks edits touching a ${name} node and changes nothing`, () => {
      const { plugin, view, onEdit, onBlocked } = setup(true);
      const pos = positionOf(view.state.doc, name);
      const before = view.state.doc;

      const handled = typeText({ plugin, view }, pos, pos + 1, 'x');

      expect(handled).toBe(true);
      expect(onEdit).not.toHaveBeenCalled();
      expect(onBlocked).toHaveBeenCalledTimes(1);
      expect(onBlocked).toHaveBeenCalledWith({
        from: pos,
        to: pos + 1,
        node: name,
      });
      expect(view.state.doc).toBe(before);
    });
  }
});
