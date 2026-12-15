import { describe, expect, it } from 'vitest';
import { mergeTree, resolveTree } from '../src/merge/tree-merge';
import type { ConflictHunk, TreeMerge } from '../src/merge/types';
import type { Resolution } from '../src/merge/types';
import {
  mergeTree as mergeTreeFromIndex,
  resolveTree as resolveTreeFromIndex,
} from '../src/index';

type Tree = Map<string, string>;

function tree(entries: Record<string, string>): Tree {
  return new Map(Object.entries(entries));
}

function hunks(merge: TreeMerge): ConflictHunk[] {
  return merge.files.flatMap((file) =>
    file.segments.flatMap((segment) => (segment.kind === 'conflict' ? [segment.hunk] : [])),
  );
}

function cleanText(merge: TreeMerge, path: string): string | undefined {
  const file = merge.files.find((candidate) => candidate.path === path);
  if (file === undefined) return undefined;
  return file.segments.flatMap((s) => (s.kind === 'clean' ? [s.text] : [])).join('');
}

async function mergeEditedFile(): Promise<TreeMerge> {
  const base = tree({
    'manuscripts/kept.md': 'Ancestor paragraph.\n',
    'manuscripts/removed.md': 'Remote says drop this.\n',
    'opendraft.yml': 'title: Draft\n',
  });
  const remote = tree({
    'manuscripts/kept.md': 'Ancestor paragraph.\n',
    'manuscripts/added.md': 'Added upstream.\n',
    'opendraft.yml': 'title: Draft\n',
  });
  const local = tree({
    'manuscripts/kept.md': 'Ancestor paragraph, edited locally.\n',
    'manuscripts/removed.md': 'Remote says drop this.\n',
    'opendraft.yml': 'title: Draft\n',
  });
  return mergeTree({ base, remote, local });
}

describe('mergeTree single-sided changes', () => {
  it('takes the only changed side for added, edited and deleted files', async () => {
    const merge = await mergeEditedFile();

    expect(hunks(merge)).toHaveLength(0);
    expect(merge.deleted).toEqual(['manuscripts/removed.md']);
    expect(cleanText(merge, 'manuscripts/added.md')).toBe('Added upstream.\n');
    expect(cleanText(merge, 'manuscripts/kept.md')).toBe(
      'Ancestor paragraph, edited locally.\n',
    );
    expect(merge.files.map((file) => file.path)).toEqual([
      'manuscripts/added.md',
      'manuscripts/kept.md',
      'opendraft.yml',
    ]);
  });
});

describe('mergeTree delete-vs-edit', () => {
  it('yields a whole-file hunk with a null side when one side deletes an edited file', async () => {
    const path = 'manuscripts/paper.md';
    const base = tree({ [path]: 'Original text.\n' });
    const remote = tree({});
    const local = tree({ [path]: 'Edited text.\n' });

    const merge = await mergeTree({ base, remote, local });
    const found = hunks(merge);

    expect(found).toHaveLength(1);
    expect(found[0].path).toBe(path);
    expect(found[0].base).toBe('Original text.\n');
    expect(found[0].local).toBe('Edited text.\n');
    expect(found[0].remote).toBeNull();
    expect(merge.deleted).toEqual([]);
  });

  it('yields a whole-file hunk with a null local side when the local side deletes', async () => {
    const path = 'manuscripts/paper.md';
    const base = tree({ [path]: 'Original text.\n' });
    const remote = tree({ [path]: 'Edited upstream.\n' });
    const local = tree({});

    const merge = await mergeTree({ base, remote, local });
    const found = hunks(merge);

    expect(found).toHaveLength(1);
    expect(found[0].local).toBeNull();
    expect(found[0].remote).toBe('Edited upstream.\n');
  });
});

