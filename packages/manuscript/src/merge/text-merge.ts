/**
 * Three-way merge for markdown files.
 *
 * Markdown is merged on block tokens so that changes to different paragraphs
 * stay clean, while changes to the same block surface as conflict hunks.
 */

import { diff3 } from './diff3.js';
import { tokenizeMarkdown } from './markdown-tokens.js';
import type {
  ConflictHunk,
  MergedSegment,
  MergedText,
  Resolution,
} from './types.js';
import { hunkId } from './types.js';

/** Merged segments keyed by conflict id. */
export type Decisions = Readonly<Record<string, Resolution>>;

/** The three file sides handed to the merge. */
interface FileSides {
  path: string;
  base: string | null;
  remote: string | null;
  local: string | null;
}

/**
 * Build a merged text holding a single clean segment.
 *
 * @param path Repository-relative file path.
 * @param text Clean text for the file.
 * @returns A merged text with one clean segment.
 */
function cleanFile(path: string, text: string): MergedText {
  return { path, segments: [{ kind: 'clean', text }] };
}

/**
 * Build a merged text holding a single conflict hunk for the whole file.
 *
 * Used when one side deletes the file and the other side changes it.
 *
 * @param sides The three file sides.
 * @returns A merged text with one whole-file conflict segment.
 */
async function wholeFileConflict(sides: FileSides): Promise<MergedText> {
  const { path, base, remote, local } = sides;
  const hunk: ConflictHunk = {
    id: await hunkId(path, base, local, remote),
    path,
    base,
    local,
    remote,
  };
  return { path, segments: [{ kind: 'conflict', hunk }] };
}

/**
 * Merge non-textual file changes where at least one side is null.
 *
 * Identical sides merge cleanly; otherwise the whole file becomes one hunk.
 *
 * @param sides The three file sides.
 * @returns The merged text.
 */
async function mergeWholeFile(sides: FileSides): Promise<MergedText> {
  const { path, base, remote, local } = sides;
  if (remote === local) return cleanFile(path, remote ?? '');
  if (local === base) return cleanFile(path, remote ?? '');
  if (remote === base) return cleanFile(path, local ?? '');
  return wholeFileConflict(sides);
}

/**
 * Merge a file's base, remote and local text with diff3 over block tokens.
 *
 * @param path Repository-relative file path.
 * @param base Common ancestor text, or null when absent.
 * @param remote Remote-side text, or null when deleted.
 * @param local Local-side text, or null when deleted.
 * @returns The merged text as clean and conflict segments.
 */
export async function mergeText(
  path: string,
  base: string | null,
  remote: string | null,
  local: string | null,
): Promise<MergedText> {
  if (base === null || remote === null || local === null) {
    return mergeWholeFile({ path, base, remote, local });
  }

  const segments: MergedSegment[] = [];
  for (const segment of diff3(
    tokenizeMarkdown(base),
    tokenizeMarkdown(remote),
    tokenizeMarkdown(local),
  )) {
    if (segment.kind === 'clean') {
      segments.push({
        kind: 'clean',
        text: segment.tokens.join(''),
        ...(segment.origin === undefined ? {} : { origin: segment.origin }),
      });
      continue;
    }
    const baseText = segment.base.join('');
    const localText = segment.local.join('');
    const remoteText = segment.remote.join('');
    segments.push({
      kind: 'conflict',
      hunk: {
        id: await hunkId(path, baseText, localText, remoteText),
        path,
        base: baseText,
        local: localText,
        remote: remoteText,
      },
    });
  }
  return { path, segments };
}

/**
 * Resolve the decided hunks of a merged text into final file content.
 *
 * @param merged Merged text from {@link mergeText}.
 * @param decisions Resolutions keyed by conflict hunk id.
 * @returns The final text, or null while any hunk is still undecided.
 */
export function resolveText(
  merged: MergedText,
  decisions: Decisions,
): string | null {
  let result = '';
  for (const segment of merged.segments) {
    if (segment.kind === 'clean') {
      result += segment.text;
      continue;
    }
    const decision = decisions[segment.hunk.id];
    if (decision === undefined) return null;
    if (decision.kind === 'local') {
      result += segment.hunk.local ?? '';
    } else if (decision.kind === 'remote') {
      result += segment.hunk.remote ?? '';
    } else {
      result += decision.text;
    }
  }
  return result;
}
