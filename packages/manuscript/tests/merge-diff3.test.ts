import { describe, expect, it } from 'vitest';
import { diff3 } from '../src/merge/diff3';
import type { Diff3Segment } from '../src/merge/diff3';
import { diff3 as diff3FromIndex } from '../src/index';

function cleanTokens(segments: Diff3Segment<string>[]): string[][] {
  return segments
    .filter((s): s is { kind: 'clean'; tokens: string[] } => s.kind === 'clean')
    .map((s) => s.tokens);
}

describe('diff3', () => {
  it('merges non-overlapping changes from remote and local into one clean token sequence', () => {
    const base = ['a', 'b', 'c', 'd', 'e'];
    const remote = ['a', 'B', 'c', 'd', 'e'];
    const local = ['a', 'b', 'c', 'd', 'E'];
    const segments = diff3(base, remote, local);

    expect(segments.every((s) => s.kind === 'clean')).toBe(true);
    const tokens = segments.flatMap((s) => (s.kind === 'clean' ? s.tokens : []));
    expect(tokens).toEqual(['a', 'B', 'c', 'd', 'E']);
  });

  it('treats an identical change on both sides as clean', () => {
    const base = ['a', 'b', 'c', 'd'];
    const remote = ['a', 'x', 'y', 'c', 'd'];
    const local = ['a', 'x', 'y', 'c', 'd'];
    const segments = diff3(base, remote, local);

    expect(segments.every((s) => s.kind === 'clean')).toBe(true);
    const tokens = segments.flatMap((s) => (s.kind === 'clean' ? s.tokens : []));
    expect(tokens).toEqual(['a', 'x', 'y', 'c', 'd']);
  });

  it('returns a conflict segment holding the base, remote and local tokens when both sides change the same region differently', () => {
    const base = ['a', 'b', 'c'];
    const remote = ['a', 'r', 'c'];
    const local = ['a', 'l', 'c'];
    const segments = diff3(base, remote, local);

    expect(segments).toEqual([
      { kind: 'clean', tokens: ['a'] },
      { kind: 'conflict', base: ['b'], remote: ['r'], local: ['l'] },
      { kind: 'clean', tokens: ['c'] },
    ]);
  });

  it('is exported from the package index', () => {
    expect(diff3FromIndex).toBe(diff3);
    const segments = diff3FromIndex(['a'], ['a'], ['a']);
    expect(cleanTokens(segments)).toEqual([['a']]);
  });

  it('honours a custom equality predicate', () => {
    const base = [{ v: 'a' }, { v: 'b' }];
    const remote = [{ v: 'A' }, { v: 'b' }];
    const local = [{ v: 'a' }, { v: 'b' }];
    const segments = diff3(base, remote, local, (x, y) => x.v.toLowerCase() === y.v.toLowerCase());
    expect(segments).toEqual([{ kind: 'clean', tokens: base }]);
  });
});
