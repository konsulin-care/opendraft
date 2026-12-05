import { describe, expect, it } from 'vitest';

import { decideReviewRoute, fallbackRoute, reviewBranchName } from './save-route';

/** Fixed clock used by every fixture. */
const NOW = new Date('2026-11-27T10:15:00Z');

describe('decideReviewRoute', () => {
  it('sends a save with text changes to the draft branch', () => {
    expect(decideReviewRoute({ hasTextChanges: true, canPush: true })).toBe('draft-branch');
    expect(decideReviewRoute({ hasTextChanges: true, canPush: false })).toBe('draft-branch');
  });

  it('sends a review-only save to main with push access', () => {
    expect(decideReviewRoute({ hasTextChanges: false, canPush: true })).toBe('main');
  });

  it('sends a review-only save to a fork branch without push access', () => {
    expect(decideReviewRoute({ hasTextChanges: false, canPush: false })).toBe('fork-branch');
  });
});

describe('fallbackRoute', () => {
  it('falls back from a rejected main push to the review branch', () => {
    expect(fallbackRoute('main')).toBe('review-branch');
    expect(fallbackRoute('draft-branch')).toBe('draft-branch');
    expect(fallbackRoute('review-branch')).toBe('review-branch');
    expect(fallbackRoute('fork-branch')).toBe('fork-branch');
  });
});

describe('reviewBranchName', () => {
  it('names the branch after the login and UTC timestamp', () => {
    expect(reviewBranchName('budi', NOW)).toBe('od-budi/review-20261127-101500');
  });

  it('lowercases the login', () => {
    expect(reviewBranchName('Budi', NOW)).toBe('od-budi/review-20261127-101500');
  });
});
