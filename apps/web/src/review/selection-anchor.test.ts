import { describe, expect, it } from 'vitest';
import { anchorFromCanonical, rawToCanonical } from './selection-anchor';

/** Canonical serializer output for two list items. */
const CANONICAL = '- Alpha\n- Beta\n';
/** Raw file text using spaced-out asterisk bullets. */
const RAW = '*   Alpha\n*   Beta\n';
/** Start of `Beta` in the canonical markdown. */
const CANONICAL_START = CANONICAL.indexOf('Beta');
/** Start of `Beta` in the raw markdown. */
const RAW_START = RAW.indexOf('Beta');

describe('anchorFromCanonical', () => {
  it('keeps identical offsets when the raw file equals the canonical markdown', () => {
    const text = 'Hello world';
    const anchor = anchorFromCanonical({
      canonical: text,
      raw: text,
      start: 6,
      end: 11,
    });

    expect(anchor).toEqual({
      start: 6,
      end: 11,
      exact: 'world',
      prefix: 'Hello ',
      suffix: '',
    });
  });

  it('relocates offsets into a non-canonical raw file and takes exact from the raw text', () => {
    const anchor = anchorFromCanonical({
      canonical: CANONICAL,
      raw: RAW,
      start: CANONICAL_START,
      end: CANONICAL_START + 'Beta'.length,
    });

    expect(anchor).toEqual({
      start: RAW_START,
      end: RAW_START + 'Beta'.length,
      exact: 'Beta',
      prefix: '*   Alpha\n*   ',
      suffix: '\n',
    });
  });

  it('returns null when the selection is not present in the raw file', () => {
    const anchor = anchorFromCanonical({
      canonical: 'Hello world',
      raw: 'Completely different',
      start: 6,
      end: 11,
    });

    expect(anchor).toBeNull();
  });
});

describe('rawToCanonical', () => {
  it('maps a raw anchored range back to canonical offsets', () => {
    const anchor = rawToCanonical({
      raw: RAW,
      canonical: CANONICAL,
      item: { start: RAW_START, end: RAW_START + 'Beta'.length },
    });

    expect(anchor).toEqual({
      start: CANONICAL_START,
      end: CANONICAL_START + 'Beta'.length,
      exact: 'Beta',
      prefix: '- Alpha\n- ',
      suffix: '\n',
    });
  });
});
