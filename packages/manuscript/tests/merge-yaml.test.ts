import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { mergeYaml } from '../src/merge/yaml-merge';
import { mergeText, resolveText } from '../src/merge/text-merge';
import type { ConflictHunk, MergedText } from '../src/merge/types';
import { mergeYaml as mergeYamlFromIndex } from '../src/index';

const BASE = ['title: Draft', 'version: 1', 'status: active', ''].join('\n');

function hunks(merged: MergedText): ConflictHunk[] {
  return merged.segments.flatMap((s) => (s.kind === 'conflict' ? [s.hunk] : []));
}

function cleanText(merged: MergedText): string {
  return merged.segments.flatMap((s) => (s.kind === 'clean' ? [s.text] : [])).join('');
}

describe('mergeYaml clean merges', () => {
  it('merges changes to different top-level keys without a hunk', async () => {
    const remote = BASE.replace('title: Draft', 'title: Remote Title');
    const local = BASE.replace('version: 1', 'version: 2');

    const merged = await mergeYaml('opendraft.yml', BASE, remote, local);

    expect(hunks(merged)).toHaveLength(0);
    expect(parse(cleanText(merged))).toEqual({
      title: 'Remote Title',
      version: 2,
      status: 'active',
    });
  });

  it('keeps remote key order in the merged output', async () => {
    const remote = BASE.replace('title: Draft', 'title: Remote Title');
    const local = BASE.replace('version: 1', 'version: 2');

    const merged = await mergeYaml('opendraft.yml', BASE, remote, local);

    expect(Object.keys(parse(cleanText(merged)) as Record<string, unknown>)).toEqual([
      'title',
      'version',
      'status',
    ]);
  });

  it('treats an added key with the same value on both sides as clean', async () => {
    const remote = `${BASE}license: MIT\n`;
    const local = `${BASE}license: MIT\n`;

    const merged = await mergeYaml('opendraft.yml', BASE, remote, local);

    expect(hunks(merged)).toHaveLength(0);
    expect(parse(cleanText(merged))).toEqual({
      title: 'Draft',
      version: 1,
      status: 'active',
      license: 'MIT',
    });
  });
});

describe('mergeYaml conflicts', () => {
  it('yields one hunk for a top-level key changed differently on both sides', async () => {
    const remote = BASE.replace('title: Draft', 'title: Remote Title');
    const local = BASE.replace('title: Draft', 'title: Local Title');

    const merged = await mergeYaml('opendraft.yml', BASE, remote, local);
    const found = hunks(merged);

    expect(found).toHaveLength(1);
    expect(found[0].path).toBe('opendraft.yml');
    expect(found[0].id).toMatch(/^[0-9a-f]{64}$/);
    expect(parse(found[0].base ?? '')).toEqual({ title: 'Draft' });
    expect(parse(found[0].local ?? '')).toEqual({ title: 'Local Title' });
    expect(parse(found[0].remote ?? '')).toEqual({ title: 'Remote Title' });
    expect(found[0].local).toContain('title: Local Title');
    expect(found[0].remote).toContain('title: Remote Title');
  });

  it('resolves hunks into YAML that parses and holds the chosen values', async () => {
    const remote = BASE.replace('title: Draft', 'title: Remote Title');
    const local = BASE.replace('title: Draft', 'title: Local Title');
    const merged = await mergeYaml('opendraft.yml', BASE, remote, local);
    const [hunk] = hunks(merged);

    const resolvedLocal = resolveText(merged, { [hunk.id]: { kind: 'local' } });
    const resolvedRemote = resolveText(merged, { [hunk.id]: { kind: 'remote' } });

    expect(parse(resolvedLocal ?? '')).toEqual({
      title: 'Local Title',
      version: 1,
      status: 'active',
    });
    expect(parse(resolvedRemote ?? '')).toEqual({
      title: 'Remote Title',
      version: 1,
      status: 'active',
    });
  });
});

describe('mergeYaml fallbacks', () => {
  it('falls back to mergeText when a side fails to parse', async () => {
    const remote = 'title: "Remote';
    const local = 'title: Local';

    const merged = await mergeYaml('opendraft.yml', BASE, remote, local);
    const expected = await mergeText('opendraft.yml', BASE, remote, local);

    expect(merged).toEqual(expected);
  });

  it('falls back to mergeText for non-mapping documents', async () => {
    const remote = '- one\n- two\n';
    const local = '- one\n- three\n';

    const merged = await mergeYaml('opendraft.yml', BASE, remote, local);
    const expected = await mergeText('opendraft.yml', BASE, remote, local);

    expect(merged).toEqual(expected);
  });

  it('is exported from the package index', () => {
    expect(mergeYamlFromIndex).toBe(mergeYaml);
  });
});
