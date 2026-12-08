import type { ReviewRound } from './rounds';
import type { Thread } from './threads';

/** Readiness facts for one review round. */
export interface RoundReadiness {
  /** Open, non-retracted threads created inside the round. */
  openPoints: number;
  /** Reviewers whose latest verdict in the round is `approve`. */
  approvedBy: string[];
  /** `true` when any latest verdict in the round requests changes. */
  revisionNeeded: boolean;
  /** `true` when the round can be accepted as it stands. */
  ready: boolean;
}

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
 * @param start - Start instant of the round, in milliseconds.
 * @param end - End instant of the round, or `null` for the latest round.
 * @returns `true` when the thread's `at` falls inside the round.
 */
function insideRound(thread: Thread, start: number, end: number | null): boolean {
  const at = Date.parse(thread.at);
  if (Number.isNaN(at) || at < start) {
    return false;
  }
  return end === null || at < end;
}

/**
 * Summarize how ready a review round is for acceptance.
 *
 * Open points are the open, non-retracted threads created inside the round.
 * The round needs revision when any reviewer's latest verdict in it requests
 * changes. It is ready only when nobody is awaiting, no verdict requests
 * changes and no thread remains open.
 *
 * @param round - Folded review round to inspect.
 * @param threads - Threads folded from the manuscript's review sessions.
 * @returns The round's openness, approvals, revision need and readiness.
 */
export function roundReadiness(
  round: ReviewRound,
  threads: readonly Thread[],
): RoundReadiness {
  const start = parseSessionTimestamp(round.start);
  const end =
    round.end !== null ? parseSessionTimestamp(round.end) : null;
  const openPoints = threads.filter(
    (thread) =>
      thread.state === 'open' &&
      thread.retracted !== true &&
      insideRound(thread, start, end),
  ).length;
  const approvedBy = Object.entries(round.verdicts)
    .filter(([, verdict]) => verdict === 'approve')
    .map(([login]) => login);
  const revisionNeeded = Object.values(round.verdicts).includes(
    'changes-requested',
  );
  const ready =
    round.awaiting.length === 0 && !revisionNeeded && openPoints === 0;
  return { openPoints, approvedBy, revisionNeeded, ready };
}
