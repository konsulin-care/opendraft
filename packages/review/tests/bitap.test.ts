import { describe, expect, it } from 'vitest';
import { bitapSearch } from '../src/bitap';

describe('bitapSearch', () => {
  it('finds an exact occurrence of the pattern with zero errors', () => {
    const text = 'The quick brown fox jumps';
    expect(bitapSearch(text, 'brown', 0, 0)).toEqual({ index: 10, errors: 0 });
  });

  it('finds a misspelled occurrence only when enough errors are allowed', () => {
    const text = 'We have recieved your letter today';
    expect(bitapSearch(text, 'received', 8, 2)).toEqual({ index: 8, errors: 2 });
    expect(bitapSearch(text, 'received', 8, 0)).toBeNull();
  });

  it('prefers the candidate closest to expectedLoc among equally good matches', () => {
    expect(bitapSearch('alpha beta alpha gamma', 'alpha', 12, 0)).toEqual({
      index: 11,
      errors: 0,
    });
    expect(bitapSearch('recieved x recieved end', 'received', 15, 2)).toEqual({
      index: 11,
      errors: 2,
    });
  });
});
