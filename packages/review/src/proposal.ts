import type { Thread } from './threads';

/**
 * Select the threads that belong to a pull request proposal.
 *
 * A thread belongs to a proposal when its effective base — the item base
 * override or the session base, as folded into `thread.base` — is one of the
 * commits of the proposal.
 *
 * @param threads - Threads folded from the manuscript's review sessions.
 * @param commitShas - Commit SHAs that make up the proposal.
 * @returns Threads whose effective base is in `commitShas`, input order kept.
 */
export function threadsForProposal(
  threads: readonly Thread[],
  commitShas: ReadonlySet<string>,
): Thread[] {
  return threads.filter((thread) => commitShas.has(thread.base));
}

/**
 * Count the threads that are still open.
 *
 * Resolved, accepted and rejected threads are final and not counted.
 *
 * @param threads - Threads folded from the manuscript's review sessions.
 * @returns Number of threads whose state is `open`.
 */
export function openThreadCount(threads: readonly Thread[]): number {
  return threads.filter((thread) => thread.state === 'open').length;
}

/**
 * Count the replies whose decision only awaits the merge.
 *
 * A push-gated decision made in a pending session is recorded with
 * `pending: true`; it takes effect once the proposal is merged.
 *
 * @param threads - Threads folded from the manuscript's review sessions.
 * @returns Number of replies across `threads` with `pending` set to true.
 */
export function pendingDecisionCount(threads: readonly Thread[]): number {
  return threads.reduce(
    (total, thread) => total + thread.replies.filter((reply) => reply.pending === true).length,
    0,
  );
}
