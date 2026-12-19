import { describe, expect, it } from 'vitest';
import { mergeYaml } from '../src/merge/yaml-merge';
import type { MergedText } from '../src/merge/types';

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
