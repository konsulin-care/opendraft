/**
 * thread-summary tests: insertion, deletion and replacement summaries, the
 * 40-code-point truncation of quoted parts, and comment text passthrough.
 */
import { describe, expect, it } from 'vitest';

import { ELLIPSIS, SUMMARY_LIMIT, summarizeThread, truncate } from './thread-summary';
import type { SummaryThread } from './thread-summary';

/** Build a summary thread with defaults for the fields a test does not set. */
function thread(spec: Partial<SummaryThread> = {}): SummaryThread {
  return { kind: spec.kind ?? 'comment', ...spec };
}

/** A string of `count` distinct-ish code points long enough to truncate. */
function longText(count: number): string {
  return 'x'.repeat(count);
}

describe('summarizeThread suggestions', () => {
  it('summarizes an insertion with an empty exact', () => {
    expect(summarizeThread(thread({ kind: 'suggestion', exact: '', replace: 'new' }))).toBe(
      'Insert "new"',
    );
  });

  it('summarizes a deletion with an empty replace', () => {
    expect(summarizeThread(thread({ kind: 'suggestion', exact: 'old', replace: '' }))).toBe(
      'Delete "old"',
    );
  });

  it('summarizes a replacement', () => {
    expect(summarizeThread(thread({ kind: 'suggestion', exact: 'old', replace: 'new' }))).toBe(
      'Replace "old" → "new"',
    );
  });

  it('truncates each quoted part to 40 code points plus an ellipsis', () => {
    const exact = longText(SUMMARY_LIMIT + 5);
    const replace = longText(SUMMARY_LIMIT + 9);
    const summary = summarizeThread(thread({ kind: 'suggestion', exact, replace }));
    const kept = (text: string): string => `${Array.from(text).slice(0, SUMMARY_LIMIT).join('')}${ELLIPSIS}`;
    expect(summary).toBe(`Replace "${kept(exact)}" → "${kept(replace)}"`);
  });

  it('counts code points rather than UTF-16 units', () => {
    const text = '😀'.repeat(SUMMARY_LIMIT + 1);
    const summary = summarizeThread(thread({ kind: 'suggestion', exact: '', replace: text }));
    expect(summary).toBe(`Insert "${'😀'.repeat(SUMMARY_LIMIT)}${ELLIPSIS}"`);
  });
});

describe('summarizeThread comments', () => {
  it('returns the comment text', () => {
    expect(summarizeThread(thread({ kind: 'comment', comment: 'Please tighten this.' }))).toBe(
      'Please tighten this.',
    );
  });
});

describe('truncate', () => {
  it('keeps short text unchanged and shortens long text', () => {
    expect(truncate('short')).toBe('short');
    expect(truncate(longText(SUMMARY_LIMIT + 1))).toBe(
      `${longText(SUMMARY_LIMIT)}${ELLIPSIS}`,
    );
  });
});
