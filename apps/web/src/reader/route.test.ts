import { describe, expect, it } from 'vitest';
import * as route from './route';
import { parseReaderRoute, readerManuscript } from './route';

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

describe('parseReaderRoute removed since and review query', () => {
  it('ignores ?since= and ?review= query parameters', () => {
    const sha = 'a'.repeat(40);
    expect(parseReaderRoute('/o/r', `?since=${sha}`)).toEqual({ owner: 'o', repo: 'r' });
    expect(parseReaderRoute('/o/r', '?review=7')).toEqual({ owner: 'o', repo: 'r' });
    expect(parseReaderRoute('/o/r/tree/main', `?review=7&since=${sha}&manuscript=alpha`)).toEqual({
      owner: 'o',
      repo: 'r',
      ref: 'main',
      manuscript: 'alpha',
    });
  });

  it('no longer exports readerSince, readerReview or readerSinceHref', () => {
    expect('readerSince' in route).toBe(false);
    expect('readerReview' in route).toBe(false);
    expect('readerSinceHref' in route).toBe(false);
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
