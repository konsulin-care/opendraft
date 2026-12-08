import { describe, expect, it } from 'vitest';
import {
  parseReaderRoute,
  readerManuscript,
  readerReview,
  readerSince,
  readerSinceHref,
} from './route';

describe('parseReaderRoute', () => {
  it('parses a bare owner/repo path with no ref', () => {
    expect(parseReaderRoute('/konsulin-care/citizen-science')).toEqual({
      owner: 'konsulin-care',
      repo: 'citizen-science',
    });
  });

  it('parses a ref that contains slashes', () => {
    expect(parseReaderRoute('/o/r/tree/feature/x')).toEqual({
      owner: 'o',
      repo: 'r',
      ref: 'feature/x',
    });
  });

  it('returns null for reserved, file-like, incomplete and other shapes', () => {
    expect(parseReaderRoute('/')).toBeNull();
    expect(parseReaderRoute('/o')).toBeNull();
    expect(parseReaderRoute('/@api/health')).toBeNull();
    expect(parseReaderRoute('/favicon.ico')).toBeNull();
    expect(parseReaderRoute('/o/r/blob/main/x')).toBeNull();
  });

  it('accepts a trailing slash after the repo', () => {
    expect(parseReaderRoute('/o/r/')).toEqual({ owner: 'o', repo: 'r' });
  });

  it('strips a trailing .git from the repo', () => {
    expect(parseReaderRoute('/o/r.git')).toEqual({ owner: 'o', repo: 'r' });
  });

  it('decodes each path segment', () => {
    expect(parseReaderRoute('/o/r/tree/feature%2Fx')).toEqual({
      owner: 'o',
      repo: 'r',
      ref: 'feature/x',
    });
  });
});

describe('parseReaderRoute manuscript query', () => {
  it('parses a manuscript query alongside owner, repo and the tree ref', () => {
    expect(parseReaderRoute('/o/r/tree/feature/x', '?manuscript=alpha')).toEqual({
      owner: 'o',
      repo: 'r',
      ref: 'feature/x',
      manuscript: 'alpha',
    });
    expect(parseReaderRoute('/o/r', '?intent=edit&manuscript=beta%20one')).toEqual({
      owner: 'o',
      repo: 'r',
      manuscript: 'beta one',
    });
  });

  it('omits the manuscript when the query string has none', () => {
    expect(parseReaderRoute('/o/r/tree/main', '?intent=edit')).toEqual({
      owner: 'o',
      repo: 'r',
      ref: 'main',
    });
  });
});

describe('parseReaderRoute review query', () => {
  it('parses the proposal number alongside the head sha', () => {
    expect(parseReaderRoute('/o/r/tree/<sha>', '?review=7')).toEqual({
      owner: 'o',
      repo: 'r',
      ref: '<sha>',
      review: 7,
    });
    expect(parseReaderRoute('/o/r/tree/abc123', '?review=7')).toEqual({
      owner: 'o',
      repo: 'r',
      ref: 'abc123',
      review: 7,
    });
  });

  it('leaves the review undefined when the query has none', () => {
    expect(parseReaderRoute('/o/r', '?review=')).toEqual({ owner: 'o', repo: 'r' });
    expect(parseReaderRoute('/o/r', '?review=abc')).toEqual({ owner: 'o', repo: 'r' });
    expect(parseReaderRoute('/o/r/tree/main')).toEqual({
      owner: 'o',
      repo: 'r',
      ref: 'main',
    });
  });

  it('keeps the manuscript query when the review is present', () => {
    expect(parseReaderRoute('/o/r', '?review=12&manuscript=alpha')).toEqual({
      owner: 'o',
      repo: 'r',
      manuscript: 'alpha',
      review: 12,
    });
  });
});

describe('parseReaderRoute since query', () => {
  it('parses a 40-hex base sha into the route', () => {
    const sha = 'a'.repeat(40);
    expect(parseReaderRoute('/o/r', `?since=${sha}`)).toEqual({
      owner: 'o',
      repo: 'r',
      since: sha,
    });
    expect(parseReaderRoute('/o/r/tree/main', `?since=${sha}&manuscript=alpha`)).toEqual({
      owner: 'o',
      repo: 'r',
      ref: 'main',
      manuscript: 'alpha',
      since: sha,
    });
  });

  it('ignores a malformed since value', () => {
    expect(parseReaderRoute('/o/r', '?since=abc')).toEqual({ owner: 'o', repo: 'r' });
    expect(parseReaderRoute('/o/r', `?since=${'g'.repeat(40)}`)).toEqual({ owner: 'o', repo: 'r' });
    expect(parseReaderRoute('/o/r', '?since=')).toEqual({ owner: 'o', repo: 'r' });
  });
});

