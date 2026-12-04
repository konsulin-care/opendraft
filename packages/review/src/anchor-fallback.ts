import type { AnchorResult } from './anchor';
import { bitapSearch } from './bitap';
import { toCodePoints } from './codepoints';
import type { ThreadItem } from './session-io';

/** Exact text shorter than this is matched together with its prefix. */
const SHORT_EXACT_LENGTH = 4;

/** Candidate bracket: a prefix occurrence followed by a suffix occurrence. */
interface BracketCandidate {
  /** Inclusive start of the text between prefix and suffix. */
  start: number;
  /** Exclusive end of the text between prefix and suffix. */
  end: number;
}

/**
 * Find every code-point index where `needle` occurs in `haystack`.
 *
 * An empty needle has no occurrences; callers handle the file-edge cases.
 *
 * @param points - Haystack as code points.
 * @param needle - Pattern as code points.
 * @returns Ascending list of matching start indices.
 */
function findOccurrences(points: string[], needle: string[]): number[] {
  if (needle.length === 0 || needle.length > points.length) {
    return [];
  }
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
 * List the exclusive end offsets for a prefix in the current text.
 *
 * @param points - Current text as code points.
 * @param prefix - Prefix text; empty means the file start.
 * @returns Candidate prefix end offsets.
 */
function prefixEnds(points: string[], prefix: string): number[] {
  const needle = toCodePoints(prefix);
  if (needle.length === 0) {
    return [0];
  }
  return findOccurrences(points, needle).map((pos) => pos + needle.length);
}

/**
 * List the inclusive start offsets for a suffix in the current text.
 *
 * @param points - Current text as code points.
 * @param suffix - Suffix text; empty means the file end.
 * @returns Candidate suffix start offsets.
 */
function suffixStarts(points: string[], suffix: string): number[] {
  const needle = toCodePoints(suffix);
  if (needle.length === 0) {
    return [points.length];
  }
  return findOccurrences(points, needle);
}

/**
 * Pick the bracket closest to the item's original start offset.
 *
 * @param candidates - Valid brackets, never empty.
 * @param origin - Original start offset from the thread item.
 * @returns The chosen bracket.
 */
function closestBracket(
  candidates: BracketCandidate[],
  origin: number,
): BracketCandidate {
  let best = candidates[0];
  let bestDistance = Math.abs(best.start - origin);
  let bestGap = best.end - best.start;
  for (const candidate of candidates.slice(1)) {
    const distance = Math.abs(candidate.start - origin);
    const gap = candidate.end - candidate.start;
    if (
      distance < bestDistance ||
      (distance === bestDistance && gap < bestGap)
    ) {
      best = candidate;
      bestDistance = distance;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * Locate a quote with a bounded-edit bitap search near its original start.
 *
 * Short quotes carry too little signal on their own, so their prefix is
 * prepended to the pattern. The returned range covers the quote itself.
 *
 * @param item - Thread item carrying exact text, prefix and start.
 * @param text - Current raw text of the item's file.
 * @param origin - Original start offset used as the expected location.
 * @returns An `outdated` result, or `orphaned` when nothing matches.
 */
function fuzzyAnchor(
  item: ThreadItem,
  text: string,
  origin: number,
): AnchorResult {
  const exact = item.exact ?? '';
  const exactLength = toCodePoints(exact).length;
  if (exactLength === 0) {
    return { status: 'orphaned' };
  }
  const prefix = item.prefix ?? '';
  const prefixLength = toCodePoints(prefix).length;
  const usePrefix = exactLength < SHORT_EXACT_LENGTH && prefixLength > 0;
  const pattern = usePrefix ? prefix + exact : exact;
  const patternLength = toCodePoints(pattern).length;
  const maxErrors = Math.floor(patternLength / 4);
  const match = bitapSearch(text, pattern, origin, maxErrors);
  if (match === null) {
    return { status: 'orphaned' };
  }
  const shift = usePrefix ? prefixLength : 0;
  return {
    status: 'outdated',
    start: match.index + shift,
    end: match.index + patternLength,
  };
}

/**
 * Locate a quote by bracketing it between its prefix and suffix occurrences.
 *
 * The text between the closest valid prefix and suffix pair is what the
 * quote became, so an edited quote is `outdated` over that range. An
 * insertion point (`exact` empty) that is still adjacent to both sides is
 * `moved` to the relocated position. Returns `orphaned` when no pair fits
 * within the allowed gap.
 *
 * @param item - Thread item carrying prefix, suffix, exact and start.
 * @param text - Current raw text of the item's file.
 * @returns Anchor status with code-point offsets when a bracket was found.
 */
export function bracketAnchor(item: ThreadItem, text: string): AnchorResult {
  const points = toCodePoints(text);
  const prefix = item.prefix ?? '';
  const suffix = item.suffix ?? '';
  const exactLength = toCodePoints(item.exact ?? '').length;
  const maxGap = Math.max(4 * exactLength, exactLength + 256);
  const origin = item.start ?? 0;

  const candidates: BracketCandidate[] = [];
  for (const start of prefixEnds(points, prefix)) {
    for (const end of suffixStarts(points, suffix)) {
      if (start <= end && end - start <= maxGap) {
        candidates.push({ start, end });
      }
    }
  }

  if (candidates.length === 0) {
    return fuzzyAnchor(item, text, origin);
  }

  const best = closestBracket(candidates, origin);
  if (exactLength === 0 && best.end === best.start) {
    return { status: 'moved', start: best.start, end: best.end };
  }
  return { status: 'outdated', start: best.start, end: best.end };
}
