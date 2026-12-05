import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { editorViewCtx } from '@milkdown/kit/core';
import { getMarkdown } from '@milkdown/kit/utils';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import type { Crepe } from '@milkdown/crepe';
import { toCodePoints } from '@opendraft/review';
import { MemoryWorkspace } from '@opendraft/workspace';

import { createCrepeConfig } from '../components/crepe-config';
import { captureEdit } from './suggest-capture';

/** Leading block heading stored in the raw file but not in the body. */
const HEADING = '# Intro {#intro .doco-section}\n';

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

/**
 * Resolve the document marks of the first strong text node.
 *
 * @param doc - Document to search.
 * @returns The text node's marks, as ProseMirror would store them.
 */
function strongMarks(doc: PmNode) {
  let marks: readonly { type: { name: string } }[] | null = null;
  doc.descendants((node) => {
    if (marks === null && node.isText && node.marks.some((m) => m.type.name === 'strong')) {
      marks = node.marks;
      return false;
    }
    return true;
  });
  if (marks === null) throw new Error('No strong text node');
  return [...marks];
}

/** Code-point offset of `needle` in a raw text. */
function cpIndexOf(raw: string, needle: string): number {
  return toCodePoints(raw.slice(0, raw.indexOf(needle))).length;
}

describe('captureEdit', () => {
  it('maps a replaced word to its raw code-point range with exact and replace', async () => {
    const { doc, markdown } = await mountBody('Hello world');
    const rawText = `${HEADING}${markdown}`;
    const node = textNode(doc, 'Hello world');
    const from = node.pos + node.text.indexOf('world');

    const captured = captureEdit({
      doc,
      body: markdown,
      rawText,
      from,
      to: from + 'world'.length,
      text: 'earth',
    });

    expect(captured.start).toBe(cpIndexOf(rawText, 'world'));
    expect(captured.end).toBe(captured.start + 'world'.length);
    expect(captured.exact).toBe('world');
    expect(captured.replace).toBe('earth');
  });

});

describe('captureEdit insertions', () => {
  it('keeps typed markdown characters literal in replace', async () => {
    const { doc, markdown } = await mountBody('Hello');
    const rawText = `${HEADING}${markdown}`;
    const node = textNode(doc, 'Hello');
    const at = node.pos + node.text.length;

    const captured = captureEdit({
      doc,
      body: markdown,
      rawText,
      from: at,
      to: at,
      text: ' a*b* [c]',
    });

    expect(captured.replace).toBe(' a*b* [c]');
    expect(captured.exact).toBe('');
    expect(captured.start).toBe(captured.end);
    expect(captured.start).toBe(cpIndexOf(rawText, 'Hello') + 'Hello'.length);
  });

});

describe('captureEdit stored marks', () => {
  it('lands typed text inside the closing markers when stored marks include strong', async () => {
    const { doc, markdown } = await mountBody('**bold**');
    const rawText = `${HEADING}${markdown}`;
    const node = textNode(doc, 'bold');
    const at = node.pos + node.text.length;
    const beforeClosing = cpIndexOf(rawText, '**bold**') + '**bold'.length;

    const captured = captureEdit({
      doc,
      body: markdown,
      rawText,
      from: at,
      to: at,
      text: 'X',
      storedMarks: strongMarks(doc),
    });

    expect(captured.start).toBe(beforeClosing);
    expect(captured.end).toBe(beforeClosing);
    expect(captured.suffix.startsWith('**')).toBe(true);
  });

});

describe('captureEdit paragraph separators', () => {
  it('inserts a blank-line separator for Enter inside a paragraph', async () => {
    const { doc, markdown } = await mountBody('Hello world');
    const rawText = `${HEADING}${markdown}`;
    const node = textNode(doc, 'Hello world');
    const at = node.pos + 'Hello'.length;

    const captured = captureEdit({
      doc,
      body: markdown,
      rawText,
      from: at,
      to: at,
      text: '\n\n',
    });

    expect(captured.start).toBe(cpIndexOf(rawText, 'Hello') + 'Hello'.length);
    expect(captured.end).toBe(captured.start);
    expect(captured.exact).toBe('');
    expect(captured.replace).toBe('\n\n');
  });

  it('turns Backspace at a paragraph start into a separator deletion', async () => {
    const { doc, markdown } = await mountBody('One\n\nTwo');
    const rawText = `${HEADING}${markdown}`;
    const second = textNode(doc, 'Two');

    const captured = captureEdit({
      doc,
      body: markdown,
      rawText,
      from: second.pos - 1,
      to: second.pos,
      text: '',
    });

    expect(captured.exact).toBe('\n\n');
    expect(captured.replace).toBe('');
    expect(captured.start).toBe(cpIndexOf(rawText, '\n\n'));
    expect(captured.end).toBe(captured.start + 2);
  });
});

describe('captureEdit cross-paragraph selections', () => {
  it('spans the separators for a selection across paragraphs', async () => {
    const { doc, markdown } = await mountBody('One\n\nTwo');
    const rawText = `${HEADING}${markdown}`;
    const first = textNode(doc, 'One');
    const second = textNode(doc, 'Two');
    const start = cpIndexOf(rawText, 'One') + 1;

    const captured = captureEdit({
      doc,
      body: markdown,
      rawText,
      from: first.pos + 1,
      to: second.pos,
      text: '',
    });

    expect(captured.start).toBe(start);
    expect(captured.end).toBe(start + 'ne\n\n'.length);
    expect(captured.exact).toBe('ne\n\n');
    expect(captured.replace).toBe('');
  });
});

describe('captureEdit without stored marks', () => {
  it('lands typed text after the closing markers without strong stored marks', async () => {
    const { doc, markdown } = await mountBody('**bold**');
    const rawText = `${HEADING}${markdown}`;
    const node = textNode(doc, 'bold');
    const at = node.pos + node.text.length;
    const afterClosing = cpIndexOf(rawText, '**bold**') + '**bold**'.length;

    const captured = captureEdit({
      doc,
      body: markdown,
      rawText,
      from: at,
      to: at,
      text: 'X',
      storedMarks: [],
    });

    expect(captured.start).toBe(afterClosing);
    expect(captured.end).toBe(afterClosing);
  });
});
