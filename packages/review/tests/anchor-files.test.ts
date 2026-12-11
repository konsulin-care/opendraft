import { describe, expect, it } from 'vitest';

import { anchorAcrossFiles } from '../src/anchor-files';
import { captureAnchor } from '../src/capture';
import type { ThreadItem } from '../src/session-io';

const AT = '2026-11-27T10:15:00Z';

/**
 * Build a text thread item from a captured anchor in a source file.
 *
 * @param text - Text the anchor was captured against.
 * @param file - Manuscript-relative path of the source file.
 * @param needle - Substring to anchor.
 * @returns A thread item usable by `anchorAcrossFiles`.
 */
function itemIn(text: string, file: string, needle: string): ThreadItem {
  const start = text.indexOf(needle);
  return {
    id: 'budi-7k2f',
    file,
    ...captureAnchor(text, start, start + needle.length),
    comment: 'Look here.',
    at: AT,
  };
}

describe('anchorAcrossFiles', () => {
  it('anchors in the named file when it still exists', () => {
    const intro = 'The sample size was 120 participants in total.';
    const item = itemIn(intro, 'blocks/_intro.qmd', '120');
    const files = new Map([['blocks/_intro.qmd', intro]]);

    const expectedStart = intro.indexOf('120');

    expect(anchorAcrossFiles(item, files)).toEqual({
      status: 'in-place',
      start: expectedStart,
      end: expectedStart + 3,
      file: 'blocks/_intro.qmd',
    });
  });

  it('finds a quote in another block file when the named file is gone', () => {
    const source = 'The sample size was 120 participants in total.';
    const item = itemIn(source, 'blocks/_intro.qmd', '120 participants');
    const methods = 'Methods.\n\nThe sample size was 120 participants in total.';
    const files = new Map<string, string>([
      ['blocks/_methods.qmd', methods],
      ['blocks/_results.qmd', 'Nothing relevant here.'],
    ]);
    const expectedStart = methods.indexOf('120 participants');

    expect(anchorAcrossFiles(item, files)).toEqual({
      status: 'moved',
      start: expectedStart,
      end: expectedStart + '120 participants'.length,
      file: 'blocks/_methods.qmd',
    });
  });
});

describe('anchorAcrossFiles unanchored items', () => {
  it('returns unanchored for block-level and manuscript-level items', () => {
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
    const files = new Map([['blocks/_intro.qmd', 'Intro text.']]);

    expect(anchorAcrossFiles(blockItem, files)).toEqual({
      status: 'unanchored',
    });
    expect(anchorAcrossFiles(manuscriptItem, files)).toEqual({
      status: 'unanchored',
    });
  });
});
