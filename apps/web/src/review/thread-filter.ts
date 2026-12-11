/**
 * Multi-select review filter model of the reader sidebar.
 *
 * A filter is a set of option groups. Options inside a group combine with OR,
 * groups combine with AND, and an empty group means "any". The default shows
 * open threads only.
 */

import { threadMentions } from '@opendraft/review';
import type { ReviewRound, ThreadKind } from '@opendraft/review';

import { CLOSED_STATES, GENERAL_GROUP } from './thread-view';
import type { ViewThread } from './thread-view';

/** Status bucket selectable in the status group. */
export type StatusOption = 'open' | 'accepted' | 'rejected' | 'resolved' | 'outdated';

/** Everything the sidebar filter can narrow. */
export interface ThreadFilterSet {
  /** Status buckets; OR; empty = any status. */
  status: StatusOption[];
  /** Thread kinds; OR; empty = any kind. */
  kinds: ThreadKind[];
  /** People conditions; OR across the three; none set = any author. */
  people: { mine: boolean; mentions: boolean; reviewers: string[] };
  /** Block paths (or `general`); OR; empty = any section. */
  sections: string[];
  /** Round index; null = any round. */
  round: number | null;
}

/** Filter applied when the sidebar opens: open threads only. */
export const DEFAULT_FILTER: ThreadFilterSet = {
  status: ['open'],
  kinds: [],
  people: { mine: false, mentions: false, reviewers: [] },
  sections: [],
  round: null,
};

/** Context a filter needs beyond the thread itself. */
export interface FilterContext {
  /** Login of the viewer, used by the mine and mentions options. */
  me: string;
  /** Rounds whose windows the round filter tests. */
  rounds: readonly ReviewRound[];
}

/**
 * Person who started a thread: the transcribed name when present.
 *
 * @param thread - Thread whose starter is read.
 * @returns Transcribed `from` name, or the author login.
 */
export function reviewerName(thread: ViewThread): string {
  return thread.from ?? thread.author;
}

/**
 * Parse a compact UTC session timestamp.
 *
 * @param stamp - Timestamp in `YYYYMMDD-HHmmss` form.
 * @returns Milliseconds since the epoch.
 */
function parseStamp(stamp: string): number {
  const iso = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}Z`;
  return Date.parse(iso);
}

/**
 * Test a thread state against one status bucket.
 *
 * @param thread - Thread being tested.
 * @param status - Selected status bucket.
 * @returns True when the thread belongs to the bucket.
 */
function matchesStatus(thread: ViewThread, status: StatusOption): boolean {
  const state = thread.state;
  switch (status) {
    case 'open':
      return state === 'open';
    case 'outdated':
      return state === 'open' && thread.outdated === true;
    case 'resolved':
      return CLOSED_STATES.has(state) && state !== 'accepted' && state !== 'rejected';
    case 'accepted':
      return state === 'accepted';
    case 'rejected':
      return state === 'rejected';
  }
}

/**
 * Test the status group; an empty group matches every non-retracted state.
 *
 * @param thread - Thread being tested.
 * @param statuses - Selected status buckets.
 * @returns True when the thread passes the status group.
 */
function matchesStatuses(thread: ViewThread, statuses: readonly StatusOption[]): boolean {
  if (statuses.length === 0) return true;
  return statuses.some((status) => matchesStatus(thread, status));
}

/**
 * Test the people group; none selected matches any thread.
 *
 * @param thread - Thread being tested.
 * @param people - Selected people options.
 * @param me - Login of the viewer.
 * @returns True when the thread passes the people group.
 */
function matchesPeople(
  thread: ViewThread,
  people: ThreadFilterSet['people'],
  me: string,
): boolean {
  const conditions: boolean[] = [];
  if (people.mine) conditions.push(thread.author === me);
  if (people.mentions) conditions.push(threadMentions(thread, me));
  if (people.reviewers.length > 0) {
    conditions.push(people.reviewers.includes(reviewerName(thread)));
  }
  if (conditions.length === 0) return true;
  return conditions.some(Boolean);
}

/**
 * Test the round group against the thread creation time.
 *
 * @param thread - Thread being tested.
 * @param roundIndex - Selected round index, or null.
 * @param rounds - Known rounds.
 * @returns True when the thread was created inside the round window.
 */
function matchesRound(
  thread: ViewThread,
  roundIndex: number | null,
  rounds: readonly ReviewRound[],
): boolean {
  if (roundIndex === null) return true;
  const round = rounds.find((entry) => entry.index === roundIndex);
  if (round === undefined) return false;
  const at = Date.parse(thread.at);
  if (Number.isNaN(at) || at < parseStamp(round.start)) return false;
  return round.end === null || at < parseStamp(round.end);
}

/**
 * Decide whether a thread passes the whole filter.
 *
 * Retracted threads never match. Groups combine with AND, options inside a
 * group with OR.
 *
 * @param thread - Thread being tested.
 * @param filter - Active filter set.
 * @param ctx - Viewer login and known rounds.
 * @returns True when the thread is visible under the filter.
 */
export function threadMatchesFilter(
  thread: ViewThread,
  filter: ThreadFilterSet,
  ctx: FilterContext,
): boolean {
  if (thread.retracted === true) return false;
  if (!matchesStatuses(thread, filter.status)) return false;
  if (filter.kinds.length > 0 && !filter.kinds.includes(thread.kind)) return false;
  if (!matchesPeople(thread, filter.people, ctx.me)) return false;
  if (filter.sections.length > 0) {
    const section = thread.file ?? GENERAL_GROUP;
    if (!filter.sections.includes(section)) return false;
  }
  return matchesRound(thread, filter.round, ctx.rounds);
}

/**
 * Count the selected options of a filter, for the badge on the Filter button.
 *
 * @param filter - Active filter set.
 * @returns Number of selected options across all groups.
 */
export function activeFilterCount(filter: ThreadFilterSet): number {
  const people = filter.people;
  return (
    filter.status.length +
    filter.kinds.length +
    (people.mine ? 1 : 0) +
    (people.mentions ? 1 : 0) +
    people.reviewers.length +
    filter.sections.length +
    (filter.round === null ? 0 : 1)
  );
}