describe('mergeTree per-type routing', () => {
  it('routes yml, bib and text files to their per-unit merges', async () => {
    const base = tree({
      'opendraft.yml': 'title: Draft\nauthor: Ada\n',
      'manuscripts/refs.bib': '@article{a, title={A}}\n@article{b, title={B}}\n',
      'manuscripts/paper.md': 'First paragraph.\n\nSecond paragraph.\n',
    });
    const remote = tree({
      'opendraft.yml': 'title: Draft, upstream\nauthor: Ada\n',
      'manuscripts/refs.bib': '@article{a, title={A}}\n@article{b, title={B upstream}}\n',
      'manuscripts/paper.md': 'First paragraph, upstream.\n\nSecond paragraph.\n',
    });
    const local = tree({
      'opendraft.yml': 'title: Draft\nauthor: Ada, local\n',
      'manuscripts/refs.bib': '@article{a, title={A local}}\n@article{b, title={B}}\n',
      'manuscripts/paper.md': 'First paragraph.\n\nSecond paragraph, local.\n',
    });

    const merge = await mergeTree({ base, remote, local });

    expect(hunks(merge)).toHaveLength(0);
    expect(cleanText(merge, 'manuscripts/paper.md')).toBe(
      'First paragraph, upstream.\n\nSecond paragraph, local.\n',
    );
    expect(cleanText(merge, 'manuscripts/refs.bib')).toContain('title={A local}');
    expect(cleanText(merge, 'manuscripts/refs.bib')).toContain('title={B upstream}');
    expect(cleanText(merge, 'opendraft.yml')).toContain('title: Draft, upstream');
    expect(cleanText(merge, 'opendraft.yml')).toContain('author: Ada, local');
  });
});

describe('resolveTree with decisions', () => {
  it('returns the complete path-to-content map when every hunk is decided', async () => {
    const path = 'manuscripts/paper.md';
    const base = tree({ [path]: 'Original.\n', 'manuscripts/gone.md': 'Gone.\n' });
    const remote = tree({ [path]: 'Remote text.\n' });
    const local = tree({ [path]: 'Local text.\n', 'manuscripts/gone.md': 'Gone.\n' });

    const merge = await mergeTree({ base, remote, local });
    const found = hunks(merge);
    expect(found).toHaveLength(1);

    const decisions: Record<string, Resolution> = { [found[0].id]: { kind: 'local' } };
    const resolved = resolveTree(merge, decisions);

    expect(resolved).not.toBeNull();
    expect(resolved?.get(path)).toBe('Local text.\n');
    expect(resolved?.get('manuscripts/gone.md')).toBeNull();
    expect(resolved?.size).toBe(2);
  });
});

describe('resolveTree pending and combined', () => {
  it('returns null while any hunk is undecided', async () => {
    const path = 'manuscripts/paper.md';
    const base = tree({ [path]: 'Original.\n' });
    const remote = tree({ [path]: 'Remote text.\n' });
    const local = tree({ [path]: 'Local text.\n' });

    const merge = await mergeTree({ base, remote, local });

    expect(resolveTree(merge, {})).toBeNull();
  });

  it('resolves combined decisions and keeps clean files intact', async () => {
    const path = 'manuscripts/paper.md';
    const base = tree({ [path]: 'Original.\n', 'manuscripts/other.md': 'Untouched.\n' });
    const remote = tree({ [path]: 'Remote text.\n', 'manuscripts/other.md': 'Untouched.\n' });
    const local = tree({ [path]: 'Local text.\n', 'manuscripts/other.md': 'Untouched.\n' });

    const merge = await mergeTree({ base, remote, local });
    const found = hunks(merge);

    const resolved = resolveTree(merge, {
      [found[0].id]: { kind: 'combined', text: 'Remote text.\n\nLocal text.\n' },
    });

    expect(resolved?.get(path)).toBe('Remote text.\n\nLocal text.\n');
    expect(resolved?.get('manuscripts/other.md')).toBe('Untouched.\n');
  });
});

describe('index exports', () => {
  it('re-exports mergeTree and resolveTree', () => {
    expect(mergeTreeFromIndex).toBe(mergeTree);
    expect(resolveTreeFromIndex).toBe(resolveTree);
  });
});
