import { toCodePoints } from './codepoints';

/** Maximum pattern length supported by the bitap bit masks. */
export const BITAP_MAX_PATTERN = 32;

/** A located fuzzy match for a pattern. */
export interface BitapMatch {
  /** Inclusive code-point offset of the match in the searched text. */
  index: number;
  /** Number of edits (substitutions, insertions, deletions) in the match. */
  errors: number;
}

/**
 * Build the per-character bit mask used by the Sellers bitap scan.
 *
 * @param pattern - Pattern as code points, at most 32 entries.
 * @returns Map from character to its pattern bit mask.
 */
function buildMasks(pattern: string[]): Map<string, number> {
  const masks = new Map<string, number>();
  for (let i = 0; i < pattern.length; i += 1) {
    const bit = 1 << i;
    masks.set(pattern[i], (masks.get(pattern[i]) ?? 0) | bit);
  }
  return masks;
}

/**
 * Run one Sellers bitap pass allowing at most `maxErrors` edits.
 *
 * @param text - Text as code points.
 * @param masks - Character masks from {@link buildMasks}.
 * @param patternLength - Length of the pattern in code points.
 * @param maxErrors - Number of edits tolerated in this pass.
 * @returns Inclusive code-point indices where the pattern matched.
 */
function scanWithErrors(
  text: string[],
  masks: Map<string, number>,
  patternLength: number,
  maxErrors: number,
): number[] {
  const found: number[] = [];
  const accept = 1 << (patternLength - 1);
  const rows = new Array<number>(maxErrors + 1).fill(0);
  for (let position = 0; position < text.length; position += 1) {
    const charMask = masks.get(text[position]) ?? 0;
    for (let edits = maxErrors; edits >= 0; edits -= 1) {
      const previous = edits > 0 ? rows[edits - 1] : 0;
      rows[edits] =
        (((rows[edits] << 1) | 1) & charMask) |
        (previous << 1) |
        previous;
    }
    if ((rows[maxErrors] & accept) !== 0) {
      found.push(Math.max(0, position - patternLength + 1));
    }
  }
  return found;
}

/**
 * Pick the match whose start is closest to the expected location.
 *
 * @param indices - Candidate start offsets in ascending order.
 * @param expectedLoc - Preferred start offset.
 * @returns The closest candidate, or null when there is none.
 */
function closestTo(indices: number[], expectedLoc: number): number | null {
  let best: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const index of indices) {
    const distance = Math.abs(index - expectedLoc);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Locate `pattern` in `text` permitting a bounded number of edits.
 *
 * Candidates are scored first by edit count, then by distance to
 * `expectedLoc`. Patterns longer than 32 code points use their first 32
 * code points. Offsets are Unicode code points, matching the anchoring
 * model.
 *
 * @param text - Text to search.
 * @param pattern - Pattern to look for.
 * @param expectedLoc - Preferred code-point start offset.
 * @param maxErrors - Maximum edits allowed, clamped to the pattern length.
 * @returns The best match, or null when nothing lies within the budget.
 */
export function bitapSearch(
  text: string,
  pattern: string,
  expectedLoc: number,
  maxErrors: number,
): BitapMatch | null {
  const patternPoints = toCodePoints(pattern).slice(0, BITAP_MAX_PATTERN);
  if (patternPoints.length === 0) {
    return null;
  }
  const textPoints = toCodePoints(text);
  if (textPoints.length < patternPoints.length) {
    return null;
  }
  const masks = buildMasks(patternPoints);
  const limit = Math.max(0, Math.min(maxErrors, patternPoints.length));
  for (let errors = 0; errors <= limit; errors += 1) {
    const indices = scanWithErrors(textPoints, masks, patternPoints.length, errors);
    const index = closestTo(indices, expectedLoc);
    if (index !== null) {
      return { index, errors };
    }
  }
  return null;
}
