import { describe, expect, it } from 'vitest';
import {
  isValidRef,
  parseCompareSpec,
  parsePullNumber,
  readerCompareHref,
  readerPullHref,
} from './route-refs';

describe('isValidRef', () => {
  it('accepts full shas, HEAD and branch or tag names', () => {
    expect(isValidRef('a'.repeat(40))).toBe(true);
    expect(isValidRef('HEAD')).toBe(true);
    expect(isValidRef('v1.2.0')).toBe(true);
    expect(isValidRef('od-budi/review-x')).toBe(true);
  });

  it('rejects short hex shas and git-forbidden sequences', () => {
    expect(isValidRef('1330cda')).toBe(false);
    expect(isValidRef('a..b')).toBe(false);
    expect(isValidRef('x~1')).toBe(false);
    expect(isValidRef('x^')).toBe(false);
    expect(isValidRef('a:b')).toBe(false);
    expect(isValidRef('a?b')).toBe(false);
    expect(isValidRef('a*b')).toBe(false);
    expect(isValidRef('a[b')).toBe(false);
    expect(isValidRef('a\\b')).toBe(false);
    expect(isValidRef('a b')).toBe(false);
    expect(isValidRef('a@{1}')).toBe(false);
    expect(isValidRef('main/')).toBe(false);
    expect(isValidRef('main.')).toBe(false);
    expect(isValidRef('main.lock')).toBe(false);
    expect(isValidRef('')).toBe(false);
  });
});

describe('parseCompareSpec', () => {
  it('splits on the first triple dot', () => {
    expect(parseCompareSpec('v1.2.0...od-budi/review-x')).toEqual({
      base: 'v1.2.0',
      head: 'od-budi/review-x',
    });
    expect(parseCompareSpec('v1.2.0...HEAD')).toEqual({ base: 'v1.2.0', head: 'HEAD' });
  });

  it('keeps a single ref as the base', () => {
    expect(parseCompareSpec('v1.2.0')).toEqual({ base: 'v1.2.0' });
  });

  it('returns null for invalid refs', () => {
    expect(parseCompareSpec('1330cda')).toBeNull();
    expect(parseCompareSpec('a..b')).toBeNull();
    expect(parseCompareSpec('x~1')).toBeNull();
    expect(parseCompareSpec('v1.2.0...')).toBeNull();
    expect(parseCompareSpec('')).toBeNull();
  });
});

describe('parsePullNumber', () => {
  it('accepts positive integers only', () => {
    expect(parsePullNumber('12')).toBe(12);
    expect(parsePullNumber('0')).toBeUndefined();
    expect(parsePullNumber('abc')).toBeUndefined();
    expect(parsePullNumber('')).toBeUndefined();
  });
});

describe('readerCompareHref', () => {
  it('builds a compare URL with base, head and manuscript', () => {
    expect(readerCompareHref({ owner: 'o', repo: 'r', manuscript: 'paper' }, 'v1.2.0', 'main')).toBe(
      '/o/r/compare/v1.2.0...main?manuscript=paper',
    );
  });

  it('omits the head when comparing against the default branch', () => {
    expect(readerCompareHref({ owner: 'o', repo: 'r' }, 'v1.2.0')).toBe('/o/r/compare/v1.2.0');
  });
});

describe('readerPullHref', () => {
  it('builds a pull URL with the manuscript query', () => {
    expect(readerPullHref('o', 'r', 12, 'paper')).toBe('/o/r/pull/12?manuscript=paper');
    expect(readerPullHref('o', 'r', 12)).toBe('/o/r/pull/12');
  });
});
