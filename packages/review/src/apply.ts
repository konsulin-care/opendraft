import { cpSlice, toCodePoints } from './codepoints';

/** One accepted suggestion to splice into the raw text. */
export interface AcceptedSuggestion {
  /** Stable review item id. */
  id: string;
  /** Inclusive code-point start offset. */
  start: number;
  /** Exclusive code-point end offset; equal to `start` for an insertion. */
  end: number;
  /** Text expected at `[start, end)` in the current file. */
  exact: string;
  /** Replacement text; may be empty to delete the range. */
  replace: string;
}

/** Successful splice result carrying the rewritten text. */
export interface ApplySuccess {
  /** Discriminant for a successful apply. */
  ok: true;
  /** Text after every accepted suggestion was applied. */
  text: string;
}

/** Failed splice result; no text is produced. */
export interface ApplyFailure {
  /** Discriminant for a failed apply. */
  ok: false;
  /** Pairs of suggestion ids whose ranges overlap. */
  conflicts: [string, string][];
  /** Ids whose current text no longer matches `exact`. */
  outdated: string[];
}

/** Result of applying a batch of accepted suggestions. */
export type ApplyResult = ApplySuccess | ApplyFailure;

/**
 * Decide whether two accepted ranges collide.
 *
 * Ranges overlap when `a.start < b.end && b.start < a.end`, and two
 * zero-length insertions at the same point also collide.
 *
 * @param a - First suggestion.
 * @param b - Second suggestion.
 * @returns `true` when the two suggestions cannot be applied together.
 */
function overlaps(a: AcceptedSuggestion, b: AcceptedSuggestion): boolean {
  if (a.start < b.end && b.start < a.end) {
    return true;
  }
  return a.start === a.end && b.start === b.end && a.start === b.start;
}

/**
 * Collect every pair of suggestions whose ranges collide.
 *
 * @param accepted - Accepted suggestions in input order.
 * @returns Pairs of ids, in input order.
 */
function findConflicts(
  accepted: readonly AcceptedSuggestion[],
): [string, string][] {
  const conflicts: [string, string][] = [];
  for (let i = 0; i < accepted.length; i += 1) {
    for (let j = i + 1; j < accepted.length; j += 1) {
      if (overlaps(accepted[i], accepted[j])) {
        conflicts.push([accepted[i].id, accepted[j].id]);
      }
    }
  }
  return conflicts;
}

/**
 * List ids whose current text no longer equals the accepted `exact`.
 *
 * @param text - Current file text.
 * @param accepted - Accepted suggestions.
 * @returns Ids that cannot be applied against this text.
 */
function findOutdated(
  text: string,
  accepted: readonly AcceptedSuggestion[],
): string[] {
  return accepted
    .filter((item) => cpSlice(text, item.start, item.end) !== item.exact)
    .map((item) => item.id);
}

/**
 * Apply accepted suggestions to raw file text in one pass.
 *
 * Each suggestion must still match the current text; overlapping ranges
 * block the whole batch. When everything is valid the suggestions are
 * spliced in descending start order so earlier offsets stay valid.
 *
 * @param text - Current raw file text.
 * @param accepted - Accepted suggestions with code-point offsets.
 * @returns The rewritten text, or the conflicts and outdated ids.
 */
export function applyAccepted(
  text: string,
  accepted: readonly AcceptedSuggestion[],
): ApplyResult {
  const conflicts = findConflicts(accepted);
  const outdated = findOutdated(text, accepted);
  if (conflicts.length > 0 || outdated.length > 0) {
    return { ok: false, conflicts, outdated };
  }

  const points = toCodePoints(text);
  const ordered = [...accepted].sort((a, b) => b.start - a.start);
  for (const item of ordered) {
    points.splice(
      item.start,
      item.end - item.start,
      ...toCodePoints(item.replace),
    );
  }
  return { ok: true, text: points.join('') };
}
