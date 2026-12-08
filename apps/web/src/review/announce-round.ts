/**
 * Plan and deliver the GitHub reviewer announcement of a saved review round,
 * and the save state the review save bar uses to report its outcome.
 *
 * A round announces only on a pull route: the pull request body carries the
 * brief and its `@login` reviewers are requested without the leading `@`.
 * Plain display names describe people without GitHub accounts (transcribed
 * feedback) and are dropped from the request.
 */

import { useState } from 'react';

import type { ReviewRequest } from '@opendraft/review';

import { announceRound } from '../github/bff-review';
import type { ReaderRoute } from '../reader/route';

/** Successful save; the caller has already delivered the changes. */
export interface SaveBarSuccess {
  /** Discriminant for a delivered save. */
  ok: true;
}

/** Save rejected before committing. */
export interface SaveBarInvalid {
  /** Discriminant for a rejected save. */
  ok: false;
  /** Why the save was rejected. */
  kind: 'invalid' | 'unavailable';
  /** One message per problem. */
  errors: readonly string[];
}

/** Save blocked by overlapping or outdated accepted suggestions. */
export interface SaveBarConflict {
  /** Discriminant for a blocked save. */
  ok: false;
  /** Why the save was blocked. */
  kind: 'conflict';
  /** Ids of accepted suggestions whose ranges overlap. */
  conflicts: readonly string[];
  /** Ids of accepted suggestions that no longer match the text. */
  outdated?: readonly string[];
}

/** Save rejected because the push did not succeed. */
export interface SaveBarPushFailure {
  /** Discriminant for a rejected save. */
  ok: false;
  /** Why the save was rejected. */
  kind: 'push-failed';
  /** Branch whose push failed. */
  branch: string;
  /** Push outcome reported by the remote. */
  outcome: string;
}

/** Outcome of a save, structurally compatible with `UseReviewSaveResult`. */
export type SaveBarResult =
  | SaveBarSuccess
  | SaveBarInvalid
  | SaveBarConflict
  | SaveBarPushFailure;

/** Notice shown when the saved round could not be announced. */
export const ANNOUNCE_NOTICE = 'Saved, but GitHub reviewers could not be requested';

/** Reviewers and brief announced for a review round. */
export interface RoundAnnouncement {
  /** Pull request number of the round. */
  number: number;
  /** GitHub logins of the requested reviewers, without the leading `@`. */
  reviewers: string[];
  /** Review brief placed in the pull request body. */
  body: string;
}

/** Outcome of announcing a saved round. */
export type RoundAnnounceOutcome = 'skipped' | 'announced' | 'failed';

/** Message of an unexpected rejection thrown by a save action. */
function rejectionMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Review save failed';
}

/**
 * Turn a failed save outcome into the messages the save bar displays.
 *
 * @param result - Failed save outcome.
 * @returns One message per conflict group or validation problem.
 */
export function describeSaveFailure(
  result: Exclude<SaveBarResult, SaveBarSuccess>,
): string[] {
  if (result.kind === 'conflict') {
    const messages: string[] = [];
    if (result.conflicts.length > 0) {
      messages.push(`Conflicting suggestions: ${result.conflicts.join(', ')}`);
    } else {
      messages.push('Some accepted suggestions conflict');
    }
    if (result.outdated !== undefined && result.outdated.length > 0) {
      messages.push(`Suggestions no longer match the text: ${result.outdated.join(', ')}`);
    }
    return messages;
  }
  if (result.kind === 'push-failed') {
    return [`Could not push changes to ${result.branch} (${result.outcome})`];
  }
  return [...result.errors];
}

/**
 * Extract the GitHub logins from a reviewer list.
 *
 * @param reviewers - Reviewer entries, either `@login` or a plain display name.
 * @returns The logins without the leading `@`, in input order.
 */
export function reviewerLogins(reviewers: readonly string[]): string[] {
  const logins: string[] = [];
  for (const entry of reviewers) {
    const login = entry.trim();
    if (login.startsWith('@')) logins.push(login.slice(1));
  }
  return logins;
}

/**
 * Plan the announcement of a saved round.
 *
 * Without a staged request or without a pull route there is nothing to
 * announce and the plan is null.
 *
 * @param request - Review request staged for the round, when any.
 * @param route - Current reader route, when any.
 * @param brief - Review brief placed in the pull request body.
 * @returns The pull request number, reviewer logins and brief, or null.
 */
export function planRoundAnnouncement(
  request: ReviewRequest | null | undefined,
  route: ReaderRoute | null | undefined,
  brief: string,
): RoundAnnouncement | null {
  if (request === null || request === undefined) return null;
  if (route === null || route === undefined || route.pull === undefined) return null;
  return {
    number: route.pull,
    reviewers: reviewerLogins(request.reviewers ?? []),
    body: brief,
  };
}

/**
 * Deliver the planned announcement of a saved round through the BFF.
 *
 * A failed request never throws so the caller can report it without losing the
 * saved work.
 *
 * @param route - Current reader route, when any.
 * @param request - Review request staged for the round, when any.
 * @param brief - Review brief placed in the pull request body.
 * @returns `announced`, `failed`, or `skipped` when there is nothing to announce.
 */
export async function announceSavedRound(
  route: ReaderRoute | null | undefined,
  request: ReviewRequest | null | undefined,
  brief: string,
): Promise<RoundAnnounceOutcome> {
  const plan = planRoundAnnouncement(request, route, brief);
  if (plan === null || route === null || route === undefined) return 'skipped';
  try {
    await announceRound(route.owner, route.repo, plan.number, {
      reviewers: plan.reviewers,
      body: plan.body,
    });
    return 'announced';
  } catch {
    return 'failed';
  }
}

/** Options of the round save hook. */
export interface RoundSaveOptions {
  /** Review request staged for the round, when any. */
  request?: ReviewRequest;
  /** Current reader route; only a pull route announces GitHub reviewers. */
  route?: ReaderRoute | null;
  /** Builds the review brief announced with the round. */
  handoff?: (request: ReviewRequest) => string;
}

/** State and runner of a save that announces the staged round. */
export interface RoundSaveState {
  /** One message per problem of the last failed save. */
  errors: readonly string[];
  /** Non-blocking announcement notice, when any. */
  notice: string | null;
  /** Whether a save action is in flight. */
  busy: boolean;
  /** Run a save action, then announce the round on success. */
  run: (action: () => Promise<SaveBarResult | void>) => void;
}

/**
 * Run save actions and announce the staged round after a successful save.
 *
 * @param options - Staged request, current route and brief builder.
 * @returns The last errors, announcement notice, busy flag and the runner.
 */
export function useRoundSave({ request, route, handoff }: RoundSaveOptions): RoundSaveState {
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = (action: () => Promise<SaveBarResult | void>) => {
    const brief = request !== undefined && handoff !== undefined ? handoff(request) : '';
    const announce = () => announceSavedRound(route, request, brief);
    setBusy(true);
    setErrors([]);
    setNotice(null);
    void action()
      .then((result) => {
        if (result !== undefined && !result.ok) {
          setErrors(describeSaveFailure(result));
          return;
        }
        void announce().then((outcome) => {
          if (outcome === 'failed') setNotice(ANNOUNCE_NOTICE);
        });
      })
      .catch((error: unknown) => setErrors([rejectionMessage(error)]))
      .finally(() => setBusy(false));
  };

  return { errors, notice, busy, run };
}
