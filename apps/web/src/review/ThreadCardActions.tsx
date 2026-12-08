/**
 * Decision buttons of a review thread card.
 *
 * The actions follow the shared review policy: Accept/Reject need push access,
 * a suggestion author may withdraw its own open suggestion, an open suggestion
 * can be marked addressed by a pusher, and comments resolve or reopen for their
 * author or a pusher. Labels and DOM stay those of the former inline action
 * row so existing cards render unchanged.
 */

import { canDecide } from '@opendraft/review';
import type { PolicyThread, ReviewDecision } from '@opendraft/review';

import type { ViewThread } from './thread-view';

/** Props for {@link ThreadCardActions}. */
export interface ThreadCardActionsProps {
  /** Thread whose decisions are offered. */
  thread: ViewThread;
  /** GitHub login of the viewer, used by the decision policy. */
  viewer: string;
  /** Whether the viewer has push access to the repository. */
  canPush: boolean;
  /** Called with the thread id and the decision the viewer staged. */
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
}

/** Button labels of the decisions a card can offer. */
export const DECISION_LABELS: Record<ReviewDecision, string> = {
  accepted: 'Accept',
  rejected: 'Reject',
  resolved: 'Resolve',
  reopened: 'Reopen',
  withdrawn: 'Withdraw',
  addressed: 'Mark addressed',
  retracted: 'Retract',
};

const ACTIONS = 'flex flex-wrap gap-2 pt-1';
const PRIMARY_BUTTON =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900 disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY_BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50';

/**
 * Build the policy view of a thread for the current viewer.
 *
 * @param thread - Thread being decided.
 * @param viewer - GitHub login of the viewer.
 * @param canPush - Whether the viewer has push access.
 * @returns Actor and thread shapes accepted by {@link canDecide}.
 */
function policy(
  thread: ViewThread,
  viewer: string,
  canPush: boolean,
): { actor: { login: string; canPush: boolean }; subject: PolicyThread } {
  const actor = { login: viewer, canPush };
  const subject: PolicyThread = { author: thread.author, kind: thread.kind };
  return { actor, subject };
}

/**
 * Decisions the viewer may currently stage on a thread.
 *
 * Open suggestions offer accept, reject, withdraw (own suggestion) and mark
 * addressed (push access); comments offer resolve when open and reopen when
 * closed. The shared policy then narrows the list.
 *
 * @param thread - Thread being decided.
 * @param viewer - GitHub login of the viewer.
 * @param canPush - Whether the viewer has push access.
 * @returns Allowed decisions in display order.
 */
export function allowedDecisions(
  thread: ViewThread,
  viewer: string,
  canPush: boolean,
): ReviewDecision[] {
  const { actor, subject } = policy(thread, viewer, canPush);
  const open = thread.state === 'open';
  const candidates: ReviewDecision[] = [];
  if (thread.kind === 'suggestion' && open) {
    candidates.push('accepted', 'rejected', 'withdrawn', 'addressed');
  }
  if (thread.kind === 'comment') candidates.push(open ? 'resolved' : 'reopened');
  return candidates.filter((decision) => canDecide(actor, subject, decision));
}

/**
 * Render the decision buttons of a card.
 *
 * @param props - See {@link ThreadCardActionsProps}.
 * @returns The action row, or null when no decision is offered.
 */
export function ThreadCardActions({
  thread,
  viewer,
  canPush,
  onDecide,
}: ThreadCardActionsProps) {
  const decisions = allowedDecisions(thread, viewer, canPush);
  if (decisions.length === 0) return null;
  return (
    <div className={ACTIONS}>
      {decisions.map((decision) => (
        <button
          key={decision}
          type="button"
          className={decision === 'accepted' ? PRIMARY_BUTTON : SECONDARY_BUTTON}
          onClick={() => onDecide?.(thread.id, decision)}
        >
          {DECISION_LABELS[decision]}
        </button>
      ))}
    </div>
  );
}

export default ThreadCardActions;
