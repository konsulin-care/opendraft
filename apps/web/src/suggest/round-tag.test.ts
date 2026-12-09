import { describe, expect, it } from 'vitest';

import { roundTag, roundTagMessage } from './round-tag';

describe('roundTag', () => {
  it('derives v0.1.0 when the repository has no version tag', () => {
    expect(roundTag({ tags: [], roundIndex: 1 })).toBe('v0.1.0');
    expect(roundTag({ tags: ['nightly', 'v1.0.0-rc.1'], roundIndex: 4 })).toBe('v0.1.0');
  });

  it('bumps the minor version of the highest tag for the first round on a branch', () => {
    expect(roundTag({ tags: ['v1.2.3'], roundIndex: 1 })).toBe('v1.3.0');
    expect(roundTag({ tags: ['v1.2.3', 'v2.0.4', 'v2.0.1'], roundIndex: 1 })).toBe('v2.1.0');
  });

  it('bumps the patch version for a later round on the same branch', () => {
    expect(roundTag({ tags: ['v1.3.0'], roundIndex: 2 })).toBe('v1.3.1');
    expect(roundTag({ tags: ['v1.3.0', 'v1.3.1'], roundIndex: 3 })).toBe('v1.3.2');
  });

  it('never derives a major bump even from the first round of a branch', () => {
    expect(roundTag({ tags: ['v9.9.9'], roundIndex: 1 })).toBe('v9.10.0');
    expect(roundTag({ tags: ['v9.9.9'], roundIndex: 2 })).toBe('v9.9.10');
  });
});

describe('roundTagMessage', () => {
  it('builds the annotated tag message from round, manuscript and short sha', () => {
    expect(
      roundTagMessage({
        roundIndex: 2,
        manuscriptId: 'paper',
        sha: '0123456789abcdef0123456789abcdef01234567',
      }),
    ).toBe('Round 2 revision · paper · 0123456');
  });
});
