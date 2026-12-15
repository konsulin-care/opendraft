/**
 * Pure helpers that summarize merge progress and scope bulk decisions.
 *
 * Every conflict hunk lives in the segments of the session's tree merge, in
 * merge order. These helpers read those hunks without touching React state.
 */
import type { ConflictHunk, Decisions } from '@opendraft/manuscript';
import type { ConflictSession } from './session-store';

/** Progress over every conflict hunk of a session. */
export interface MergeProgress {
  /** Hunks that already have a decision. */
  resolved: number;
  /** Total conflict hunks in the session. */
  total: number;
}

/** List every conflict hunk of a session in merge order. */
function hunksOf(session: ConflictSession): ConflictHunk[] {
  return session.merge.files.flatMap((file) =>
    file.segments.flatMap((segment) =>
      segment.kind === 'conflict' ? [segment.hunk] : [],
    ),
  );
}

/**
 * Count resolved and total conflict hunks across a session.
 *
 * @param session - Pending conflict session to inspect.
 * @param decisions - Decisions made so far, keyed by hunk id.
 * @returns The resolved count and total hunk count.
 */
export function mergeProgress(
  session: ConflictSession,
  decisions: Decisions,
): MergeProgress {
  const hunks = hunksOf(session);
  const resolved = hunks.filter((hunk) => decisions[hunk.id] !== undefined).length;
  return { resolved, total: hunks.length };
}

/**
 * Derive the bulk-decision scope for a path.
 *
 * Paths inside a manuscript share one directory scope; files outside
 * manuscripts fall back to a file-level scope equal to the path itself.
 *
 * @param path - Repository-relative file path.
 * @returns `manuscripts/<id>/` for manuscript files, otherwise the path.
 */
export function bulkScope(path: string): string {
  const match = /^(manuscripts\/[^/]+\/)/.exec(path);
  return match === null ? path : match[1];
}

/**
 * Find undecided hunks within a scope in merge order.
 *
 * Directory scopes end with `/` and match by prefix; file scopes match by
 * equality.
 *
 * @param session - Pending conflict session to inspect.
 * @param decisions - Decisions made so far, keyed by hunk id.
 * @param scope - Directory or file scope from {@link bulkScope}.
 * @returns Ids of undecided hunks in the scope, in merge order.
 */
export function undecidedInScope(
  session: ConflictSession,
  decisions: Decisions,
  scope: string,
): string[] {
  const isDir = scope.endsWith('/');
  return hunksOf(session)
    .filter((hunk) => {
      const inScope = isDir ? hunk.path.startsWith(scope) : hunk.path === scope;
      return inScope && decisions[hunk.id] === undefined;
    })
    .map((hunk) => hunk.id);
}
