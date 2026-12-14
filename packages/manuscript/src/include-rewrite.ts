/**
 * Rewrite legacy Quarto include shortcodes to the canonical block form.
 *
 * The canonical include is `{{< include blocks/_<short>.qmd >}}` as
 * produced by the schema naming helpers. This module repairs include
 * lines that point at the block file without the `blocks/` prefix or
 * without the `_` prefix, while leaving every already-canonical or
 * non-block include untouched.
 */

import { includeLine, legacyBlockShort, parseBlockFileName } from '@opendraft/schema';

/** Matches one include shortcode line, capturing indentation and target. */
const INCLUDE_LINE_RE = /^(\s*)\{\{<\s*include\s+([^\s]+)\s*>\}\}(\s*)$/;

/**
 * Resolve an include target to its block short name.
 *
 * Accepts the bare block file name (`_intro.qmd`) and the legacy
 * `blocks/`-prefixed spelling (`blocks/_intro.qmd` or
 * `blocks/intro.qmd`). Any other path is left to the caller unchanged.
 *
 * @param target - Include target as written in the shortcode.
 * @returns The block short name, or null when the target is not a block file.
 */
function shortFromTarget(target: string): string | null {
  const trimmed = target.replace(/^\.\//, '');
  const prefix = 'blocks/';
  const file = trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
  if (file.includes('/')) return null;
  return parseBlockFileName(file) ?? legacyBlockShort(file);
}

/**
 * Rewrite one include line to the canonical block include when possible.
 *
 * @param line - A single source line, including any indentation.
 * @returns The canonical include line, or the original line when it is
 *          not a repairable block include.
 */
export function rewriteIncludeLine(line: string): string {
  const match = INCLUDE_LINE_RE.exec(line);
  if (match === null) return line;
  const short = shortFromTarget(match[2]);
  if (short === null) return line;
  return `${match[1]}${includeLine(short)}${match[3]}`;
}

/**
 * Rewrite every legacy block include in an assembly.
 *
 * Canonical includes are returned byte-identical, so the helper is
 * idempotent. Non-block includes and malformed shortcodes are preserved.
 *
 * @param article - Full `article.qmd` text.
 * @returns The assembly with each legacy block include canonicalized.
 */
export function rewriteLegacyIncludes(article: string): string {
  return article
    .split('\n')
    .map((line) => rewriteIncludeLine(line))
    .join('\n');
}
