/**
 * Pandoc heading attribute parser tests: id, ordered classes, the
 * unnumbered flag and the text range of the trailing block.
 */
import { describe, expect, it } from 'vitest';
import {
  headingId,
  headingTitle,
  parseHeadingAttributes,
  slugHeadingTitle,
} from './heading-attributes';

describe('parseHeadingAttributes', () => {
  it('reads the id, ordered classes and range of a trailing block', () => {
    const text = 'Results {#sec-results .doco-results .wide}';
    expect(parseHeadingAttributes(text)).toEqual({
      id: 'sec-results',
      classes: ['doco-results', 'wide'],
      unnumbered: false,
      text: '{#sec-results .doco-results .wide}',
      from: 8,
      to: text.length,
    });
  });

  it('marks {-} as unnumbered and leaves the class list empty', () => {
    expect(parseHeadingAttributes('Appendix {-}')).toEqual({
      id: null,
      classes: [],
      unnumbered: true,
      text: '{-}',
      from: 9,
      to: 12,
    });
  });

  it('accepts an empty block', () => {
    expect(parseHeadingAttributes('Notes {}')).toEqual({
      id: null,
      classes: [],
      unnumbered: false,
      text: '{}',
      from: 6,
      to: 8,
    });
  });

  it('returns null when the heading has no trailing block', () => {
    expect(parseHeadingAttributes('Plain heading')).toBeNull();
    expect(parseHeadingAttributes('A literal {brace} inside prose')).toBeNull();
  });

  it('rejects a block with tokens that are not Pandoc attributes', () => {
    expect(parseHeadingAttributes('Notes {not-an-attribute}')).toBeNull();
  });
});

describe('heading helpers', () => {
  it('strips the trailing block to get the title', () => {
    expect(headingTitle('Results {#sec-results .wide}')).toBe('Results');
  });

  it('slugs the stripped title when the block has no id', () => {
    expect(slugHeadingTitle('Results and Discussion')).toBe('results-and-discussion');
    expect(headingId('Results {.wide}')).toBe('results');
  });

  it('prefers the block id over the slug', () => {
    expect(headingId('Results {#sec-results .wide}')).toBe('sec-results');
  });
});
