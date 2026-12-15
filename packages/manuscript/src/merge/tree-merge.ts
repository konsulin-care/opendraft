/**
 * Three-way merge across a set of files.
 *
 * Each path is merged by the merge that fits its file type: `.yml`/`.yaml` per
 * top-level key, `.bib` per citekey, everything else as markdown text. A file
 * deleted on one side and left untouched on the other resolves to a deletion;
 * a file deleted on one side and edited on the other becomes a whole-file
 * conflict hunk with a `null` side.
 */

import { mergeBib } from './bib-merge.js';
import { mergeText, resolveText } from './text-merge.js';
import type { Decisions } from './text-merge.js';
import { mergeYaml } from './yaml-merge.js';
import type { MergedText, TreeMerge } from './types.js';

/** One side of the tree, mapping repository-relative paths to file content. */
export type TreeSide = ReadonlyMap<string, string>;

/** The three sides handed to the tree merge. */
export interface TreeSides {
  base: TreeSide;
  remote: TreeSide;
  local: TreeSide;
}

/** Sides of a single file, `null` when that side has no file. */
interface FileSides {
  base: string | null;
  remote: string | null;
  local: string | null;
}

/**
 * Pick the merge function for a file based on its extension.
 *
 * @param path Repository-relative file path.
 * @returns The merge function for that file type.
 */
function mergeFor(
  path: string,
): (
  path: string,
  base: string | null,
  remote: string | null,
  local: string | null,
) => Promise<MergedText> {
  if (path.endsWith('.yml') || path.endsWith('.yaml')) return mergeYaml;
  if (path.endsWith('.bib')) return mergeBib;
  return mergeText;
}

/**
 * Decide whether the merge deletes a file.
 *
 * The file is gone when the side that determines the outcome has no file. When
 * both sides changed the path differently the merge reports a conflict instead.
 *
 * @param sides The three sides of the file.
 * @returns True when the merged tree should not contain the path.
 */
function isDeleted({ base, remote, local }: FileSides): boolean {
  if (remote === local) return remote === null;
  if (local === base) return remote === null;
  if (remote === base) return local === null;
  return false;
}

/**
 * Collect every path touched on any side, sorted for deterministic output.
 *
 * @param sides The three tree sides.
 * @returns Sorted repository-relative paths.
 */
function collectPaths({ base, remote, local }: TreeSides): string[] {
  const paths = new Set<string>();
  for (const side of [base, remote, local]) {
    for (const path of side.keys()) paths.add(path);
  }
  return [...paths].sort((a, b) => a.localeCompare(b));
}

/**
 * Three-way merge every file of the scoped tree.
 *
 * @param sides Base, remote and local file maps; a missing key means the side
 *   has no such file.
 * @returns The merged files and the paths deleted by the merge.
 */
export async function mergeTree(sides: TreeSides): Promise<TreeMerge> {
  const files: MergedText[] = [];
  const deleted: string[] = [];

  for (const path of collectPaths(sides)) {
    const fileSides: FileSides = {
      base: sides.base.get(path) ?? null,
      remote: sides.remote.get(path) ?? null,
      local: sides.local.get(path) ?? null,
    };
    if (isDeleted(fileSides)) {
      deleted.push(path);
      continue;
    }
    const merged = await mergeFor(path)(
      path,
      fileSides.base,
      fileSides.remote,
      fileSides.local,
    );
    files.push(merged);
  }

  return { files, deleted };
}

/**
 * Resolve a merged tree into final file content.
 *
 * @param merge Tree merge from {@link mergeTree}.
 * @param decisions Resolutions keyed by conflict hunk id.
 * @returns A map from every touched path to its content (null when deleted), or
 *   null while any hunk is still undecided.
 */
export function resolveTree(
  merge: TreeMerge,
  decisions: Decisions,
): Map<string, string | null> | null {
  const result = new Map<string, string | null>();

  for (const file of merge.files) {
    const text = resolveText(file, decisions);
    if (text === null) return null;
    result.set(file.path, text);
  }
  for (const path of merge.deleted) {
    result.set(path, null);
  }

  return result;
}
