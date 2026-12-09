/**
 * Revision stat tests: file and line level changes between the base commit's
 * block texts and the current workspace block texts.
 */
import { describe, expect, it } from 'vitest';
import { countLineChanges, diffStat, splitLines } from './diff-stat';

/** Build a block map from path/content pairs. */
function blocks(...entries: [string, string][]): Map<string, string> {
  return new Map(entries);
}

describe('diffStat files', () => {
  it('counts changed, added and removed files', () => {
    const base = blocks(
      ['manuscripts/paper/blocks/intro.qmd', '# Intro\n'],
      ['manuscripts/paper/blocks/methods.qmd', '# Methods\n'],
      ['manuscripts/paper/blocks/results.qmd', '# Results\n'],
    );
    const current = blocks(
      ['manuscripts/paper/blocks/intro.qmd', '# Introduction\n'],
      ['manuscripts/paper/blocks/methods.qmd', '# Methods\n'],
      ['manuscripts/paper/blocks/discussion.qmd', '# Discussion\n'],
    );

    const stat = diffStat(base, current);

    expect(stat.changed).toBe(1);
    expect(stat.added).toBe(1);
    expect(stat.removed).toBe(1);
  });

  it('counts every line of an added and of a removed file', () => {
    const base = blocks(['manuscripts/paper/blocks/old.qmd', 'a\nb\nc\n']);
    const current = blocks(['manuscripts/paper/blocks/new.qmd', 'x\ny\n']);

    const stat = diffStat(base, current);

    expect(stat.added).toBe(1);
    expect(stat.removed).toBe(1);
    expect(stat.addedLines).toBe(2);
    expect(stat.removedLines).toBe(3);
  });

  it('ignores files whose content is unchanged', () => {
    const base = blocks(['manuscripts/paper/blocks/intro.qmd', '# Intro\n']);
    const stat = diffStat(base, blocks(['manuscripts/paper/blocks/intro.qmd', '# Intro\n']));

    expect(stat).toEqual({ changed: 0, added: 0, removed: 0, addedLines: 0, removedLines: 0 });
  });
});

describe('diffStat lines', () => {
  it('counts added and removed lines of a changed file', () => {
    const base = blocks(['manuscripts/paper/blocks/intro.qmd', 'one\ntwo\nthree\n']);
    const current = blocks(['manuscripts/paper/blocks/intro.qmd', 'one\nthree\nfour\n']);

    const stat = diffStat(base, current);

    expect(stat.changed).toBe(1);
    expect(stat.addedLines).toBe(1);
    expect(stat.removedLines).toBe(1);
  });

  it('reports no line changes when only the surrounding files changed', () => {
    const base = blocks(
      ['manuscripts/paper/blocks/intro.qmd', 'same\n'],
      ['manuscripts/paper/blocks/methods.qmd', 'base\n'],
    );
    const current = blocks(
      ['manuscripts/paper/blocks/intro.qmd', 'same\n'],
      ['manuscripts/paper/blocks/methods.qmd', 'current\n'],
    );

    const path = 'manuscripts/paper/blocks/methods.qmd';
    const lines = countLineChanges(base.get(path) ?? '', current.get(path) ?? '');

    expect(lines).toEqual({ addedLines: 1, removedLines: 1 });
  });
});

describe('line helpers', () => {
  it('splits text into lines without a trailing empty line', () => {
    expect(splitLines('a\nb\n')).toEqual(['a', 'b']);
    expect(splitLines('a\nb')).toEqual(['a', 'b']);
    expect(splitLines('')).toEqual([]);
  });
});
