import { describe, expect, it } from 'vitest';
import { toCodePoints } from '@opendraft/review';
import type { Thread } from '@opendraft/review';

import { suggestionRawRanges } from './block-ranges';

/** Block file of the fixture body. */
const FILE = 'blocks/methods.qmd';

/** Raw block file text the fixtures anchor in. */
const RAW = '# Methods {#sec-methods .deo-section}\nBody text.\n';

/** Heading line of the raw text, including its trailing newline. */
const HEADING = '# Methods {#sec-methods .deo-section}\n';

/** Code-point offset of the quoted word inside the raw file. */
const QUOTE_START = toCodePoints(RAW.slice(0, RAW.indexOf('Body'))).length;

/** Code-point length of the heading prefix. */
const HEADING_CP = toCodePoints(HEADING).length;

/** Build a review thread anchored on the fixture word. */
function thread(overrides: Partial<Thread> = {}): Thread {
  return {
    id: 'budi-7k2f',
    author: 'budi',
    kind: 'suggestion',
    file: FILE,
    start: QUOTE_START,
    end: QUOTE_START + 4,
    exact: 'Body',
    replace: 'Revised body',
    base: 'a'.repeat(40),
    at: '2026-11-27T10:00:00Z',
    state: 'open',
    replies: [],
    ...overrides,
  };
}

describe('suggestionRawRanges', () => {
  it('returns the replace text and own=true for the viewer thread', () => {
    const ranges = suggestionRawRanges([thread()], FILE, RAW, 'budi');

    expect(ranges).toHaveLength(1);
    expect(ranges[0]).toMatchObject({
      threadId: 'budi-7k2f',
      start: QUOTE_START - HEADING_CP,
      end: QUOTE_START + 4 - HEADING_CP,
      replace: 'Revised body',
      own: true,
    });
  });

  it('marks another author as not own', () => {
    const ranges = suggestionRawRanges([thread({ author: 'sari' })], FILE, RAW, 'budi');

    expect(ranges).toHaveLength(1);
    expect(ranges[0]?.own).toBe(false);
  });

  it('ignores comment-only threads, resolved suggestions and other files', () => {
    const threads = [
      thread({ id: 'budi-comment', kind: 'comment' }),
      thread({ id: 'budi-resolved', state: 'resolved' }),
      thread({ id: 'budi-other', file: 'blocks/intro.qmd' }),
    ];

    expect(suggestionRawRanges(threads, FILE, RAW, 'budi')).toEqual([]);
  });
});
