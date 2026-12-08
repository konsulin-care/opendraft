import type { ReviewRound, Thread } from '@opendraft/review';
import { readerCompareHref, readerPullHref } from '../reader/route-refs';

/** Counts of the round's points, split by resolved and still open. */
export interface HandoffPointCounts {
  /** Points whose thread reached a non-open state. */
  resolved: number;
  /** Points whose thread is still open. */
  open: number;
}

/** Input describing the review round handoff message. */
export interface HandoffMessageInput {
  /** Absolute site origin, such as `https://publish.example.tld`. */
  origin: string;
  /** Repository owner. */
  owner: string;
  /** Repository name. */
  repo: string;
  /** Optional manuscript id carried as the reader `manuscript` query. */
  manuscript?: string;
  /** Pull request number when the round already has one. */
  pull?: number;
  /** Base ref used for a compare link when there is no pull request. */
  base?: string;
  /** Head ref compared against `base`. */
  head?: string;
  /** Round number, starting at 1. */
  roundIndex: number;
  /** Requested reviewers, either `@login` or a display name. */
  reviewers: readonly string[];
  /** Optional due date in `YYYY-MM-DD` form. */
  due?: string;
  /** Optional free-text note for the reviewers. */
  message?: string;
  /** Optional resolved and open point counts. */
  counts?: HandoffPointCounts;
}

/**
 * Strip trailing slashes from the site origin.
 *
 * @param origin - Absolute site origin.
 * @returns The origin without a trailing slash.
 */
function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, '');
}

/**
 * Build the reader link for a round.
 *
 * A pull request link wins; otherwise a compare link when `base` is known;
 * otherwise the repository root.
 *
 * @param input - Handoff input providing refs and route parts.
 * @returns The absolute reader URL.
 */
function handoffLink(input: HandoffMessageInput): string {
  const origin = normalizeOrigin(input.origin);
  if (input.pull !== undefined) {
    return `${origin}${readerPullHref(input.owner, input.repo, input.pull, input.manuscript)}`;
  }
  if (input.base !== undefined) {
    const route = {
      owner: input.owner,
      repo: input.repo,
      manuscript: input.manuscript,
    };
    return `${origin}${readerCompareHref(route, input.base, input.head)}`;
  }
  return `${origin}/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}`;
}

/**
 * Build the plain-text handoff message shown by the request dialog.
 *
 * @param input - Round, route and optional counts of the request.
 * @returns The message lines joined by newlines.
 */
export function buildHandoffMessage(input: HandoffMessageInput): string {
  const lines = [`Round ${input.roundIndex} review request`, handoffLink(input)];
  if (input.reviewers.length > 0) {
    lines.push(`Reviewers: ${input.reviewers.join(', ')}`);
  }
  if (input.counts !== undefined) {
    const total = input.counts.resolved + input.counts.open;
    lines.push(`${total} points: ${input.counts.resolved} resolved, ${input.counts.open} open`);
  }
  if (input.due !== undefined) {
    lines.push(`Due ${input.due}`);
  }
  if (input.message !== undefined) {
    lines.push(input.message);
  }
  return lines.join('\n');
}

/**
 * Convert a compact session file timestamp to milliseconds since the epoch.
 *
 * @param timestamp - UTC timestamp in `YYYYMMDD-HHmmss` form.
 * @returns The instant in milliseconds, or `NaN` when unparseable.
 */
function parseSessionTimestamp(timestamp: string): number {
  const match = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(timestamp);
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
 * Count the points of a round, split into resolved and open.
 *
 * Threads inside the half-open `[round.start, round.end)` interval and not
 * retracted are counted; the ones folded to `open` stay open, every other
 * state counts as resolved.
 *
 * @param round - Round providing the time interval.
 * @param threads - Threads folded from the manuscript's review sessions.
 * @returns The resolved and open point counts.
 */
export function roundPointCounts(
  round: ReviewRound,
  threads: readonly Thread[],
): HandoffPointCounts {
  const start = parseSessionTimestamp(round.start);
  const end = round.end !== null ? parseSessionTimestamp(round.end) : null;
  const counts: HandoffPointCounts = { resolved: 0, open: 0 };
  for (const thread of threads) {
    if (thread.retracted === true) continue;
    const at = Date.parse(thread.at);
    if (Number.isNaN(at) || at < start) continue;
    if (end !== null && !(at < end)) continue;
    if (thread.state === 'open') {
      counts.open += 1;
    } else {
      counts.resolved += 1;
    }
  }
  return counts;
}
