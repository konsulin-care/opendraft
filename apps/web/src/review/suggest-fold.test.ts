import { describe, it, expect } from 'vitest';
import { Schema } from '@milkdown/kit/prose/model';

import { foldChanges, isWordGap } from './suggest-fold';
import type { ChangeRange } from './suggest-fold';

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

describe('isWordGap', () => {
  it('treats an empty gap and a whitespace-free gap as word-internal', () => {
    expect(isWordGap('')).toBe(true);
    expect(isWordGap('nd')).toBe(true);
  });

  it('rejects a gap holding whitespace', () => {
    expect(isWordGap(' ')).toBe(false);
    expect(isWordGap('\n\n')).toBe(false);
  });
});

describe('foldChanges', () => {
  it('merges two changes separated only by word-internal base text', () => {
    // "In Indonesia, analysis": "I" at 4..5, the tail "onesi" at 7..12, and
    // the word-internal gap between them is "nd".
    const doc = docWith('In Indonesia, analysis');
    const ranges: ChangeRange[] = [
      { fromA: 4, toA: 5, fromB: 4, toB: 5 },
      { fromA: 7, toA: 12, fromB: 7, toB: 7 },
    ];

    expect(foldChanges(doc, ranges)).toEqual([
      { fromA: 4, toA: 12, fromB: 4, toB: 7 },
    ]);
  });

  it('keeps two changes separated by a whitespace character apart', () => {
    // "one two three": "one" at 1..4 and "two" at 5..8 with a single space.
    const doc = docWith('one two three');
    const ranges: ChangeRange[] = [
      { fromA: 1, toA: 4, fromB: 1, toB: 4 },
      { fromA: 5, toA: 8, fromB: 5, toB: 8 },
    ];

    expect(foldChanges(doc, ranges)).toEqual(ranges);
  });

  it('merges a chain of three changes with word-internal gaps into one range', () => {
    // The reported repro: "Indonesia" replaced by "Andalusia" froze into
    // "I" -> "A", then the deletion "onesi", then the insertion "lusia".
    const doc = docWith('In Indonesia, analysis');
    const ranges: ChangeRange[] = [
      { fromA: 4, toA: 5, fromB: 4, toB: 5 },
      { fromA: 7, toA: 12, fromB: 7, toB: 7 },
      { fromA: 13, toA: 13, fromB: 8, toB: 13 },
    ];

    expect(foldChanges(doc, ranges)).toEqual([
      { fromA: 4, toA: 13, fromB: 4, toB: 13 },
    ]);
  });
});
