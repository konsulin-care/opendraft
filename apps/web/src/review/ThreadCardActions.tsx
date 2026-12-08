/**
 * Actions of a review thread card.
 *
 * The decision buttons follow the shared review policy: Accept/Reject need
 * push access, a suggestion author may withdraw its own open suggestion, an
 * open suggestion can be marked addressed by a pusher, and comments resolve or
 * reopen for their author or a pusher. A viewer may also edit or retract its
 * own thread root and replies through the surrounding review context, with an
 * inline editor and an `edited` marker. Labels and DOM stay those of the
 * former inline action row so existing cards render unchanged.
 */

import { useState } from 'react';

import { canDecide } from '@opendraft/review';
import type { PolicyThread, ResponseRevision, ReviewDecision } from '@opendraft/review';

import { useOptionalReviewContext } from './review-context';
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
const OWNED_ACTIONS = 'flex flex-wrap items-center gap-2 pt-1';
const EDITOR = 'flex w-full flex-col gap-2';
const EDIT_INPUT =
  'min-h-16 w-full resize-y rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-800 focus:border-black focus:outline-none';
const EDITED = 'text-xs font-medium text-gray-500';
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

/** A thread root or reply the viewer authored and may revise or retract. */
interface OwnedTarget {
  /** Thread id or reply id referenced by the staged response. */
  id: string;
  /** Stable key of the target inside the card. */
  key: string;
  /** Current editable text. */
  text: string;
  /** Label of the inline editor input. */
  inputLabel: string;
  /** Test id of the `edited` marker. */
  editedTestId: string;
  /** Whether the target already carries the `edited` marker. */
  edited: boolean;
  /** Build the revise patch for new text. */
  patch(text: string): ResponseRevision;
}

/** Compare two logins case-insensitively. */
function sameLogin(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * Collect the thread root and replies the viewer authored.
 *
 * Retracted items are skipped; a reply without a comment is retractable but
 * not editable, so its editor is not offered.
 *
 * @param thread - Thread being rendered.
 * @param viewer - GitHub login of the viewer.
 * @returns Owned targets in display order, root first.
 */
function ownedTargets(thread: ViewThread, viewer: string): OwnedTarget[] {
  const targets: OwnedTarget[] = [];
  if (sameLogin(thread.author, viewer) && thread.retracted !== true) {
    const text = thread.comment ?? thread.replace ?? '';
    const suggestion = thread.kind === 'suggestion' && thread.replace !== undefined;
    targets.push({
      id: thread.id,
      key: thread.id,
      text,
      inputLabel: 'Edit text',
      editedTestId: 'thread-edited',
      edited: thread.edited === true,
      patch: (next) => (suggestion ? { replace: next } : { comment: next }),
    });
  }
  thread.replies.forEach((reply, index) => {
    if (reply.id === undefined || !sameLogin(reply.author, viewer)) return;
    if (reply.retracted === true) return;
    targets.push({
      id: reply.id,
      key: `${reply.id}-${index}`,
      text: reply.comment ?? '',
      inputLabel: 'Edit reply',
      editedTestId: 'reply-edited',
      edited: reply.edited === true,
      patch: (next) => ({ comment: next }),
    });
  });
  return targets;
}

/**
 * Render the inline editor of an owned target.
 *
 * @param props - Target, draft text and the editor callbacks.
 * @returns The inline editor.
 */
function OwnedEditor({
  target,
  draft,
  onDraft,
  onSave,
  onCancel,
}: {
  target: OwnedTarget;
  draft: string;
  onDraft(value: string): void;
  onSave(): void;
  onCancel(): void;
}) {
  return (
    <div className={EDITOR}>
      <textarea
        aria-label={target.inputLabel}
        className={EDIT_INPUT}
        value={draft}
        onChange={(event) => onDraft(event.target.value)}
      />
      <div className="flex gap-2">
        <button type="button" className={PRIMARY_BUTTON} onClick={onSave}>Save</button>
        <button type="button" className={SECONDARY_BUTTON} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

/**
 * Render the owned Edit/Retract row, inline editor and edited marker of one target.
 *
 * @param props - Target, context actions and the editor state of the card.
 * @returns The owned action row.
 */
function OwnedActionRow({
  target,
  onRevise,
  onRetract,
}: {
  target: OwnedTarget;
  onRevise?: (targetId: string, patch: ResponseRevision) => void;
  onRetract?: (targetId: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(target.text);
  const start = (): void => {
    setDraft(target.text);
    setEditing(true);
  };
  const save = (): void => {
    onRevise?.(target.id, target.patch(draft));
    setEditing(false);
  };
  if (editing) {
    return (
      <OwnedEditor
        target={target}
        draft={draft}
        onDraft={setDraft}
        onSave={save}
        onCancel={() => setEditing(false)}
      />
    );
  }
  return (
    <div className={OWNED_ACTIONS}>
      <button type="button" className={SECONDARY_BUTTON} onClick={start}>
        Edit
      </button>
      <button
        type="button"
        className={SECONDARY_BUTTON}
        onClick={() => onRetract?.(target.id)}
      >
        Retract
      </button>
      {target.edited ? (
        <span data-testid={target.editedTestId} className={EDITED}>
          edited
        </span>
      ) : null}
    </div>
  );
}

/**
 * Render the actions of a card.
 *
 * @param props - See {@link ThreadCardActionsProps}.
 * @returns The owned action rows and decision buttons, or null when neither applies.
 */
export function ThreadCardActions({
  thread,
  viewer,
  canPush,
  onDecide,
}: ThreadCardActionsProps) {
  const review = useOptionalReviewContext();
  const decisions = allowedDecisions(thread, viewer, canPush);
  const owned = ownedTargets(thread, viewer);
  if (decisions.length === 0 && owned.length === 0) return null;
  return (
    <>
      {owned.map((target) => (
        <OwnedActionRow
          key={target.key}
          target={target}
          {...(review !== null ? { onRevise: review.revise, onRetract: review.retract } : {})}
        />
      ))}
      {decisions.length > 0 ? (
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
      ) : null}
    </>
  );
}

export default ThreadCardActions;
