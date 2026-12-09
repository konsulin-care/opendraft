import { describe, expect, it } from 'vitest';

import { reviewLinkUrl } from './review-link';

describe('reviewLinkUrl', () => {
  it('composes the compare URL of the default branch against the selected sha', () => {
    expect(
      reviewLinkUrl({
        origin: 'https://example.test',
        owner: 'octocat',
        repo: 'draft',
        sha: '0123456789abcdef0123456789abcdef01234567',
      }),
    ).toBe(
      'https://example.test/octocat/draft/compare/HEAD...0123456789abcdef0123456789abcdef01234567',
    );
  });

  it('drops a trailing slash from the origin and keeps the manuscript query when given', () => {
    expect(
      reviewLinkUrl({
        origin: 'https://example.test/',
        owner: 'octocat',
        repo: 'draft',
        sha: 'abcdef1',
        manuscript: 'paper',
      }),
    ).toBe('https://example.test/octocat/draft/compare/HEAD...abcdef1?manuscript=paper');
  });

  it('accepts the push target as a full owner/repo name', () => {
    expect(
      reviewLinkUrl({
        origin: 'https://example.test',
        repo: 'octocat/draft',
        sha: 'abcdef1',
      }),
    ).toBe('https://example.test/octocat/draft/compare/HEAD...abcdef1');
  });
});
