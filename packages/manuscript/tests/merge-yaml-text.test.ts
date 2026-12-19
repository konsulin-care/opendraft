import { describe, expect, it } from 'vitest';
import { mergeYaml } from '../src/merge/yaml-merge';
import { mergeText } from '../src/merge/text-merge';
import type { ConflictHunk, MergedText } from '../src/merge/types';

function hunks(merged: MergedText): ConflictHunk[] {
  return merged.segments.flatMap((segment) =>
    (segment.kind === 'conflict' ? [segment.hunk] : []));
}

function cleanText(merged: MergedText): string {
  return merged.segments
    .flatMap((segment) => (segment.kind === 'clean' ? [segment.text] : []))
    .join('');
}

const SOURCE = [
  'title: "Draft Title"  # inline note',
  '# version comment',
  'version: 1',
  'abstract: |',
  '  Line one.',
  '  Line two.',
  '',
].join('\n');

describe('mergeYaml original text', () => {
  it('keeps untouched keys byte-for-byte when one key changes', async () => {
    const local = SOURCE.replace('version: 1', 'version: 2');

    const merged = await mergeYaml('opendraft.yml', SOURCE, SOURCE, local);

    expect(cleanText(merged)).toBe(local);
  });

  it('keeps a formatting-only change on one side as that side raw text', async () => {
    const base = 'title: Draft Title\nversion: 1\n';
    const local = 'title: "Draft Title"\nversion: 1\n';

    const merged = await mergeYaml('opendraft.yml', base, base, local);

    expect(cleanText(merged)).toBe(local);
  });

  it('takes remote raw text without conflict when both format a key to the same value', async () => {
    const base = 'title: Draft Title\nversion: 1\n';
    const remote = 'title: "Draft Title"\nversion: 1\n';
    const local = "title: 'Draft Title'\nversion: 1\n";

    const merged = await mergeYaml('opendraft.yml', base, remote, local);

    expect(merged.segments.some((segment) => segment.kind === 'conflict')).toBe(false);
    expect(cleanText(merged)).toBe(remote);
  });
});

describe('mergeYaml conflicts and fallbacks', () => {
  it('uses original source slices as conflict hunk sides', async () => {
    const base = '# title comment\ntitle: "Draft"\nversion: 1\n';
    const remote = '# title comment\ntitle: "Remote"\nversion: 1\n';
    const local = '# title comment\ntitle: "Local"\nversion: 1\n';

    const merged = await mergeYaml('opendraft.yml', base, remote, local);
    const [hunk] = hunks(merged);

    expect(hunk).toMatchObject({
      base: '# title comment\ntitle: "Draft"\n',
      local: '# title comment\ntitle: "Local"\n',
      remote: '# title comment\ntitle: "Remote"\n',
    });
  });

  it('keeps header comments before the first key in the merged output', async () => {
    const base = '# Project header\n\ntitle: Draft\nversion: 1\n';
    const local = '# Project header\n\ntitle: Draft\nversion: 2\n';

    const merged = await mergeYaml('opendraft.yml', base, base, local);

    expect(cleanText(merged)).toBe(local);
  });

  it('falls back to the text merge for a flow-style top-level mapping', async () => {
    const base = 'a: 1\nb: 2\n';
    const remote = '{a: 1, b: 2}\n';
    const local = 'a: 1\nb: 3\n';

    const merged = await mergeYaml('opendraft.yml', base, remote, local);
    const expected = await mergeText('opendraft.yml', base, remote, local);

    expect(merged).toEqual(expected);
  });
});
