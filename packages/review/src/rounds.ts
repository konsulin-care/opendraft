import { matchesReviewer } from './reviewer-match';
import { parseSessionFileName } from './session-file';
import type { FoldSession } from './threads';
import type { ReviewVerdict } from './session-io';

/** One review round, opened by a session carrying a review request. */
export interface ReviewRound {
  /** Round number, starting at 1. */
  index: number;
  /** Path of the session file that opened the round. */
  path: string;
  /** GitHub login of the reviewer who opened the round. */
  author: string;
  /** Default base commit SHA of the opening session. */
  base: string;
  /** File timestamp of the opening session, `YYYYMMDD-HHmmss`. */
  start: string;
  /** File timestamp of the next round, or `null` for the latest round. */
  end: string | null;
  /** Named reviewers requested for the round. */
  reviewers: string[];
  /** Optional due date in `YYYY-MM-DD` form. */
  due?: string;
  /** Optional message accompanying the request. */
  message?: string;
  /** Paths of the session files belonging to the round. */
  sessions: string[];
  /** Latest verdict per login or transcribed `from` name within the round. */
  verdicts: Record<string, ReviewVerdict>;
  /** Named reviewers without an approve or changes-requested verdict. */
  awaiting: string[];
  /** `true` when the due date passed and someone is still awaiting. */
  overdue: boolean;
}

/** A session file with its parsed file name parts, ready for folding. */
interface ParsedSession {
  path: string;
  timestamp: string;
  login: string;
  source: FoldSession;
}

/** A round being folded, plus the verdict keys that came from `from` names. */
interface RoundDraft {
  round: ReviewRound;
  fromKeys: Set<string>;
}

/**
 * Parse and sort session files by their file timestamp.
 *
 * Sessions whose path is not a review session file name are dropped.
 *
 * @param sessions - Sessions to order.
 * @returns Parsed sessions in ascending timestamp order.
 */
function parseSessions(sessions: readonly FoldSession[]): ParsedSession[] {
  const parsed: ParsedSession[] = [];
  for (const source of sessions) {
    const name = parseSessionFileName(source.path);
    if (name === null) {
      continue;
    }
    parsed.push({
      path: source.path,
      timestamp: name.timestamp,
      login: name.login,
      source,
    });
  }
  return parsed.sort((left, right) =>
    left.timestamp.localeCompare(right.timestamp),
  );
}

/**
 * Convert a `YYYY-MM-DD` due date to the UTC end of that day.
 *
 * @param due - Due date in `YYYY-MM-DD` form.
 * @returns The last instant of the day, or `null` when unparseable.
 */
function dueDeadline(due: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due);
  if (match === null) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return Date.UTC(year, month - 1, day, 23, 59, 59, 999);
}

/**
 * Open a fresh round at a session carrying a review request.
 *
 * @param parsed - Parsed request session.
 * @param index - One-based round number.
 * @returns The new round, with session and verdict collections empty.
 */
function openRound(parsed: ParsedSession, index: number): ReviewRound {
  const { request } = parsed.source.session;
  return {
    index,
    path: parsed.path,
    author: parsed.login,
    base: parsed.source.session.base,
    start: parsed.timestamp,
    end: null,
    reviewers: [...(request?.reviewers ?? [])],
    ...(request?.due !== undefined ? { due: request.due } : {}),
    ...(request?.message !== undefined ? { message: request.message } : {}),
    sessions: [],
    verdicts: {},
    awaiting: [],
    overdue: false,
  };
}

/**
 * List the named reviewers still awaiting a decisive verdict.
 *
 * @param round - Round whose reviewers and verdicts are inspected.
 * @param fromKeys - Verdict keys that came from a session `from` name.
 * @returns Original reviewer entries without a decisive verdict match.
 */
function awaitingReviewers(
  round: ReviewRound,
  fromKeys: ReadonlySet<string>,
): string[] {
  return round.reviewers.filter((reviewer) => {
    for (const [key, verdict] of Object.entries(round.verdicts)) {
      if (verdict !== 'approve' && verdict !== 'changes-requested') {
        continue;
      }
      if (matchesReviewer(reviewer, { key, from: fromKeys.has(key) })) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Fill in the closing facts of a round: its end, awaiting list and overdue flag.
 *
 * @param draft - Round draft to finalize.
 * @param end - Start timestamp of the next round, or `null` for the latest.
 * @param now - Instant used to decide whether the round is overdue.
 * @returns A finalized copy of the round.
 */
function closeRound(
  draft: RoundDraft,
  end: string | null,
  now: Date,
): ReviewRound {
  const { round, fromKeys } = draft;
  const awaiting = awaitingReviewers(round, fromKeys);
  const deadline = round.due !== undefined ? dueDeadline(round.due) : null;
  const overdue =
    deadline !== null && awaiting.length > 0 && now.getTime() > deadline;
  return { ...round, end, awaiting, overdue };
}

/**
 * Fold review sessions into rounds opened by review requests.
 *
 * A round starts at each session carrying `request`, ordered by session file
 * timestamp; later sessions belong to the latest round started at or before
 * them. Verdicts reset at each round.
 *
 * @param sessions - All sessions of a manuscript, in any order.
 * @param now - Instant used to decide whether a round is overdue.
 * @returns Rounds in ascending start order.
 */
export function foldRounds(
  sessions: readonly FoldSession[],
  now: Date,
): ReviewRound[] {
  const drafts: RoundDraft[] = [];

  for (const parsed of parseSessions(sessions)) {
    const { session } = parsed.source;
    if (session.request !== undefined) {
      drafts.push({
        round: openRound(parsed, drafts.length + 1),
        fromKeys: new Set<string>(),
      });
    }

    const draft = drafts[drafts.length - 1];
    if (draft === undefined) {
      continue;
    }
    draft.round.sessions.push(parsed.path);
    if (session.verdict !== undefined) {
      const key = session.from ?? parsed.login;
      if (session.from !== undefined) {
        draft.fromKeys.add(key);
      }
      draft.round.verdicts[key] = session.verdict;
    }
  }

  return drafts.map((draft, position) => {
    const next = drafts[position + 1];
    return closeRound(
      draft,
      next !== undefined ? next.round.start : null,
      now,
    );
  });
}
