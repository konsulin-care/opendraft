import { describe, expect, it } from 'vitest';

import { captureAnchor } from '../src/capture';
import {
  cpSlice,
  cpToUtf16,
  toCodePoints,
  utf16ToCp,
} from '../src/codepoints';

describe('captureAnchor', () => {
  it('captures exact text with prefix and suffix', () => {
    const text = 'the sample size was 120 participants in total';
    const start = text.indexOf('120');
    const anchor = captureAnchor(text, start, start + 3);
    expect(anchor).toEqual({
      start,
      end: start + 3,
      exact: '120',
      prefix: 'the sample size was ',
      suffix: ' participants in total',
    });
  });

  it('clamps prefix and suffix to 32 code points and to file edges', () => {
    const head = 'a'.repeat(50);
    const tail = 'b'.repeat(50);
    const text = `${head}X${tail}`;

    const anchor = captureAnchor(text, 50, 51);
    expect(anchor.prefix).toBe('a'.repeat(32));
    expect(anchor.suffix).toBe('b'.repeat(32));

    const atStart = captureAnchor(text, 0, 1);
    expect(atStart.prefix).toBe('');
    expect(atStart.exact).toBe('a');

    const atEnd = captureAnchor(text, 101, 101);
    expect(atEnd.suffix).toBe('');
    expect(atEnd.exact).toBe('');
  });

  it('counts an emoji as one code point', () => {
    const text = 'x😀y selected';
    const start = toCodePoints(text).indexOf('y');
    const anchor = captureAnchor(
      text,
      start,
      start + toCodePoints('y selected').length,
    );
    expect(anchor.start).toBe(2);
    expect(anchor.exact).toBe('y selected');
    expect(anchor.prefix).toBe('x😀');
  });
});

describe('codepoint helpers', () => {
  it('slices by code points', () => {
    const text = 'x😀y';
    expect(cpSlice(text, 1, 2)).toBe('😀');
    expect(cpSlice(text, 2, 3)).toBe('y');
  });

  it('converts between UTF-16 and code-point indices', () => {
    const text = 'x😀y';
    expect(utf16ToCp(text, 3)).toBe(2);
    expect(utf16ToCp(text, 1)).toBe(1);
    expect(cpToUtf16(text, 2)).toBe(3);
    expect(cpToUtf16(text, 3)).toBe(4);
  });
});
