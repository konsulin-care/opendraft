/**
 * Shared types for the three-way merge engine.
 *
 * A conflict hunk records the differing text from each side (or `null` when a
 * side deleted the content). A merged text is a list of segments: clean text
 * that merges without intervention, or a conflict that needs a decision.
 */

/** One conflicting region of a merged file. */
export interface ConflictHunk {
  /** Stable SHA-256 hex id derived from the path and the three sides. */
  id: string;
  /** Repository-relative file path. */
  path: string;
  /** Common ancestor text, or null when the file was added on both sides. */
  base: string | null;
  /** Local (HEAD) text, or null when deleted locally. */
  local: string | null;
  /** Remote (upstream) text, or null when deleted remotely. */
  remote: string | null;
}

/** The user's decision for one conflict hunk. */
export type Resolution =
  | { kind: 'local' }
  | { kind: 'remote' }
  | { kind: 'combined'; text: string };

/** Where a clean merged segment came from. */
export type MergeOrigin = 'base' | 'local' | 'remote' | 'both';

/** One piece of a merged file. */
export type MergedSegment =
  | { kind: 'clean'; text: string; origin?: MergeOrigin }
  | { kind: 'conflict'; hunk: ConflictHunk };

/** A file after the three-way merge. */
export interface MergedText {
  /** Repository-relative file path. */
  path: string;
  /** Merged segments in source order. */
  segments: MergedSegment[];
}

/** A three-way merge of every file in the scoped tree. */
export interface TreeMerge {
  /** Merged files, sorted by path. */
  files: MergedText[];
  /** Paths deleted by the merge, sorted by path. */
  deleted: string[];
}

/**
 * Compute the stable id for a conflict hunk.
 *
 * The id is the SHA-256 hex digest of the JSON encoding of the path and the
 * three sides, so identical inputs always produce the same id.
 *
 * @param path Repository-relative file path.
 * @param base Common ancestor text, or null.
 * @param local Local text, or null.
 * @param remote Remote text, or null.
 * @returns The hex digest as a lowercase string.
 */
export async function hunkId(
  path: string,
  base: string | null,
  local: string | null,
  remote: string | null,
): Promise<string> {
  const payload = new TextEncoder().encode(
    JSON.stringify([path, base, local, remote]),
  );
  const digest = await crypto.subtle.digest('SHA-256', payload);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
