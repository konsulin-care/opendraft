/**
 * Build the session items of a review save.
 *
 * Draft threads get ids, replies keep their ids, and staged revisions and
 * retractions become responses in the planned session.
 */

import { newItemId } from '@opendraft/review';
import type { ReviewDecision, ReviewItem, ThreadItem } from '@opendraft/review';

import type { PlanReviewSaveInput } from './save-plan';

/** Keep the last decision staged per thread. */
function latestDecisions(
  decisions: readonly { threadId: string; decision: ReviewDecision }[],
): Map<string, ReviewDecision> {
  const latest = new Map<string, ReviewDecision>();
  for (const entry of decisions) latest.set(entry.threadId, entry.decision);
  return latest;
}

/**
 * Build the session items, assigning ids to new threads and keeping reply ids.
 *
 * @param input - Draft and save context supplying the login, clock and random source.
 * @returns Session items plus the ids of threads accepted by this save.
 */
export function buildItems(input: PlanReviewSaveInput): {
  items: ReviewItem[];
  acceptedIds: Set<string>;
} {
  const taken = new Set(input.takenIds);
  const random = input.random ?? Math.random;
  const items: ReviewItem[] = (input.draft.items ?? []).map((item) => {
    const id = item.id ?? newItemId(input.login, random, taken);
    taken.add(id);
    return { ...item, id } as ThreadItem;
  });
  const at = input.now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  for (const reply of input.draft.replies ?? []) {
    items.push({
      re: reply.re,
      ...(reply.id !== undefined ? { id: reply.id } : {}),
      ...(reply.comment !== undefined ? { comment: reply.comment } : {}),
      at,
    });
  }
  const latest = latestDecisions(input.draft.decisions ?? []);
  const acceptedIds = new Set<string>();
  for (const [threadId, decision] of latest) {
    if (decision === 'accepted') acceptedIds.add(threadId);
    items.push({ re: threadId, decision, at });
  }
  for (const revision of input.draft.revisions ?? []) {
    items.push({ re: revision.targetId, revise: revision.revise, at });
  }
  for (const retraction of input.draft.retractions ?? []) {
    items.push({ re: retraction.targetId, decision: 'retracted', at });
  }
  return { items, acceptedIds };
}
