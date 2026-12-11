import type { ReviewRound } from './rounds';
import type { ReviewDecision } from './session-io';
import type { Thread } from './threads';

/** Optional narrowing applied before a bulk decision. */
export interface BulkFilters {
  /** Only threads authored by this GitHub login (case-insensitive). */
  reviewer?: string;
  /** Only threads anchored in this repository path. */
  file?: string;
  /** Only threads created inside this review round. */
  round?: ReviewRound;
}

/** Threads selected by a bulk decision, plus those it could not include. */
export interface BulkResult {
  /** Ids of the threads the actor may decide, in input order. */
  ids: string[];
  /** Ids of suggestions skipped because they overlap a selected one. */
  skipped: string[];
}

/**
 * Predicate telling whether the actor may record a decision on a thread.
 *
 * The actor is closed over by the caller; bulk selection only forwards the
 * candidate thread and the decision being applied.
 */
export type BulkDecider = (
  thread: Thread,
  decision: ReviewDecision,
) => boolean;

/**
 * Convert a compact session file timestamp to milliseconds since the epoch.
 *
 * @param timestamp - UTC timestamp in `YYYYMMDD-HHmmss` form.
 * @returns The instant in milliseconds, or `NaN` when unparseable.
 */
function parseSessionTimestamp(timestamp: string): number {
  const match = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(
    timestamp,
  );
  if (match === null) {
    return Number.NaN;
  }
  return Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6]),
  );
}

/**
 * Decide whether a thread was created inside a round.
 *
 * Threads belong to the half-open interval `[round.start, round.end)`, where
 * a missing end means the round is still the latest one.
 *
 * @param thread - Folded thread to place.
 * @param round - Round providing the interval bounds.
 * @returns `true` when the thread's `at` falls inside the round.
 */
function insideRound(thread: Thread, round: ReviewRound): boolean {
  const start = parseSessionTimestamp(round.start);
  const end =
    round.end !== null ? parseSessionTimestamp(round.end) : null;
  const at = Date.parse(thread.at);
  if (Number.isNaN(at) || at < start) {
    return false;
  }
  return end === null || at < end;
}

/**
 * Decide whether a thread passes the reviewer, file and round filters.
 *
 * @param thread - Candidate thread.
 * @param filters - Narrowing requested by the caller.
 * @returns `true` when every supplied filter matches the thread.
 */
function matchesFilters(thread: Thread, filters: BulkFilters): boolean {
  if (
    filters.reviewer !== undefined &&
    thread.author.toLowerCase() !== filters.reviewer.toLowerCase()
  ) {
    return false;
  }
  if (filters.file !== undefined && thread.file !== filters.file) {
    return false;
  }
  if (filters.round !== undefined && !insideRound(thread, filters.round)) {
    return false;
  }
  return true;
}

/**
 * Decide whether two anchored suggestions collide.
 *
 * Ranges overlap when `a.start < b.end && b.start < a.end`; two zero-length
 * insertions at the same point also collide. Suggestions without a complete
 * range never collide.
 *
 * @param a - First suggestion.
 * @param b - Second suggestion.
 * @returns `true` when the two suggestions cannot be accepted together.
 */
function overlaps(a: Thread, b: Thread): boolean {
  if (
    a.start === undefined ||
    a.end === undefined ||
    b.start === undefined ||
    b.end === undefined
  ) {
    return false;
  }
  if (a.start < b.end && b.start < a.end) {
    return true;
  }
  return a.start === a.end && b.start === b.end && a.start === b.start;
}

/**
 * Select the threads a bulk decision should target.
 *
 * Only open, non-retracted threads the actor may decide are considered.
 * When accepting suggestions, a suggestion that overlaps an already selected
 * suggestion in the same file is reported as skipped instead of selected.
 *
 * @param threads - Threads folded from the manuscript's review sessions.
 * @param filters - Optional reviewer, file and round narrowing.
 * @param decision - Decision the actor wants to record on every target.
 * @param decide - Predicate telling whether the actor may record the decision.
 * @returns The selected ids and the ids skipped because of overlap.
 */
export function bulkTargets(
  threads: readonly Thread[],
  filters: BulkFilters,
  decision: ReviewDecision,
  decide: BulkDecider,
): BulkResult {
  const ids: string[] = [];
  const skipped: string[] = [];
  const selected: Thread[] = [];

  for (const thread of threads) {
    if (thread.state !== 'open' || thread.retracted === true) {
      continue;
    }
    if (!matchesFilters(thread, filters) || !decide(thread, decision)) {
      continue;
    }
    if (decision === 'accepted' && thread.kind === 'suggestion') {
      const collides = selected.some(
        (other) =>
          other.kind === 'suggestion' &&
          other.file === thread.file &&
          overlaps(other, thread),
      );
      if (collides) {
        skipped.push(thread.id);
        continue;
      }
    }
    ids.push(thread.id);
    selected.push(thread);
  }

  return { ids, skipped };
}
