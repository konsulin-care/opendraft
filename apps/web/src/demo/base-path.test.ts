/**
 * Demo URL helpers: the parser, the app-path translation and the
 * scenario-relative navigation prefix.
 */
import { describe, expect, it } from 'vitest';
import type { AppLocationWindow } from './base-path';
import { appPathname, isDemoPath, parseDemoPath, withAppBase } from './base-path';

/** Window stub exposing only a pathname. */
function at(pathname: string): AppLocationWindow {
  return { location: { pathname } };
}

describe('parseDemoPath', () => {
  it('parses the index with and without a trailing slash', () => {
    expect(parseDemoPath('/@demo')).toEqual({ kind: 'index' });
    expect(parseDemoPath('/@demo/')).toEqual({ kind: 'index' });
  });

  it('parses a scenario and its inner path', () => {
    expect(parseDemoPath('/@demo/reader-public')).toEqual({
      kind: 'scenario',
      scenarioId: 'reader-public',
      base: '/@demo/reader-public',
      innerPath: '/',
    });
    expect(parseDemoPath('/@demo/reader-public/')).toEqual({
      kind: 'scenario',
      scenarioId: 'reader-public',
      base: '/@demo/reader-public',
      innerPath: '/',
    });
    expect(parseDemoPath('/@demo/reader-public/demo-lab/repo/blob/main/README.md')).toEqual({
      kind: 'scenario',
      scenarioId: 'reader-public',
      base: '/@demo/reader-public',
      innerPath: '/demo-lab/repo/blob/main/README.md',
    });
  });

  it('accepts lower-case alphanumeric and hyphenated ids', () => {
    expect(parseDemoPath('/@demo/merge-head-moved/x')).toMatchObject({
      kind: 'scenario',
      scenarioId: 'merge-head-moved',
    });
    expect(parseDemoPath('/@demo/v2/x')).toMatchObject({ kind: 'scenario', scenarioId: 'v2' });
  });

  it('rejects everything that is not a demo path or has an invalid id', () => {
    expect(parseDemoPath('/')).toBeNull();
    expect(parseDemoPath('/reader/demo-lab/repo')).toBeNull();
    expect(parseDemoPath('/@demofoo')).toBeNull();
    expect(parseDemoPath('/@demo/Reader-Public')).toBeNull();
    expect(parseDemoPath('/@demo/reader_public')).toBeNull();
    expect(parseDemoPath('/@demo//inner')).toBeNull();
    expect(parseDemoPath('/@demo/reader public/x')).toBeNull();
  });
});

describe('isDemoPath', () => {
  it('accepts the demo index and everything below it', () => {
    expect(isDemoPath('/@demo')).toBe(true);
    expect(isDemoPath('/@demo/reader-public/x')).toBe(true);
    expect(isDemoPath('/')).toBe(false);
    expect(isDemoPath('/@demofoo')).toBe(false);
  });
});

describe('appPathname', () => {
  it('returns the inner path inside a scenario', () => {
    expect(appPathname(at('/@demo/reader-public'))).toBe('/');
    expect(appPathname(at('/@demo/reader-public/demo-lab/repo'))).toBe('/demo-lab/repo');
  });

  it('returns the plain pathname elsewhere', () => {
    expect(appPathname(at('/'))).toBe('/');
    expect(appPathname(at('/@demo'))).toBe('/@demo');
    expect(appPathname(at('/reader/demo-lab/repo'))).toBe('/reader/demo-lab/repo');
  });
});

describe('withAppBase', () => {
  it('prefixes the scenario base exactly once', () => {
    const win = at('/@demo/reader-public/demo-lab/repo');
    expect(withAppBase('/', win)).toBe('/@demo/reader-public/');
    expect(withAppBase('/demo-lab/repo', win)).toBe('/@demo/reader-public/demo-lab/repo');
    expect(withAppBase('demo-lab/repo', win)).toBe('/@demo/reader-public/demo-lab/repo');
    expect(withAppBase('/@demo/reader-public/demo-lab/repo', win)).toBe(
      '/@demo/reader-public/demo-lab/repo',
    );
    expect(withAppBase('/@demo/reader-public', win)).toBe('/@demo/reader-public');
  });

  it('leaves a path already in the demo namespace unchanged', () => {
    const win = at('/@demo/reader-public/demo-lab/repo');
    expect(withAppBase('/@demo', win)).toBe('/@demo');
  });

  it('leaves paths unchanged outside a scenario', () => {
    expect(withAppBase('/demo-lab/repo', at('/'))).toBe('/demo-lab/repo');
    expect(withAppBase('/demo-lab/repo', at('/@demo'))).toBe('/demo-lab/repo');
  });
});
