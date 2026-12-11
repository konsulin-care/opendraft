import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { editorViewCtx } from '@milkdown/kit/core';
import { getMarkdown } from '@milkdown/kit/utils';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import type { Crepe } from '@milkdown/crepe';
import { toCodePoints } from '@opendraft/review';
import { MemoryWorkspace } from '@opendraft/workspace';

import { createCrepeConfig } from '../components/crepe-config';
import { captureEdit } from './suggest-capture';
import { planSuggestionFlush } from './suggest-flush';
import type { CoalesceItem } from './suggest-coalesce';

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

/** Mount Crepe the way a block body mounts and read its document and markdown. */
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

/** Find the first text node whose text equals the given string. */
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

/** Code-point offset of `needle` in a raw text. */
function cpIndexOf(raw: string, needle: string): number {
  return toCodePoints(raw.slice(0, raw.indexOf(needle))).length;
}

describe('planSuggestionFlush insertions', () => {
  it('turns a tracked insertion into an add op at the raw insertion offset', async () => {
    const { doc, markdown } = await mountBody('Hello');
    const rawText = `${HEADING}${markdown}`;
    const node = textNode(doc, 'Hello');
    const at = node.pos + node.text.length;

    const ops = planSuggestionFlush({
      baseDoc: doc,
      body: markdown,
      rawText,
      file: 'b.md',
      changes: [{ fromA: at, toA: at, insertedText: '*x*' }],
      ownItems: [],
    });

    expect(ops).toHaveLength(1);
    const op = ops[0]!;
    if (op.kind !== 'add') throw new Error(`Expected add, got ${op.kind}`);
    const expectedStart = cpIndexOf(rawText, 'Hello') + 'Hello'.length;
    expect(op.input.start).toBe(expectedStart);
    expect(op.input.end).toBe(expectedStart);
    expect(op.input.exact).toBe('');
    expect(op.input.replace).toBe('*x*');
  });
});

describe('planSuggestionFlush replacements', () => {
  it('captures the base raw text of a replaced range with context', async () => {
    const { doc, markdown } = await mountBody('Hello world again');
    const rawText = `${HEADING}${markdown}`;
    const node = textNode(doc, 'Hello world again');
    const fromA = node.pos + node.text.indexOf('world');

    const ops = planSuggestionFlush({
      baseDoc: doc,
      body: markdown,
      rawText,
      file: 'b.md',
      changes: [{ fromA, toA: fromA + 'world'.length, insertedText: 'earth' }],
      ownItems: [],
    });

    const op = ops[0]!;
    if (op.kind !== 'add') throw new Error(`Expected add, got ${op.kind}`);
    const expectedStart = cpIndexOf(rawText, 'world');
    expect(op.input.start).toBe(expectedStart);
    expect(op.input.end).toBe(expectedStart + 'world'.length);
    expect(op.input.exact).toBe('world');
    expect(op.input.replace).toBe('earth');
    expect(op.input.prefix?.endsWith('Hello ')).toBe(true);
    expect(op.input.suffix?.startsWith(' again')).toBe(true);
  });
});

/** Fixture for the reconciliation test. */
interface ReconcileFixture {
  doc: PmNode;
  markdown: string;
  rawText: string;
  fromA: number;
  toA: number;
  insertAt: number;
  changed: CoalesceItem;
  orphan: CoalesceItem;
}

/** Mount a body and build the own items used by the reconciliation test. */
async function reconcileFixture(): Promise<ReconcileFixture> {
  const { doc, markdown } = await mountBody('one two three');
  const rawText = `${HEADING}${markdown}`;
  const node = textNode(doc, 'one two three');
  const fromA = node.pos + node.text.indexOf('two');
  const toA = fromA + 'two'.length;
  const anchor = captureEdit({
    doc,
    body: markdown,
    rawText,
    from: fromA,
    to: toA,
    text: 'TWO',
    storedMarks: null,
  });
  const changed: CoalesceItem = { id: 'me-a', file: 'b.md', ...anchor };
  const orphan: CoalesceItem = {
    id: 'me-c',
    file: 'b.md',
    start: 900,
    end: 903,
    exact: 'zzz',
    replace: '',
  };
  return {
    doc,
    markdown,
    rawText,
    fromA,
    toA,
    insertAt: node.pos + node.text.length,
    changed,
    orphan,
  };
}

