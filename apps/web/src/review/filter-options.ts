/**
 * Options offered by the multi-select filter groups of the review sidebar.
 *
 * Reviewers come from the thread starters, sections from the blocks that own
 * threads in manuscript order, and rounds from the round list once there is
 * more than one.
 */

import type { ReviewRound } from '@opendraft/review';

import { GENERAL_LABEL, headerLabel } from './review-panel-rows';
import { reviewerName } from './thread-filter';
import { GENERAL_GROUP } from './thread-view';
import type { ViewThread } from './thread-view';

/** One selectable filter option with its visible label. */
export interface FilterOption {
  /** Value stored in the filter set. */
  value: string;
  /** Label shown in the popover. */
  label: string;
}

/** One selectable round option. */
export interface RoundFilterOption {
  /** Round index stored in the filter set. */
  value: number;
  /** Label shown in the popover. */
  label: string;
}

/** Options of every filter group. */
export interface FilterOptions {
  /** Thread starters, Anonymous for the local handle. */
  reviewers: FilterOption[];
  /** Blocks owning threads, General last. */
  sections: FilterOption[];
  /** Rounds, empty when there is only one. */
  rounds: RoundFilterOption[];
}

/** Reserved login of anonymous local authors. */
const LOCAL_HANDLE = '_local';

/**
 * Collect the distinct reviewers of the non-retracted threads.
 *
 * @param threads - Threads shown in the sidebar.
 * @returns Sorted reviewer options with the local handle labelled Anonymous.
 */
function reviewerOptions(threads: readonly ViewThread[]): FilterOption[] {
  const names = new Set<string>();
  for (const thread of threads) {
    if (thread.retracted === true) continue;
    names.add(reviewerName(thread));
  }
  return [...names]
    .sort()
    .map((value) => ({ value, label: value === LOCAL_HANDLE ? 'Anonymous' : value }));
}

/**
 * Order section keys by manuscript order, then unknown paths, then General.
 *
 * @param keys - Distinct section keys with at least one thread.
 * @param blockOrder - Manuscript block paths in reading order.
 * @returns The keys in display order.
 */
function orderSections(keys: readonly string[], blockOrder: readonly string[]): string[] {
  const known: string[] = [];
  const unknown: string[] = [];
  for (const key of keys) {
    if (key === GENERAL_GROUP) continue;
    if (blockOrder.includes(key)) known.push(key);
    else unknown.push(key);
  }
  const rank = (key: string): number => blockOrder.indexOf(key);
  known.sort((left, right) => rank(left) - rank(right));
  unknown.sort();
  const ordered = [...known, ...unknown];
  if (keys.includes(GENERAL_GROUP)) ordered.push(GENERAL_GROUP);
  return ordered;
}

/**
 * Collect the distinct sections of the threads in display order.
 *
 * @param threads - Threads shown in the sidebar.
 * @param blockOrder - Manuscript block paths in reading order.
 * @returns Section options labelled by their readable header name.
 */
function sectionOptions(
  threads: readonly ViewThread[],
  blockOrder: readonly string[],
): FilterOption[] {
  const keys = new Set<string>();
  for (const thread of threads) keys.add(thread.file ?? GENERAL_GROUP);
  return orderSections([...keys], blockOrder).map((value) => ({
    value,
    label: value === GENERAL_GROUP ? GENERAL_LABEL : headerLabel(value),
  }));
}

/**
 * List the rounds once there is more than one.
 *
 * @param rounds - Known review rounds.
 * @returns One option per round, or an empty list for a single round.
 */
function roundOptions(rounds: readonly ReviewRound[]): RoundFilterOption[] {
  if (rounds.length < 2) return [];
  return rounds.map((round) => ({ value: round.index, label: `Round ${round.index}` }));
}

/**
 * Build the options of every filter group.
 *
 * @param threads - Threads shown in the sidebar.
 * @param blockOrder - Manuscript block paths in reading order.
 * @param rounds - Known review rounds.
 * @returns The reviewer, section and round options.
 */
export function filterOptions(
  threads: readonly ViewThread[],
  blockOrder: readonly string[],
  rounds: readonly ReviewRound[],
): FilterOptions {
  return {
    reviewers: reviewerOptions(threads),
    sections: sectionOptions(threads, blockOrder),
    rounds: roundOptions(rounds),
  };
}
