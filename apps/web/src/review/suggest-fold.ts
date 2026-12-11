/**
 * Word-internal folding of tracked change ranges.
 *
 * `prosemirror-changeset` diffs per character, so replacing one word can
 * freeze into several hunks separated by incidentally matching characters
 * ("nd", "a"). The paint and the flushed suggestion item then disagree with
 * the edit the author made. Folding consecutive hunks whose unchanged base
 * text holds no whitespace restores one change per word.
 */

import type { Node as PmNode } from '@milkdown/kit/prose/model';

/**
 * Separator used when a gap between two hunks spans blocks. It matches
 * `BLOCK_SEPARATOR` in `suggest-track`; a block boundary always contains
 * whitespace and therefore never folds.
 */
const GAP_SEPARATOR = '\n\n';

/** One tracked change, in base-document and current-document positions. */
export interface ChangeRange {
  /** Range start in the base document. */
  fromA: number;
  /** Range end in the base document; equal to `fromA` on a pure insertion. */
  toA: number;
  /** Range start in the current document. */
  fromB: number;
  /** Range end in the current document; equal to `fromB` on a pure deletion. */
  toB: number;
}

/**
 * Whether the unchanged text between two hunks is word-internal.
 *
 * @param gap - Unchanged base text between two tracked changes.
 * @returns True when the gap is empty or holds no whitespace.
 */
export function isWordGap(gap: string): boolean {
  return !/\s/.test(gap);
}

/**
 * Fold tracked change ranges that are separated only by word-internal text.
 *
 * Ranges are read in document order. Two consecutive ranges fold into one
 * range spanning both when the unchanged base text between them is empty or
 * holds no whitespace; a whitespace gap keeps them apart.
 *
 * @param baseDoc - Base document the `A` positions belong to.
 * @param ranges - Tracked change ranges in document order.
 * @returns Folding result, with the input ranges untouched.
 */
export function foldChanges(
  baseDoc: PmNode,
  ranges: readonly ChangeRange[],
): ChangeRange[] {
  const folded: ChangeRange[] = [];
  for (const range of ranges) {
    const last = folded[folded.length - 1];
    const gap = last === undefined
      ? ''
      : baseDoc.textBetween(last.toA, range.fromA, GAP_SEPARATOR);
    if (last === undefined || !isWordGap(gap)) {
      folded.push({ ...range });
      continue;
    }
    folded[folded.length - 1] = {
      fromA: last.fromA,
      toA: range.toA,
      fromB: last.fromB,
      toB: range.toB,
    };
  }
  return folded;
}
