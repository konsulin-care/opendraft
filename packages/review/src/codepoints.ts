/** Maximum number of code points captured on each side of an anchor. */
export const CONTEXT_LENGTH = 32;

/**
 * Split text into Unicode code points.
 *
 * @param text - Text to split.
 * @returns Array of single code-point strings.
 */
export function toCodePoints(text: string): string[] {
  return Array.from(text);
}

/**
 * Slice text by code-point offsets.
 *
 * @param text - Source text.
 * @param start - Inclusive code-point start offset.
 * @param end - Exclusive code-point end offset.
 * @returns The extracted text, clamped to the available range.
 */
export function cpSlice(text: string, start: number, end: number): string {
  return toCodePoints(text).slice(start, end).join('');
}

/**
 * Convert a UTF-16 index into a code-point index.
 *
 * @param text - Source text.
 * @param index - UTF-16 index, clamped to `[0, text.length]`.
 * @returns Number of code points before the given UTF-16 index.
 */
export function utf16ToCp(text: string, index: number): number {
  const clamped = Math.max(0, Math.min(index, text.length));
  let result = 0;
  for (let i = 0; i < clamped; i += 1) {
    const code = text.charCodeAt(i);
    const isTrailingSurrogate = code >= 0xdc00 && code <= 0xdfff;
    const previous = i > 0 ? text.charCodeAt(i - 1) : 0;
    const isPair = isTrailingSurrogate && previous >= 0xd800 && previous <= 0xdbff;
    if (!isPair) {
      result += 1;
    }
  }
  return result;
}

/**
 * Convert a code-point index into a UTF-16 index.
 *
 * @param text - Source text.
 * @param cp - Code-point index, clamped to the number of code points.
 * @returns UTF-16 index of the given code point.
 */
export function cpToUtf16(text: string, cp: number): number {
  const points = toCodePoints(text);
  const clamped = Math.max(0, Math.min(cp, points.length));
  let utf16 = 0;
  for (let i = 0; i < clamped; i += 1) {
    utf16 += points[i].length;
  }
  return utf16;
}
