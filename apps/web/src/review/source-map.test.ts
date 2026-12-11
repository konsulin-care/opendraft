import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { editorViewCtx } from '@milkdown/kit/core';
import { getMarkdown } from '@milkdown/kit/utils';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import type { Crepe } from '@milkdown/crepe';
import { MemoryWorkspace } from '@opendraft/workspace';
import { createCrepeConfig } from '../components/crepe-config';
import { buildSourceMap } from './source-map';

/** IntersectionObserver stub so lazily mounted block editors mount. */
class FakeIntersectionObserver implements IntersectionObserver {
  readonly root: Element | Document | null = null;
  readonly rootMargin = '0px';
  readonly scrollMargin = '0px';
  readonly thresholds: ReadonlyArray<number> = [0];
  private readonly callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
  }

  observe(target: Element): void {
    const entry = { target, isIntersecting: true } as IntersectionObserverEntry;
    queueMicrotask(() => this.callback([entry], this));
  }

  unobserve(): void {}

  disconnect(): void {}

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

/** Mounted editor and the container to tear down. */
interface Mounted {
  crepe: Crepe;
  root: HTMLElement;
}

let mounted: Mounted | null = null;

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
});

afterEach(() => {
  mounted?.crepe.destroy();
  mounted?.root.remove();
  mounted = null;
  vi.unstubAllGlobals();
});

/**
 * Mount Crepe the way a block body mounts and read its document and markdown.
 *
 * @param body - Block body markdown seeded into the editor.
 * @returns The parsed document and its serialized markdown.
 */
async function mountBody(
  body: string,
): Promise<{ doc: PmNode; markdown: string }> {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const crepe = createCrepeConfig({
    root,
    defaultValue: body,
    workspace: new MemoryWorkspace(),
    onStateChangeRef: { current: () => undefined },
  });
  await crepe.create();
  mounted = { crepe, root };
  return crepe.editor.action((ctx) => ({
    doc: ctx.get(editorViewCtx).state.doc,
    markdown: getMarkdown()(ctx),
  }));
}

/**
 * Find the first text node whose text equals the given string.
 *
 * @param doc - Document to search.
 * @param text - Exact text node content.
 * @returns The node's editor position and text.
 */
function textNode(doc: PmNode, text: string): { pos: number; text: string } {
  let found: { pos: number; text: string } | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.isText && node.text === text) {
      found = { pos, text: node.text };
      return false;
    }
    return true;
  });
  if (!found) throw new Error(`No text node: ${text}`);
  return found;
}

describe('buildSourceMap', () => {
  it('maps a selection inside a plain paragraph to markdown offsets', async () => {
    const { doc, markdown } = await mountBody('Hello world');
    const node = textNode(doc, 'Hello world');
    const from = node.pos + node.text.indexOf('world');
    const to = from + 'world'.length;
    const map = buildSourceMap(doc, markdown);

    expect(map.toMarkdown(from)).toBe(markdown.indexOf('world'));
    expect(map.toMarkdown(to)).toBe(markdown.indexOf('world') + 'world'.length);
    expect(map.toDoc(markdown.indexOf('world'))).toBe(from);
  });

  it('skips emphasis markup so a selection inside *italic* maps inside the asterisks', async () => {
    const { doc, markdown } = await mountBody('Some *italic* text');
    const node = textNode(doc, 'italic');
    const from = node.pos;
    const to = from + 'ital'.length;
    const map = buildSourceMap(doc, markdown);
    const start = markdown.indexOf('italic');

    expect(markdown[start - 1]).toBe('*');
    expect(map.toMarkdown(from)).toBe(start);
    expect(map.toMarkdown(to)).toBe(start + 'ital'.length);
    expect(map.toDoc(start)).toBe(from);
  });

  it('maps a markdown offset back to the editor position after an escaped character', async () => {
    const { doc, markdown } = await mountBody('an escaped \\*asterisk');
    const node = textNode(doc, 'an escaped *asterisk');
    const expected = node.pos + node.text.indexOf('asterisk');
    const offset = markdown.indexOf('asterisk');
    const map = buildSourceMap(doc, markdown);

    expect(markdown[offset - 2]).toBe('\\');
    expect(map.toDoc(offset)).toBe(expected);
    expect(map.toMarkdown(expected)).toBe(offset);
  });
});
