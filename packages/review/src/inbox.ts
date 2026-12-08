import { roundReadiness } from './readiness';
import type { ReviewRound } from './rounds';
import type { Thread } from './threads';

/** A manuscript with its folded review rounds and threads. */
export interface InboxManuscript {
  /** Manuscript identifier. */
  id: string;
  /** Rounds folded from the manuscript's review sessions. */
  rounds: ReviewRound[];
  /** Threads folded from the manuscript's review sessions. */
  threads: Thread[];
}

/** Why a round appears in a viewer's inbox. */
export type InboxKind = 'review' | 'revise';

/** One inbox entry for a manuscript's latest round. */
export interface InboxEntry {
  /** Manuscript identifier. */
  manuscriptId: string;
  /** One-based index of the latest round. */
  roundIndex: number;
  /** Why the round is listed: awaiting the viewer, or awaiting its author. */
  kind: InboxKind;
  /** Optional due date in `YYYY-MM-DD` form. */
  due?: string;
  /** `true` when the due date passed and reviewers are still awaiting. */
  overdue: boolean;
  /** Open, non-retracted threads created inside the round. */
  openPoints: number;
}

/**
 * Tell whether the viewer is awaited as a reviewer in a round.
 *
 * The viewer's GitHub login matches an awaiting entry of the form `@login`,
 * case-insensitively. Bare display names name transcribed reviewers and never
 * match a login.
 *
 * @param round - Latest round to inspect.
 * @param login - GitHub login of the viewer.
 * @returns `true` when the round awaits the viewer's verdict.
 */
function awaitsLogin(round: ReviewRound, login: string): boolean {
  const wanted = login.toLowerCase();
  return round.awaiting.some(
    (entry) => entry.startsWith('@') && entry.slice(1).toLowerCase() === wanted,
  );
}

/**
 * Decide whether a manuscript's latest round belongs in the viewer's inbox.
 *
 * A round is listed for the viewer as `review` when it awaits their verdict,
 * and as `revise` when the viewer is its author and it needs revision. A round
 * without a request yields no entry.
 *
 * @param manuscript - Manuscript to inspect.
 * @param login - GitHub login of the viewer.
 * @returns The inbox entry, or `null` when no round awaits the viewer.
 */
function inboxEntry(
  manuscript: InboxManuscript,
  login: string,
): InboxEntry | null {
  const round = manuscript.rounds[manuscript.rounds.length - 1];
  if (round === undefined) {
    return null;
  }
  const readiness = roundReadiness(round, manuscript.threads);
  const wantsRevision =
    round.author.toLowerCase() === login.toLowerCase() &&
    (readiness.revisionNeeded || readiness.openPoints > 0);
  const kind: InboxKind | null = wantsRevision
    ? 'revise'
    : awaitsLogin(round, login)
      ? 'review'
      : null;
  if (kind === null) {
    return null;
  }
  return {
    manuscriptId: manuscript.id,
    roundIndex: round.index,
    kind,
    ...(round.due !== undefined ? { due: round.due } : {}),
    overdue: round.overdue,
    openPoints: readiness.openPoints,
  };
}

/**
 * Compare two inbox entries for display order.
 *
 * Overdue entries come first, then entries by due date ascending with undated
 * entries last, and finally by manuscript identifier.
 *
 * @param left - First entry.
 * @param right - Second entry.
 * @returns Negative when `left` sorts first, positive when `right` does.
 */
function compareEntries(left: InboxEntry, right: InboxEntry): number {
  if (left.overdue !== right.overdue) {
    return left.overdue ? -1 : 1;
  }
  if (left.due !== right.due) {
    if (left.due === undefined) {
      return 1;
    }
    if (right.due === undefined) {
      return -1;
    }
    return left.due.localeCompare(right.due);
  }
  return left.manuscriptId.localeCompare(right.manuscriptId);
}

/**
 * List the rounds that await a viewer across manuscripts.
 *
 * Only each manuscript's latest round is considered. A round is listed when it
 * awaits the viewer's verdict (`review`) or, for the round author, when it
 * still needs revision (`revise`). Entries are sorted overdue first, then by
 * due date ascending, then by manuscript identifier.
 *
 * @param manuscripts - Manuscripts with their folded rounds and threads.
 * @param login - GitHub login of the viewer.
 * @param now - Instant used for any time-dependent readiness decisions.
 * @returns Sorted inbox entries.
 */
export function reviewInbox(
  manuscripts: readonly InboxManuscript[],
  login: string,
  now: Date,
): InboxEntry[] {
  void now;
  return manuscripts
    .map((manuscript) => inboxEntry(manuscript, login))
    .filter((entry): entry is InboxEntry => entry !== null)
    .sort(compareEntries);
}
