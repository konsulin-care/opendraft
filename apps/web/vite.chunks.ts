/**
 * Extract the bare package name from a module id emitted by Rollup.
 *
 * Uses the last `/node_modules/` segment so that pnpm's nested layout
 * (`.pnpm/<pkg>@<ver>/node_modules/<pkg>/…`) resolves to the real package.
 *
 * @param id - Absolute or relative module id.
 * @returns The package name, or undefined when the id is not a dependency.
 */
function packageName(id: string): string | undefined {
  const marker = '/node_modules/';
  const index = id.lastIndexOf(marker);
  if (index === -1) return undefined;

  const rest = id.slice(index + marker.length);
  const segments = rest.split('/');
  if (segments.length === 0 || segments[0] === '') return undefined;

  if (segments[0].startsWith('@')) {
    return segments.length > 1 ? `${segments[0]}/${segments[1]}` : segments[0];
  }
  return segments[0];
}

/**
 * State and view form the dependency-free base of CodeMirror; every other
 * CodeMirror package imports them, never the reverse, so they can live in
 * their own chunk without creating a cycle.
 */
const CODEMIRROR_BASE = new Set(['@codemirror/state', '@codemirror/view']);

const CORE_CODEMIRROR = new Set([
  '@codemirror/language',
  '@codemirror/commands',
  '@codemirror/autocomplete',
  '@codemirror/search',
  '@codemirror/lang-markdown',
  '@codemirror/theme-one-dark',
]);

const CORE_LEZER = new Set([
  '@lezer/common',
  '@lezer/highlight',
  '@lezer/lr',
  '@lezer/markdown',
]);

/**
 * Tiny helpers both CodeMirror and Milkdown depend on. Left to Rollup they
 * hoist into whichever vendor chunk imports them first, which made
 * vendor-codemirror and vendor-milkdown import each other (a circular chunk).
 * An explicit chunk below both breaks the cycle.
 */
const EDITOR_SHARED = new Set(['crelt', 'w3c-keyname', 'style-mod']);

/**
 * Small helpers the unified/remark/micromark pipeline is stitched together
 * from. They match no editor stack, so left to Rollup they were hoisted into
 * whichever milkdown chunk imported them first.
 */
const MARKDOWN_HELPERS = new Set([
  'unified',
  'bail',
  'trough',
  'devlop',
  'ccount',
  'is-plain-obj',
  'longest-streak',
  'markdown-table',
  'zwitch',
  'escape-string-regexp',
  'character-entities',
  'decode-named-character-reference',
]);

/**
 * Packages of the markdown-processing stack (unified, remark, micromark).
 * Eager app code parses metadata with them, so they must not ride inside an
 * editor vendor chunk: that would pull milkdown and CodeMirror onto the
 * editor route's first paint.
 *
 * @param pkg - Bare package name.
 * @returns True for the markdown stack.
 */
function isMarkdownStack(pkg: string): boolean {
  if (MARKDOWN_HELPERS.has(pkg)) return true;
  return (
    pkg.startsWith('remark-') ||
    pkg.startsWith('micromark') ||
    pkg.startsWith('mdast-util') ||
    pkg.startsWith('unist-util') ||
    pkg.startsWith('vfile')
  );
}

const VENDOR_REACT = new Set(['react', 'react-dom', 'scheduler']);

/**
 * Decide whether a package belongs to a language-mode (non-core) chunk.
 *
 * @param pkg - Bare package name.
 * @returns True for `@codemirror/legacy-modes` and non-markdown `@codemirror/lang-*`.
 */
function isLanguageMode(pkg: string | undefined): boolean {
  if (!pkg) return false;
  if (pkg === '@codemirror/legacy-modes') return true;
  return pkg.startsWith('@codemirror/lang-') && pkg !== '@codemirror/lang-markdown';
}

/**
 * Map a module id to a vendor chunk name for Rollup `manualChunks`.
 *
 * @param id - Module id emitted by Rollup.
 * @returns The chunk name, or undefined to leave the module in its default chunk.
 */
export function vendorChunk(id: string): string | undefined {
  // Vite's __vitePreload helper is a synthetic module with no node_modules
  // segment, so without this it landed in whichever vendor chunk imported it
  // first. That put it in vendor-milkdown-crepe, and every bundle entry that
  // calls __vitePreload then imported that chunk, dragging the whole editor
  // stack onto the first-paint path.
  if (id.includes('vite/preload-helper')) return 'vite-preload';

  const pkg = packageName(id);
  if (!pkg) return undefined;

  if (VENDOR_REACT.has(pkg)) return 'vendor-react';

  if (EDITOR_SHARED.has(pkg)) return 'vendor-editor-shared';

  if (isMarkdownStack(pkg)) return 'vendor-markdown';

  // Eager app code (ToolbarMenu and the tooltips) positions overlays with
  // floating-ui, which milkdown's tooltip uses too. Left unassigned it was
  // hoisted into vendor-milkdown and pulled the editor stack back into the
  // editor route.
  if (pkg.startsWith('@floating-ui/')) return 'vendor-floating-ui';

  if (pkg === '@milkdown/crepe') return 'vendor-milkdown-crepe';

  if (pkg.startsWith('@milkdown/')) return 'vendor-milkdown';

  if (pkg.startsWith('prosemirror-') || pkg.startsWith('@prosemirror-adapter/')) {
    return 'vendor-prosemirror';
  }

  if (CODEMIRROR_BASE.has(pkg)) return 'vendor-codemirror-core';

  if (CORE_CODEMIRROR.has(pkg)) return 'vendor-codemirror';

  if (CORE_LEZER.has(pkg)) return 'vendor-lezer';

  if (pkg === 'katex') return 'vendor-katex';

  return undefined;
}

/**
 * Choose the output filename pattern for a chunk.
 *
 * Chunks made only of language-mode packages are emitted under `@assets/lang/`;
 * every other chunk uses the default `@assets/` location.
 *
 * @param chunk - Chunk descriptor with the module ids it contains.
 * @returns The Rollup `chunkFileNames` pattern.
 */
export function chunkFileName(chunk: { moduleIds: string[] }): string {
  const ids = chunk.moduleIds;
  const langOnly =
    ids.length > 0 && ids.every((id) => isLanguageMode(packageName(id)));

  return langOnly
    ? '@assets/lang/[name]-[hash].js'
    : '@assets/[name]-[hash].js';
}
