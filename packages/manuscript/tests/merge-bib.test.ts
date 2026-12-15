import { describe, expect, it } from 'vitest';
import { mergeBib } from '../src/merge/bib-merge';
import { mergeText, resolveText } from '../src/merge/text-merge';
import type { ConflictHunk, MergedText } from '../src/merge/types';
import { mergeBib as mergeBibFromIndex } from '../src/index';

const BASE = [
  '@article{alpha,',
  '  title = {Alpha},',
  '  year = {2020},',
  '}',
  '',
  '@article{beta,',
  '  title = {Beta},',
  '  year = {2021},',
  '}',
  '',
  '',
].join('\n');

const GAMMA = ['@article{gamma,', '  title = {Gamma},', '}', '', ''].join('\n');

const DELTA = ['@article{delta,', '  title = {Delta},', '}', '', ''].join('\n');

function hunks(merged: MergedText): ConflictHunk[] {
  return merged.segments.flatMap((s) => (s.kind === 'conflict' ? [s.hunk] : []));
}

function cleanText(merged: MergedText): string {
  return merged.segments.flatMap((s) => (s.kind === 'clean' ? [s.text] : [])).join('');
}

describe('mergeBib clean merges', () => {
  it('keeps entries added on both sides under different citekeys without a hunk', async () => {
    const remote = `${BASE}${GAMMA}`;
    const local = `${BASE}${DELTA}`;

    const merged = await mergeBib('manuscripts/refs.bib', BASE, remote, local);

    expect(hunks(merged)).toHaveLength(0);
    const text = cleanText(merged);
    expect(text).toContain('@article{gamma,');
    expect(text).toContain('@article{delta,');
    expect(text).toContain('@article{alpha,');
  });

  it('keeps remote entry order and appends local-only entries', async () => {
    const remote = `${BASE}${GAMMA}`;
    const local = `${BASE}${DELTA}`;

    const merged = await mergeBib('manuscripts/refs.bib', BASE, remote, local);
    const text = cleanText(merged);

    expect(text.indexOf('@article{gamma,')).toBeLessThan(
      text.indexOf('@article{delta,'),
    );
  });

  it('treats an identical entry change on both sides as clean', async () => {
    const changed = BASE.replace('title = {Alpha}', 'title = {Alpha Revised}');

    const merged = await mergeBib('manuscripts/refs.bib', BASE, changed, changed);

    expect(hunks(merged)).toHaveLength(0);
    expect(cleanText(merged)).toContain('title = {Alpha Revised}');
  });
});

describe('mergeBib conflicts', () => {
  it('yields one hunk holding both entries when a citekey changed differently', async () => {
    const remote = BASE.replace('title = {Alpha}', 'title = {Alpha Remote}');
    const local = BASE.replace('title = {Alpha}', 'title = {Alpha Local}');

    const merged = await mergeBib('manuscripts/refs.bib', BASE, remote, local);
    const found = hunks(merged);

    expect(found).toHaveLength(1);
    expect(found[0].path).toBe('manuscripts/refs.bib');
    expect(found[0].id).toMatch(/^[0-9a-f]{64}$/);
    expect(found[0].local).toContain('title = {Alpha Local}');
    expect(found[0].remote).toContain('title = {Alpha Remote}');
    expect(found[0].base).toContain('title = {Alpha}');
    expect(found[0].local).not.toContain('@article{beta,');
    expect(found[0].remote).not.toContain('@article{beta,');
  });

  it('resolves hunks into bibliography text holding the chosen entry', async () => {
    const remote = BASE.replace('title = {Alpha}', 'title = {Alpha Remote}');
    const local = BASE.replace('title = {Alpha}', 'title = {Alpha Local}');
    const merged = await mergeBib('manuscripts/refs.bib', BASE, remote, local);
    const [hunk] = hunks(merged);

    const resolvedLocal = resolveText(merged, { [hunk.id]: { kind: 'local' } });
    const resolvedRemote = resolveText(merged, { [hunk.id]: { kind: 'remote' } });

    expect(resolvedLocal).toContain('title = {Alpha Local}');
    expect(resolvedLocal).toContain('@article{beta,');
    expect(resolvedRemote).toContain('title = {Alpha Remote}');
    expect(resolvedRemote).toContain('@article{beta,');
  });
});

describe('mergeBib fallbacks', () => {
  it('falls back to mergeText when a side is deleted', async () => {
    const merged = await mergeBib('manuscripts/refs.bib', BASE, null, BASE);
    const expected = await mergeText('manuscripts/refs.bib', BASE, null, BASE);

    expect(merged).toEqual(expected);
  });

  it('is exported from the package index', () => {
    expect(mergeBibFromIndex).toBe(mergeBib);
  });
});
