import { CONTEXT_LENGTH, cpSlice, toCodePoints } from './codepoints';

/** Anchor captured for a text quote, using code-point offsets. */
export interface CapturedAnchor {
  /** Inclusive code-point start offset. */
  start: number;
  /** Exclusive code-point end offset. */
  end: number;
  /** Text at `[start, end)`. */
  exact: string;
  /** Up to 32 code points immediately before `start`. */
  prefix: string;
  /** Up to 32 code points immediately after `end`. */
  suffix: string;
}

/**
 * Capture an anchor for a selection, with surrounding context.
 *
 * @param text - Raw text the offsets refer to.
 * @param start - Inclusive code-point start offset.
 * @param end - Exclusive code-point end offset.
 * @returns Anchor with `exact`, `prefix` and `suffix` clamped to the text edges.
 */
export function captureAnchor(
  text: string,
  start: number,
  end: number,
): CapturedAnchor {
  const length = toCodePoints(text).length;
  const from = Math.max(0, Math.min(start, length));
  const to = Math.max(from, Math.min(end, length));
  const prefixStart = Math.max(0, from - CONTEXT_LENGTH);
  const suffixEnd = Math.min(length, to + CONTEXT_LENGTH);
  return {
    start: from,
    end: to,
    exact: cpSlice(text, from, to),
    prefix: cpSlice(text, prefixStart, from),
    suffix: cpSlice(text, to, suffixEnd),
  };
}
