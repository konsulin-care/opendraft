import { describe, expect, it } from 'vitest';
import { mergeText, resolveText } from '../src/merge/text-merge';
import type { ConflictHunk, MergedText, Resolution } from '../src/merge/types';
import {
  mergeText as mergeTextFromIndex,
  resolveText as resolveTextFromIndex,
} from '../src/index';

const BASE = [
  '# Draft',
  '',
  'First paragraph.',
  '',
  'Second paragraph.',
  '',
  'Third paragraph.',
  '',
].join('\n');

function conflictIds(merged: MergedText): string[] {
  return merged.segments.flatMap((s) => (s.kind === 'conflict' ? [s.hunk.id] : []));
}

function cleanText(merged: MergedText): string {
  return merged.segments.flatMap((s) => (s.kind === 'clean' ? [s.text] : [])).join('');
}

function hunks(merged: MergedText): ConflictHunk[] {
  return merged.segments.flatMap((s) => (s.kind === 'conflict' ? [s.hunk] : []));
}

describe('mergeText clean segments', () => {
  it('merges changes to different paragraphs into a single clean segment', async () => {
    const remote = BASE.replace('First paragraph.', 'First paragraph, edited upstream.');
    const local = BASE.replace(
      'Third paragraph.',
      'Third paragraph, edited locally.\n\nAn extra local paragraph.',
    );

    const merged = await mergeText('manuscripts/paper.md', BASE, remote, local);

    expect(hunks(merged)).toHaveLength(0);
    expect(cleanText(merged)).toBe(
      BASE.replace('First paragraph.', 'First paragraph, edited upstream.').replace(
        'Third paragraph.',
        'Third paragraph, edited locally.\n\nAn extra local paragraph.',
      ),
    );
  });
});

describe('mergeText clean origins', () => {
  it('copies diff3 origins onto clean segments', async () => {
    const remote = BASE.replace('First paragraph.', 'First paragraph, edited upstream.');
    const local = BASE.replace('Third paragraph.', 'Third paragraph, edited locally.');

    const merged = await mergeText('manuscripts/paper.md', BASE, remote, local);
    const segments = merged.segments.filter((s) => s.kind === 'clean');

    expect(segments.some((s) => s.origin === 'base')).toBe(true);
    expect(segments.some((s) => s.origin === 'remote')).toBe(true);
    expect(segments.some((s) => s.origin === 'local')).toBe(true);
    expect(segments.every((s) => s.origin !== undefined)).toBe(true);
  });

  it('tags identical both-side changes origin both', async () => {
    const changed = BASE.replace('Second paragraph.', 'Second paragraph, edited.');

    const merged = await mergeText('manuscripts/paper.md', BASE, changed, changed);
    const segments = merged.segments.filter((s) => s.kind === 'clean');

    expect(segments.some((s) => s.origin === 'both')).toBe(true);
  });
});

describe('mergeText conflicts', () => {
  it('yields one hunk when the same paragraph changes differently on both sides', async () => {
    const remote = BASE.replace('Second paragraph.', 'Second paragraph from remote.');
    const local = BASE.replace('Second paragraph.', 'Second paragraph from local.');

    const merged = await mergeText('manuscripts/paper.md', BASE, remote, local);
    const found = hunks(merged);

    expect(found).toHaveLength(1);
    expect(found[0].path).toBe('manuscripts/paper.md');
    expect(found[0].base).toBe('Second paragraph.\n\n');
    expect(found[0].remote).toBe('Second paragraph from remote.\n\n');
    expect(found[0].local).toBe('Second paragraph from local.\n\n');
    expect(found[0].id).toMatch(/^[0-9a-f]{64}$/);
  });

  it('gives identical inputs an identical hunk id', async () => {
    const remote = BASE.replace('Second paragraph.', 'Remote text.');
    const local = BASE.replace('Second paragraph.', 'Local text.');

    const first = await mergeText('manuscripts/paper.md', BASE, remote, local);
    const second = await mergeText('manuscripts/paper.md', BASE, remote, local);

    expect(conflictIds(first)).toHaveLength(1);
    expect(conflictIds(first)).toEqual(conflictIds(second));
  });

  it('is exported from the package index', () => {
    expect(mergeTextFromIndex).toBe(mergeText);
    expect(resolveTextFromIndex).toBe(resolveText);
  });
});

describe('resolveText', () => {
  async function hunkFixture(): Promise<{ merged: MergedText; id: string }> {
    const remote = BASE.replace('Second paragraph.', 'Remote text.');
    const local = BASE.replace('Second paragraph.', 'Local text.');
    const merged = await mergeText('manuscripts/paper.md', BASE, remote, local);
    const segment = merged.segments.find((s) => s.kind === 'conflict');
    if (segment === undefined || segment.kind !== 'conflict') {
      throw new Error('expected a conflict hunk');
    }
    return { merged, id: segment.hunk.id };
  }

  it('returns null while a hunk is undecided', async () => {
    const { merged } = await hunkFixture();
    expect(resolveText(merged, {})).toBeNull();
  });

  it('applies local and remote resolutions', async () => {
    const { merged, id } = await hunkFixture();
    const local: Resolution = { kind: 'local' };
    const remote: Resolution = { kind: 'remote' };

    expect(resolveText(merged, { [id]: local })).toBe(
      BASE.replace('Second paragraph.', 'Local text.'),
    );
    expect(resolveText(merged, { [id]: remote })).toBe(
      BASE.replace('Second paragraph.', 'Remote text.'),
    );
  });

  it('applies a combined resolution', async () => {
    const { merged, id } = await hunkFixture();
    const combined: Resolution = { kind: 'combined', text: 'Merged text.\n\n' };

    expect(resolveText(merged, { [id]: combined })).toBe(
      BASE.replace('Second paragraph.\n\n', 'Merged text.\n\n'),
    );
  });
});
