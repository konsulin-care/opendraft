import { bracketAnchor } from './anchor-fallback';
import { CONTEXT_LENGTH, toCodePoints } from './codepoints';
import type { ThreadItem } from './session-io';

/** Anchoring outcome for a thread item. */
export type AnchorStatus =
  | 'in-place'
  | 'moved'
  | 'outdated'
  | 'orphaned'
  | 'unanchored';

/** Result of anchoring a thread item against the current text. */
export interface AnchorResult {
  /** Whether the quote is still in place, moved, or lost. */
  status: AnchorStatus;
  /** Inclusive code-point start offset, when the quote was located. */
  start?: number;
  /** Exclusive code-point end offset, when the quote was located. */
  end?: number;
}

/**
 * Number of code points shared by the ends of two strings.
 *
 * @param left - First string.
 * @param right - Second string.
 * @returns Count of matching trailing code points.
 */
function commonSuffixLength(left: string, right: string): number {
  const a = toCodePoints(left);
  const b = toCodePoints(right);
  let count = 0;
  while (
    count < a.length &&
    count < b.length &&
    a[a.length - 1 - count] === b[b.length - 1 - count]
  ) {
    count += 1;
  }
  return count;
}

/**
 * Number of code points shared by the starts of two strings.
 *
 * @param left - First string.
 * @param right - Second string.
 * @returns Count of matching leading code points.
 */
function commonPrefixLength(left: string, right: string): number {
  const a = toCodePoints(left);
  const b = toCodePoints(right);
  let count = 0;
  while (count < a.length && count < b.length && a[count] === b[count]) {
    count += 1;
  }
  return count;
}

/**
 * Slice a code-point array between two offsets.
 *
 * @param points - Source code points.
 * @param start - Inclusive start index.
 * @param end - Exclusive end index.
 * @returns The joined slice, clamped to the array bounds.
 */
function slicePoints(points: string[], start: number, end: number): string {
  const from = Math.max(0, Math.min(start, points.length));
  const to = Math.max(from, Math.min(end, points.length));
  return points.slice(from, to).join('');
}

/**
 * Find every code-point index where `needle` occurs in `haystack`.
 *
 * @param points - Haystack as code points.
 * @param needle - Pattern as code points; must be non-empty.
 * @returns Ascending list of matching start indices.
 */
function findOccurrences(points: string[], needle: string[]): number[] {
  const found: number[] = [];
  const last = points.length - needle.length;
  for (let pos = 0; pos <= last; pos += 1) {
    let matched = true;
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (points[pos + offset] !== needle[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      found.push(pos);
    }
  }
  return found;
}

/**
 * Check whether the item's exact text and 32-code-point context still match.
 *
 * @param item - Thread item with a start offset.
 * @param points - Current file text as code points.
 * @param start - Inclusive start offset.
 * @param end - Exclusive end offset.
 * @returns True when the text and both context windows are unchanged.
 */
function isInPlace(
  item: ThreadItem,
  points: string[],
  start: number,
  end: number,
): boolean {
  const exact = item.exact ?? '';
  const prefix = item.prefix ?? '';
  const suffix = item.suffix ?? '';
  const prefixLength = Math.min(toCodePoints(prefix).length, CONTEXT_LENGTH);
  const suffixLength = Math.min(toCodePoints(suffix).length, CONTEXT_LENGTH);
  return (
    slicePoints(points, start, end) === exact &&
    slicePoints(points, Math.max(0, start - prefixLength), start) === prefix &&
    slicePoints(points, end, end + suffixLength) === suffix
  );
}

/**
 * Score a candidate occurrence by matching context on both sides.
 *
 * @param points - Current file text as code points.
 * @param pos - Candidate start index of the exact text.
 * @param exactLength - Length of the exact text in code points.
 * @param item - Thread item holding the original prefix and suffix.
 * @returns Combined suffix and prefix match lengths.
 */
function scoreOccurrence(
  points: string[],
  pos: number,
  exactLength: number,
  item: ThreadItem,
): number {
  const prefix = item.prefix ?? '';
  const suffix = item.suffix ?? '';
  const prefixLength = toCodePoints(prefix).length;
  const suffixLength = toCodePoints(suffix).length;
  const before = slicePoints(points, Math.max(0, pos - prefixLength), pos);
  const after = slicePoints(
    points,
    pos + exactLength,
    pos + exactLength + suffixLength,
  );
  return commonSuffixLength(prefix, before) + commonPrefixLength(suffix, after);
}

/**
 * Pick the best occurrence of the exact text, breaking ties by distance.
 *
 * @param occurrences - Candidate start indices, never empty.
 * @param points - Current file text as code points.
 * @param exactLength - Length of the exact text in code points.
 * @param item - Thread item holding the original prefix, suffix and start.
 * @returns The winning start index.
 */
function pickOccurrence(
  occurrences: number[],
  points: string[],
  exactLength: number,
  item: ThreadItem,
): number {
  const origin = item.start ?? 0;
  let best = occurrences[0];
  let bestScore = scoreOccurrence(points, best, exactLength, item);
  let bestDistance = Math.abs(best - origin);
  for (const pos of occurrences.slice(1)) {
    const score = scoreOccurrence(points, pos, exactLength, item);
    const distance = Math.abs(pos - origin);
    if (score > bestScore || (score === bestScore && distance < bestDistance)) {
      best = pos;
      bestScore = score;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Anchor a thread item against the current raw text of its file.
 *
 * Block and manuscript level items (no start offset) are `unanchored`.
 * Otherwise: exact in-place match wins first; a unique or best-scored
 * occurrence of the exact text is `moved`; missing text falls back to the
 * prefix/suffix bracket, which is `outdated`, `moved` for a relocated
 * insertion point, or `orphaned` when no bracket fits.
 *
 * @param item - Thread item carrying offsets, exact text and context.
 * @param text - Current raw text of the item's file.
 * @returns Anchor status with code-point offsets when the quote was located.
 */
export function anchorItem(item: ThreadItem, text: string): AnchorResult {
  if (item.start === undefined) {
    return { status: 'unanchored' };
  }
  const points = toCodePoints(text);
  const start = item.start;
  const end = item.end ?? start;
  const exact = item.exact ?? '';

  if (isInPlace(item, points, start, end)) {
    return { status: 'in-place', start, end };
  }

  if (exact !== '') {
    const occurrences = findOccurrences(points, toCodePoints(exact));
    if (occurrences.length > 0) {
      const exactLength = toCodePoints(exact).length;
      const pos = pickOccurrence(occurrences, points, exactLength, item);
      return { status: 'moved', start: pos, end: pos + exactLength };
    }
  }

  return bracketAnchor(item, text);
}
