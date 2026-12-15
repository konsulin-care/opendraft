// @vitest-environment node
import { describe, it, expect } from 'vitest';
import type { ManifestChunk } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BundleBudget } from './bundle-budget';
import { checkBudget, checkChunkSizes, routeClosure } from './bundle-budget';

const manifest: Record<string, ManifestChunk> = {
  'index.html': {
    file: '@assets/index-entry.js',
    isEntry: true,
    imports: ['src/main.tsx'],
  },
  'src/main.tsx': {
    file: '@assets/main.js',
    imports: ['src/App.tsx'],
  },
  'src/App.tsx': {
    file: '@assets/app.js',
    imports: ['src/shared.ts', 'src/vendor.ts'],
  },
  'src/vendor.ts': {
    file: '@assets/vendor.js',
    imports: ['src/shared.ts'],
    dynamicImports: ['src/lazy.ts'],
  },
  'src/shared.ts': {
    file: '@assets/shared.js',
  },
  'src/lazy.ts': {
    file: '@assets/lazy.js',
  },
};

describe('routeClosure', () => {
  it("returns an entry's file plus its transitive static imports and excludes dynamicImports", () => {
    expect(routeClosure(manifest, ['index.html'])).toEqual([
      '@assets/index-entry.js',
      '@assets/main.js',
      '@assets/app.js',
      '@assets/shared.js',
      '@assets/vendor.js',
    ]);
  });

  it('dedupes files reachable through more than one import path', () => {
    expect(routeClosure(manifest, ['src/App.tsx', 'index.html'])).toEqual([
      '@assets/app.js',
      '@assets/shared.js',
      '@assets/vendor.js',
      '@assets/index-entry.js',
      '@assets/main.js',
    ]);
  });
});

const sizeOf = (file: string): number => {
  const sizes: Record<string, number> = {
    '@assets/index-entry.js': 1 * 1024,
    '@assets/main.js': 2 * 1024,
    '@assets/app.js': 3 * 1024,
    '@assets/shared.js': 4 * 1024,
    '@assets/vendor.js': 8 * 1024,
    '@assets/lazy.js': 100 * 1024,
  };
  return sizes[file] ?? 0;
};

const readerBudget = (maxGzipKb: number) => ({
  routes: {
    reader: { entries: ['index.html'], maxGzipKb },
  },
});

describe('checkBudget', () => {
  it('marks a route over its maxGzipKb as not ok and lists its five largest files by gzip size', () => {
    const results = checkBudget(manifest, readerBudget(10), sizeOf);

    expect(results).toHaveLength(1);
    const [result] = results;
    expect(result.route).toBe('reader');
    expect(result.gzipKb).toBe(18);
    expect(result.maxGzipKb).toBe(10);
    expect(result.ok).toBe(false);
    expect(result.largest).toEqual([
      { file: '@assets/vendor.js', gzipKb: 8 },
      { file: '@assets/shared.js', gzipKb: 4 },
      { file: '@assets/app.js', gzipKb: 3 },
      { file: '@assets/main.js', gzipKb: 2 },
      { file: '@assets/index-entry.js', gzipKb: 1 },
    ]);
  });

  it('marks a route within its maxGzipKb as ok with its summed gzip size', () => {
    const [result] = checkBudget(manifest, readerBudget(18), sizeOf);

    expect(result.route).toBe('reader');
    expect(result.gzipKb).toBe(18);
    expect(result.maxGzipKb).toBe(18);
    expect(result.ok).toBe(true);
    expect(result.largest.map((entry) => entry.file)).not.toContain(
      '@assets/lazy.js',
    );
  });
});

describe('checkChunkSizes', () => {
  const files = [
    { file: '@assets/small.js', bytes: 100_000 },
    { file: '@assets/at-limit.js', bytes: 500_000 },
    { file: '@assets/big.js', bytes: 500_001 },
    { file: '@assets/huge.js', bytes: 866_600 },
  ];

  it('reports every file above maxChunkKb with its size and passes files at or below it', () => {
    const offenders = checkChunkSizes(files, 500);

    expect(offenders.map((entry) => entry.file)).toEqual([
      '@assets/big.js',
      '@assets/huge.js',
    ]);
    expect(offenders[1].kb).toBeCloseTo(866.6, 5);
  });

  it('reports nothing when every file fits', () => {
    expect(checkChunkSizes(files, 1000)).toEqual([]);
  });
});

describe('bundle-budget.json', () => {
  const budget = JSON.parse(
    readFileSync(
      fileURLToPath(new URL('../bundle-budget.json', import.meta.url)),
      'utf8',
    ),
  ) as BundleBudget;

  it('declares the 500 kB chunk policy and the editor route at 700 kB gzip', () => {
    expect(budget.maxChunkKb).toBe(500);
    expect(budget.routes.editor.maxGzipKb).toBe(700);
  });

  it('declares an editor-open route over the ManuscriptEditor and BlockEditor entries', () => {
    expect(budget.routes['editor-open'].entries).toEqual([
      'src/components/ManuscriptEditor.tsx',
      'src/block-editor/BlockEditor.tsx',
    ]);
    expect(budget.routes['editor-open'].maxGzipKb).toBe(950);
  });
});
