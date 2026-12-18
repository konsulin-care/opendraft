/**
 * Pure helpers to navigate between undecided conflict hunks, map a hunk path
 * to the editor route that mounts it, and scroll the rendered hunk into view.
 */
import type { ConflictHunk, Decisions } from '@opendraft/manuscript';
import { isManuscriptBlockPath } from '../project/file-capability';
import type { ConflictSession } from './session-store';

/** A jump target identified by hunk id and the file path it lives in. */
export interface ConflictTarget {
  /** Decision key of the conflict hunk. */
  hunkId: string;
  /** Repository-relative path of the file containing the hunk. */
  path: string;
}

/** List every conflict hunk of a session in merge order. */
function hunksOf(session: ConflictSession): ConflictHunk[] {
  return session.merge.files.flatMap((file) =>
    file.segments.flatMap((segment) =>
      segment.kind === 'conflict' ? [segment.hunk] : [],
    ),
  );
}

/** Convert a hunk into its navigation target. */
function targetOf(hunk: ConflictHunk): ConflictTarget {
  return { hunkId: hunk.id, path: hunk.path };
}

/**
 * Find an undecided hunk by walking from the current hunk in one direction.
 *
 * @param session - Pending conflict session to inspect.
 * @param decisions - Decisions made so far, keyed by hunk id.
 * @param currentId - Hunk to start from, or null to start at the edge.
 * @param direction - `1` for forward, `-1` for backward.
 * @returns The next target, or null when every hunk is decided.
 */
function adjacentConflict(
  session: ConflictSession,
  decisions: Decisions,
  currentId: string | null,
  direction: 1 | -1,
): ConflictTarget | null {
  const hunks = hunksOf(session);
  const undecided = hunks.filter((hunk) => decisions[hunk.id] === undefined);
  if (undecided.length === 0) return null;
  if (currentId === null) {
    return targetOf(direction === 1 ? undecided[0] : undecided[undecided.length - 1]);
  }
  const currentIndex = hunks.findIndex((hunk) => hunk.id === currentId);
  if (currentIndex < 0) {
    return targetOf(direction === 1 ? undecided[0] : undecided[undecided.length - 1]);
  }
  for (let offset = 1; offset <= hunks.length; offset += 1) {
    const index = (currentIndex + direction * offset + hunks.length) % hunks.length;
    const candidate = hunks[index];
    if (decisions[candidate.id] === undefined) return targetOf(candidate);
  }
  return null;
}

/**
 * Return the next undecided hunk in merge order, wrapping around.
 *
 * @param session - Pending conflict session to inspect.
 * @param decisions - Decisions made so far, keyed by hunk id.
 * @param currentId - Current hunk id, or null to start at the first hunk.
 * @returns The next undecided target, or null when none remain.
 */
export function nextConflict(
  session: ConflictSession,
  decisions: Decisions,
  currentId: string | null,
): ConflictTarget | null {
  return adjacentConflict(session, decisions, currentId, 1);
}

/**
 * Return the previous undecided hunk in merge order, wrapping around.
 *
 * @param session - Pending conflict session to inspect.
 * @param decisions - Decisions made so far, keyed by hunk id.
 * @param currentId - Current hunk id, or null to start at the last hunk.
 * @returns The previous undecided target, or null when none remain.
 */
export function prevConflict(
  session: ConflictSession,
  decisions: Decisions,
  currentId: string | null,
): ConflictTarget | null {
  return adjacentConflict(session, decisions, currentId, -1);
}

/**
 * Map a conflicted file path to the route that opens its editor.
 *
 * Manuscript block files open inside the manuscript directory that mounts the
 * block editor; every other path opens as itself.
 *
 * @param path - Repository-relative file path.
 * @returns `manuscripts/<id>` for block files, otherwise the path unchanged.
 */
export function openTargetFor(path: string): string {
  if (!isManuscriptBlockPath(path)) return path;
  const match = /^(manuscripts\/[^/]+)\/blocks\//.exec(path);
  return match === null ? path : match[1];
}

/**
 * Smoothly scroll the rendered conflict hunk for an id into the viewport center.
 *
 * @param id - Conflict hunk id.
 */
export function scrollToHunk(id: string): void {
  if (typeof document === 'undefined') return;
  const escaped = id.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const element = document.querySelector(`[data-conflict-hunk="${escaped}"]`);
  if (element instanceof HTMLElement) {
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}