describe('readerSinceHref', () => {
  it('builds a reader URL carrying the manuscript and since parameters', () => {
    const sha = 'c'.repeat(40);
    expect(readerSinceHref({ owner: 'o', repo: 'r', manuscript: 'alpha' }, sha)).toBe(
      `/o/r?manuscript=alpha&since=${sha}`,
    );
  });

  it('keeps and encodes the tree ref without a manuscript', () => {
    const sha = 'd'.repeat(40);
    expect(readerSinceHref({ owner: 'o', repo: 'r', ref: 'feature/x' }, sha)).toBe(
      `/o/r/tree/feature%2Fx?since=${sha}`,
    );
  });

  it('round-trips through parseReaderRoute', () => {
    const sha = 'e'.repeat(40);
    const href = readerSinceHref(
      { owner: 'o', repo: 'r', ref: 'main', manuscript: 'beta one' },
      sha,
    );
    const url = new URL(href, 'https://example.test');
    expect(parseReaderRoute(url.pathname, url.search)).toEqual({
      owner: 'o',
      repo: 'r',
      ref: 'main',
      manuscript: 'beta one',
      since: sha,
    });
  });
});

describe('readerReview', () => {
  it('reads a proposal number from a search string', () => {
    expect(readerReview('?review=7')).toBe(7);
    expect(readerReview('review=42&intent=edit')).toBe(42);
    expect(readerReview('?review=')).toBeUndefined();
    expect(readerReview('?review=abc')).toBeUndefined();
    expect(readerReview('?manuscript=alpha')).toBeUndefined();
    expect(readerReview('')).toBeUndefined();
  });
});

describe('readerSince', () => {
  it('reads a 40-hex sha from a search string', () => {
    const sha = 'b'.repeat(40);
    expect(readerSince(`?since=${sha}`)).toBe(sha);
    expect(readerSince(`since=${sha}&intent=edit`)).toBe(sha);
    expect(readerSince('?since=xyz')).toBeUndefined();
    expect(readerSince(`?since=${'A'.repeat(40)}`)).toBeUndefined();
    expect(readerSince('?review=7')).toBeUndefined();
    expect(readerSince('')).toBeUndefined();
  });
});

describe('parseReaderRoute compare and pull routes', () => {
  it('parses compare base and head refs', () => {
    expect(parseReaderRoute('/o/r/compare/v1.2.0...od-budi/review-x')).toEqual({
      owner: 'o',
      repo: 'r',
      compare: { base: 'v1.2.0', head: 'od-budi/review-x' },
    });
    expect(parseReaderRoute('/o/r/compare/v1.2.0...HEAD')).toEqual({
      owner: 'o',
      repo: 'r',
      compare: { base: 'v1.2.0', head: 'HEAD' },
    });
    expect(parseReaderRoute('/o/r/compare/v1.2.0')).toEqual({
      owner: 'o',
      repo: 'r',
      compare: { base: 'v1.2.0' },
    });
  });

  it('rejects invalid compare refs', () => {
    expect(parseReaderRoute('/o/r/compare/1330cda')).toBeNull();
    expect(parseReaderRoute('/o/r/compare/a..b')).toBeNull();
    expect(parseReaderRoute('/o/r/compare/x~1')).toBeNull();
  });

  it('parses a pull request number', () => {
    expect(parseReaderRoute('/o/r/pull/12')).toEqual({ owner: 'o', repo: 'r', pull: 12 });
    expect(parseReaderRoute('/o/r/pull/0')).toBeNull();
    expect(parseReaderRoute('/o/r/pull/abc')).toBeNull();
  });

  it('keeps the manuscript query on compare and pull routes', () => {
    expect(parseReaderRoute('/o/r/compare/v1.2.0...main', '?manuscript=paper')).toEqual({
      owner: 'o',
      repo: 'r',
      compare: { base: 'v1.2.0', head: 'main' },
      manuscript: 'paper',
    });
    expect(parseReaderRoute('/o/r/pull/12', '?manuscript=paper')).toEqual({
      owner: 'o',
      repo: 'r',
      pull: 12,
      manuscript: 'paper',
    });
  });
});

describe('readerManuscript', () => {
  it('reads the manuscript id from a search string', () => {
    expect(readerManuscript('?manuscript=alpha&intent=edit')).toBe('alpha');
    expect(readerManuscript('manuscript=beta')).toBe('beta');
    expect(readerManuscript('?manuscript=')).toBeUndefined();
    expect(readerManuscript('?intent=edit')).toBeUndefined();
    expect(readerManuscript('')).toBeUndefined();
  });
});
