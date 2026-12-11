/**
 * Build the grouped, filtered review-thread list of the reader sidebar.
 *
 * Threads are folded elsewhere; this module only decides what the current
 * filter shows and how the visible threads group by manuscript block. Groups
 * follow the manuscript block order, threads inside a group follow their
 * position in the text, and manuscript-level ("general") threads come last.
 */

import type { Thread, ThreadState } from '@opendraft/review';

/** A thread plus the display-only state derived from anchoring. */
export interface ViewThread extends Thread {
  /** True when the anchor could only be approximated. */
  outdated?: boolean;
}

/** Options of {@link buildThreadView}. */
export interface ThreadViewOptions {
  /** Custom predicate selecting visible threads; defaults to non-closed ones. */
  match?: (thread: ViewThread) => boolean;
  /** Login of the viewer. */
  me: string;
  /** Manuscript block paths in reading order. */
  blockOrder: readonly string[];
}

/** One block of the review list; `general` holds manuscript-level threads. */
export interface ThreadGroup {
  /** Manuscript-relative block path, or `general`. */
  key: string;
  /** Visible threads of the group, in reading order. */
  threads: ViewThread[];
}

/** Progress counters over every thread, independent of the active filter. */
export interface ThreadViewCounts {
  /** Threads whose state is still open. */
  open: number;
  /** All threads, whatever their state. */
  total: number;
}

/** Result of {@link buildThreadView}. */
export interface ThreadView {
  /** Non-empty groups only, in manuscript order. */
  groups: ThreadGroup[];
  /** Progress counters of the manuscript. */
  counts: ThreadViewCounts;
}

/** Key of the group that collects threads without a block anchor. */
export const GENERAL_GROUP = 'general';

/** Thread states that count as closed across review surfaces. */
export const CLOSED_STATES: ReadonlySet<ThreadState> = new Set<ThreadState>([
  'resolved',
  'accepted',
  'rejected',
  'withdrawn',
  'addressed',
]);

/**
 * Key of the group a thread belongs to.
 *
 * @param thread - Thread to place.
 * @returns Block path, or `general` for manuscript-level threads.
 */
function groupKey(thread: ViewThread): string {
  return thread.file ?? GENERAL_GROUP;
}

/**
 * Numeric sort rank of a group key.
 *
 * Known blocks use their index in `blockOrder`; unknown block files follow the
 * known ones in path order; `general` always ranks last.
 *
 * @param key - Group key.
 * @param blockOrder - Manuscript block paths in reading order.
 * @returns Rank used to order groups.
 */
function groupRank(key: string, blockOrder: readonly string[]): number {
  if (key === GENERAL_GROUP) return blockOrder.length + 1;
  const index = blockOrder.indexOf(key);
  return index === -1 ? blockOrder.length : index;
}

/**
 * Compare two group keys by rank, then path.
 *
 * @param a - First group key.
 * @param b - Second group key.
 * @param blockOrder - Manuscript block paths in reading order.
 * @returns Negative, zero or positive comparison result.
 */
function compareGroups(a: string, b: string, blockOrder: readonly string[]): number {
  const delta = groupRank(a, blockOrder) - groupRank(b, blockOrder);
  if (delta !== 0) return delta;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Compare two threads by their position inside one group.
 *
 * Text-anchored threads precede block-level threads; within the same level the
 * offset decides, then the creation time and finally the id for stability.
 *
 * @param a - First thread.
 * @param b - Second thread.
 * @returns Negative, zero or positive comparison result.
 */
function compareThreads(a: ViewThread, b: ViewThread): number {
  const aText = a.start !== undefined ? 0 : 1;
  const bText = b.start !== undefined ? 0 : 1;
  if (aText !== bText) return aText - bText;
  const aStart = a.start ?? 0;
  const bStart = b.start ?? 0;
  if (aStart !== bStart) return aStart - bStart;
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Group visible threads by block, in manuscript then reading order.
 *
 * @param threads - Visible threads.
 * @param blockOrder - Manuscript block paths in reading order.
 * @returns Non-empty groups, sorted.
 */
function groupThreads(
  threads: readonly ViewThread[],
  blockOrder: readonly string[],
): ThreadGroup[] {
  const buckets = new Map<string, ViewThread[]>();
  for (const thread of threads) {
    const key = groupKey(thread);
    const bucket = buckets.get(key);
    if (bucket === undefined) buckets.set(key, [thread]);
    else bucket.push(thread);
  }
  return [...buckets.keys()]
    .sort((a, b) => compareGroups(a, b, blockOrder))
    .map((key) => ({ key, threads: (buckets.get(key) ?? []).sort(compareThreads) }));
}

/**
 * Count open and total threads.
 *
 * @param threads - All threads of the manuscript.
 * @returns Progress counters.
 */
function countThreads(threads: readonly ViewThread[]): ThreadViewCounts {
  const current = threads.filter((thread) => thread.retracted !== true);
  return {
    open: current.filter((thread) => thread.state === 'open').length,
    total: current.length,
  };
}

/**
 * Count the threads still needing review attention.
 *
 * Open comments and open suggestions both count. Resolved, accepted and
 * rejected threads are final, and an open thread whose anchor is outdated no
 * longer points at the text it reviewed, so neither counts. Retracted threads
 * are no longer content the viewer authored and never count.
 *
 * @param threads - Folded threads, including their display-only anchor state.
 * @returns Number of open, still-anchored threads.
 */
export function countCurrentOpen(threads: readonly ViewThread[]): number {
  return threads.filter(
    (thread) =>
      thread.retracted !== true && thread.state === 'open' && thread.outdated !== true,
  ).length;
}

/**
 * Build the grouped, filtered review list.
 *
 * Counts always cover every thread, so progress stays stable while filters
 * change. Groups contain only visible threads. Without a match predicate,
 * retracted threads and threads in a closed state are hidden.
 *
 * @param threads - All folded threads of the manuscript.
 * @param options - Optional match predicate, viewer and block order.
 * @returns Visible groups plus the progress counters.
 */
export function buildThreadView(
  threads: readonly ViewThread[],
  options: ThreadViewOptions,
): ThreadView {
  const visible = threads.filter((thread) => {
    if (thread.retracted === true) return false;
    return options.match !== undefined
      ? options.match(thread)
      : !CLOSED_STATES.has(thread.state);
  });
  return {
    groups: groupThreads(visible, options.blockOrder),
    counts: countThreads(threads),
  };
}
