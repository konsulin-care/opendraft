import type { ReviewDecision } from './session-io';
import type { Thread, ThreadState } from './threads';

/** Final suggestion states that no later decision can change. */
const FINAL_STATES: ReadonlySet<ThreadState> = new Set<ThreadState>([
  'accepted',
  'rejected',
  'withdrawn',
  'addressed',
]);

/**
 * Tell whether a suggestion state is final.
 *
 * @param state - Folded suggestion state.
 * @returns `true` when later decisions must not change the state.
 */
function isFinal(state: ThreadState): boolean {
  return FINAL_STATES.has(state);
}

/**
 * Apply one authorized decision to a thread.
 *
 * Comment threads toggle between open and resolved. Suggestion threads move
 * from open to accepted, rejected, withdrawn or addressed; those states are
 * final, so later decisions leave the thread unchanged. An acceptance or an
 * addressed suggestion records the commit that applied it when one is given.
 *
 * @param thread - Thread being folded.
 * @param decision - Decision to apply.
 * @param commit - Commit recorded with an acceptance or addressing.
 * @param allowed - Whether the responder may record the decision.
 * @returns `true` when the decision changed the thread state.
 */
export function applyDecision(
  thread: Thread,
  decision: ReviewDecision,
  commit: string | undefined,
  allowed: boolean,
): boolean {
  if (!allowed) return false;
  if (thread.kind === 'comment') {
    if (decision === 'resolved') {
      thread.state = 'resolved';
      return true;
    }
    if (decision === 'reopened') {
      thread.state = 'open';
      return true;
    }
    return false;
  }
  if (isFinal(thread.state)) return false;
  if (decision === 'accepted') {
    thread.state = 'accepted';
    if (commit !== undefined) thread.commit = commit;
    return true;
  }
  if (decision === 'rejected') {
    thread.state = 'rejected';
    return true;
  }
  if (decision === 'withdrawn') {
    thread.state = 'withdrawn';
    return true;
  }
  if (decision === 'addressed') {
    thread.state = 'addressed';
    if (commit !== undefined) thread.commit = commit;
    return true;
  }
  return false;
}
