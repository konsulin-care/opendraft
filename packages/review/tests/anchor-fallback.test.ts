import { describe, expect, it } from 'vitest';

import { anchorItem } from '../src/anchor';
import { captureAnchor } from '../src/capture';
import { toCodePoints } from '../src/codepoints';
import type { ThreadItem } from '../src/session-io';

const AT = '2026-11-27T10:15:00Z';

/**
 * Build a text thread item from a captured anchor.
 *
 * @param text - Text the anchor was captured against.
 * @param start - Inclusive code-point start offset.
 * @param end - Exclusive code-point end offset.
 * @returns A thread item usable by `anchorItem`.
 */
function itemAt(text: string, start: number, end: number): ThreadItem {
  return {
    id: 'budi-7k2f',
    file: 'blocks/_intro.qmd',
    ...captureAnchor(text, start, end),
    comment: 'Look here.',
    at: AT,
  };
}

/**
 * Find the code-point index of the first occurrence of a substring.
 *
 * @param text - Text to search.
 * @param needle - Substring to locate.
 * @returns Inclusive code-point index, or -1.
 */
function cpIndex(text: string, needle: string): number {
  return text.indexOf(needle);
}

describe('anchorItem bracket fallback', () => {
  it('returns outdated over the edited words between prefix and suffix', () => {
    const text = 'The sample size was 120 participants in total.';
    const start = cpIndex(text, '120');
    const item = itemAt(text, start, start + 3);

    const updated = 'The sample size was 140 participants in total.';
    const editedStart = cpIndex(updated, '140');
    const editedEnd = editedStart + 3;

    expect(anchorItem(item, updated)).toEqual({
      status: 'outdated',
      start: editedStart,
      end: editedEnd,
    });
  });

  it('relocates an insertion point after text was inserted earlier', () => {
    const text = 'Alpha beta gamma delta.';
    const start = cpIndex(text, 'gamma');
    const item = itemAt(text, start, start);

    const inserted = 'Opening sentence. ';
    const updated = inserted + text;
    const shift = toCodePoints(inserted).length;
    const expected = cpIndex(updated, 'gamma');

    expect(anchorItem(item, updated)).toEqual({
      status: 'moved',
      start: expected,
      end: expected,
    });
    expect(expected).toBe(start + shift);
  });
});

describe('anchorItem fuzzy fallback', () => {
  it('returns outdated via fuzzy search when the quote and its context were lightly edited', () => {
    const text = 'The sample size was 120 participants in total.';
    const start = cpIndex(text, '120');
    const item = itemAt(text, start, start + 16);

    const updated = 'Our sample study had 129 participants overall.';
    const expectedStart = cpIndex(updated, '129 participants');

    expect(anchorItem(item, updated)).toEqual({
      status: 'outdated',
      start: expectedStart,
      end: expectedStart + 16,
    });
  });

  it('returns outdated via a prefix-assisted fuzzy search for a short quote', () => {
    const text = 'The sample size was 120 participants in total.';
    const start = cpIndex(text, '120');
    const item = itemAt(text, start, start + 3);

    const updated = 'The sample size war 12O participants in sum.';
    const expectedStart = cpIndex(updated, '12O');

    expect(anchorItem(item, updated)).toEqual({
      status: 'outdated',
      start: expectedStart,
      end: expectedStart + 3,
    });
  });

  it('returns orphaned when neither exact nor prefix/suffix can be found', () => {
    const text = 'The sample size was 120 participants in total.';
    const start = cpIndex(text, '120');
    const item = itemAt(text, start, start + 3);

    expect(anchorItem(item, 'Nothing matches anymore.')).toEqual({
      status: 'orphaned',
    });
  });
});
