/**
 * Normalize heading spacing of block files in a merged restart file map.
 *
 * Only the heading blank-line rule is applied, and only to block markdown
 * files under `manuscripts/*\/blocks/*.qmd`; every other entry and every
 * deleted (null) entry passes through untouched.
 */
import { normalizeBlockFile } from '@opendraft/manuscript';

/** Repository-relative path of a manuscript block file. */
const BLOCK_FILE_PATTERN = /^manuscripts\/[^/]+\/blocks\/[^/]+\.qmd$/;

/**
 * Apply the block heading blank-line rule to every block file in a file map.
 *
 * @param files - Resolved restart files, mapping path to content or null.
 * @returns A new map with block file contents normalized and all other
 *          entries copied verbatim.
 */
export function normalizeRestartFiles(
  files: ReadonlyMap<string, string | null>,
): Map<string, string | null> {
  const normalized = new Map<string, string | null>();
  for (const [path, content] of files) {
    const next = content !== null && BLOCK_FILE_PATTERN.test(path)
      ? normalizeBlockFile(content)
      : content;
    normalized.set(path, next);
  }
  return normalized;
}
