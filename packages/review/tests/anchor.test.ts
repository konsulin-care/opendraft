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

describe('anchorItem in-place and moved', () => {
  it('returns in-place with the original offsets when the file is unchanged', () => {
    const text = 'The sample size was 120 participants in total.';
    const start = toCodePoints(text).indexOf('1');
    const item = itemAt(text, start, start + 3);

    expect(anchorItem(item, text)).toEqual({
      status: 'in-place',
      start,
      end: start + 3,
    });
  });

  it('returns moved with offsets shifted by a sentence inserted earlier', () => {
    const text = 'The sample size was 120 participants in total.';
    const start = toCodePoints(text).indexOf('1');
    const item = itemAt(text, start, start + 3);

    const inserted = 'An entirely new opening sentence appears here. ';
    const shifted = inserted + text;
    const expectedStart = start + toCodePoints(inserted).length;

    expect(anchorItem(item, shifted)).toEqual({
      status: 'moved',
      start: expectedStart,
      end: expectedStart + 3,
    });
  });

  it('picks the repeated exact whose surrounding text matches prefix and suffix', () => {
    const text = 'alpha, beta, gamma';
    const start = toCodePoints(text).indexOf(',', 7);
    const item = itemAt(text, start, start + 1);

    const updated = 'alpha, delta, gamma';
    const expectedStart = toCodePoints(updated).indexOf(',', 7);
    const result = anchorItem(item, updated);

    expect(result).toEqual({
      status: 'moved',
      start: expectedStart,
      end: expectedStart + 1,
    });
    expect(toCodePoints(updated)[expectedStart]).toBe(',');
  });
});

describe('anchorItem lost and unanchored', () => {
  it('returns orphaned when the exact text is gone', () => {
    const text = 'The sample size was 120 participants.';
    const start = toCodePoints(text).indexOf('1');
    const item = itemAt(text, start, start + 3);

    expect(anchorItem(item, 'Nothing matches anymore.')).toEqual({
      status: 'orphaned',
    });
  });

  it('returns unanchored for block and manuscript level items', () => {
    const blockItem: ThreadItem = {
      id: 'budi-7k2g',
      file: 'blocks/_intro.qmd',
      comment: 'Whole block note.',
      at: AT,
    };
    const manuscriptItem: ThreadItem = {
      id: 'budi-7k2h',
      comment: 'General note.',
      at: AT,
    };

    expect(anchorItem(blockItem, 'anything')).toEqual({
      status: 'unanchored',
    });
    expect(anchorItem(manuscriptItem, 'anything')).toEqual({
      status: 'unanchored',
    });
  });
});
