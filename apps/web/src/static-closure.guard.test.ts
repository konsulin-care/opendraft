// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = dirname(fileURLToPath(import.meta.url));
const APP = resolve(SRC, 'App.tsx');

/** Package prefixes of the editor stacks the editor route must not load eagerly. */
const HEAVY_PREFIXES = [
  '@milkdown/',
  '@codemirror/',
  'prosemirror-',
  '@prosemirror-adapter/',
];

/** A static (non type-only) import found in a source file. */
interface ImportEdge {
  /** Module specifier as written. */
  specifier: string;
  /** True for `import type` / `export type` forms. */
  typeOnly: boolean;
}

/**
 * Collect the static import and re-export specifiers of one source file.
 *
 * @param source - File contents.
 * @returns Every import edge, tagged type-only or runtime.
 */
function importsOf(source: string): ImportEdge[] {
  const edges: ImportEdge[] = [];
  const fromRe =
    /^\s*(import|export)\s+(type\s+)?[^;]*?from\s+['"]([^'"]+)['"]/gm;
  let match = fromRe.exec(source);
  while (match !== null) {
    edges.push({ specifier: match[3], typeOnly: match[2] !== undefined });
    match = fromRe.exec(source);
  }
  const bareRe = /^\s*import\s+['"]([^'"]+)['"]/gm;
  match = bareRe.exec(source);
  while (match !== null) {
    edges.push({ specifier: match[1], typeOnly: false });
    match = bareRe.exec(source);
  }
  return edges;
}

/**
 * Resolve a relative or `@/` specifier to a source file on disk.
 *
 * @param specifier - Module specifier as written.
 * @param from - File the specifier appears in.
 * @returns Absolute path, or null for packages and unresolved paths.
 */
function resolveLocal(specifier: string, from: string): string | null {
  let base: string;
  if (specifier.startsWith('.')) base = resolve(dirname(from), specifier);
  else if (specifier.startsWith('@/')) base = resolve(SRC, specifier.slice(2));
  else return null;
  const stem = base.replace(/\.js$/, '');
  for (const candidate of [
    base,
    `${stem}.ts`,
    `${stem}.tsx`,
    `${stem}/index.ts`,
    `${stem}/index.tsx`,
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/**
 * Walk the static import graph from one entry file.
 *
 * @param entry - Absolute path of the entry module.
 * @returns Every reachable local file plus the heavy runtime imports found.
 */
function scanClosure(entry: string): { files: string[]; violations: string[] } {
  const seen = new Set<string>([entry]);
  const queue = [entry];
  const violations: string[] = [];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    const source = readFileSync(file, 'utf8');
    for (const edge of importsOf(source)) {
      const local = resolveLocal(edge.specifier, file);
      if (local === null) {
        if (
          !edge.typeOnly &&
          HEAVY_PREFIXES.some((prefix) => edge.specifier.startsWith(prefix))
        ) {
          violations.push(
            `${file.slice(SRC.length + 1)} imports ${edge.specifier}`,
          );
        }
        continue;
      }
      if (!seen.has(local)) {
        seen.add(local);
        queue.push(local);
      }
    }
  }
  return { files: [...seen], violations };
}

describe('editor route static closure', () => {
  it('contains no runtime import of the Milkdown, ProseMirror or CodeMirror packages', () => {
    const { files, violations } = scanClosure(APP);

    expect(files.length).toBeGreaterThan(10);
    expect(violations).toEqual([]);
  });
});