describe('planSuggestionFlush reconciliation', () => {
  it('patches changed items, adds new changes and removes orphan items', async () => {
    const fixture = await reconcileFixture();
    const { doc, markdown, rawText, fromA, toA, insertAt } = fixture;

    const ops = planSuggestionFlush({
      baseDoc: doc,
      body: markdown,
      rawText,
      file: 'b.md',
      changes: [
        { fromA, toA, insertedText: '2' },
        { fromA: insertAt, toA: insertAt, insertedText: '!' },
      ],
      ownItems: [fixture.changed, fixture.orphan],
    });

    const update = ops.find((op) => op.kind === 'update');
    expect(update).toEqual({
      kind: 'update',
      id: 'me-a',
      patch: { replace: '2' },
    });

    const added = ops.find((op) => op.kind === 'add');
    if (added?.kind !== 'add') throw new Error('Expected an add op');
    expect(added.input.replace).toBe('!');
    expect(added.input.start).toBe(added.input.end);

    expect(ops).toContainEqual({ kind: 'remove', id: 'me-c' });
    expect(ops).toHaveLength(3);
  });
});

/** Mount "one two three" and return its document, markdown and raw text. */
async function oneTwoThree(): Promise<{ doc: PmNode; markdown: string; rawText: string }> {
  const { doc, markdown } = await mountBody('one two three');
  return { doc, markdown, rawText: `${HEADING}${markdown}` };
}

describe('planSuggestionFlush contiguous edits', () => {
  it('flushes abutting changes as one op spanning the whole edit', async () => {
    const { doc, markdown, rawText } = await oneTwoThree();
    const at = textNode(doc, 'one two three').pos + 'one '.length;
    const start = cpIndexOf(rawText, 'two');
    const changes = [
      { fromA: at, toA: at + 3, insertedText: 'TWO' },
      { fromA: at + 3, toA: at + 4, insertedText: '' },
      { fromA: at + 4, toA: at + 4, insertedText: '!' },
    ];

    const ops = planSuggestionFlush({ baseDoc: doc, body: markdown, rawText, file: 'b.md', ownItems: [], changes });

    expect(ops).toHaveLength(1);
    const op = ops[0]!;
    if (op.kind !== 'add') throw new Error(`Expected an add op, got ${op.kind}`);
    expect(op.input).toMatchObject({ start, end: start + 4, replace: 'TWO!' });
  });

  it('patches an abutting own suggestion instead of adding a second item', async () => {
    const { doc, markdown, rawText } = await oneTwoThree();
    const at = textNode(doc, 'one two three').pos + 'one '.length;
    const anchor = captureEdit({ doc, body: markdown, rawText, from: at, to: at + 3, text: 'TWO', storedMarks: null });
    const own: CoalesceItem = { id: 'me-b', file: 'b.md', ...anchor };
    const changes = [
      { fromA: at, toA: at + 3, insertedText: 'TW' },
      { fromA: at + 3, toA: at + 3, insertedText: 'O!' },
    ];

    const ops = planSuggestionFlush({ baseDoc: doc, body: markdown, rawText, file: 'b.md', ownItems: [own], changes });

    expect(ops).toEqual([{ kind: 'update', id: 'me-b', patch: { replace: 'TWO!' } }]);
  });

  it('keeps changes separated by untouched text as two add ops', async () => {
    const { doc, markdown, rawText } = await oneTwoThree();
    const node = textNode(doc, 'one two three');
    const far = node.pos + node.text.indexOf('three');
    const changes = [
      { fromA: node.pos, toA: node.pos + 3, insertedText: 'ONE' },
      { fromA: far, toA: far + 5, insertedText: 'THREE' },
    ];

    const ops = planSuggestionFlush({ baseDoc: doc, body: markdown, rawText, file: 'b.md', ownItems: [], changes });

    expect(ops.map((op) => (op.kind === 'add' ? op.input.replace : op.kind))).toEqual(['ONE', 'THREE']);
  });
});
