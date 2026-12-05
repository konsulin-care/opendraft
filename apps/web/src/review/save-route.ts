/**
 * Route a review save to the branch it belongs on.
 *
 * A session travels with the text change it describes: a save with text
 * changes goes to the user's draft branch, a review-only save goes straight
 * to the default branch when the user has push access, and otherwise to a
 * review-only branch that is delivered through a pull request.
 */
import { formatUtcTimestamp } from '@opendraft/review';

/** Destination of a review save. */
export type ReviewRoute = 'draft-branch' | 'main' | 'review-branch' | 'fork-branch';

/** What a review save intends to deliver. */
export interface ReviewRouteInput {
  /** Whether the save includes accepted suggestions spliced into files. */
  hasTextChanges: boolean;
  /** Whether the saving user has push access to the repository. */
  canPush: boolean;
}

/**
 * Decide where a review save is sent.
 *
 * @param input - Whether the save carries text changes and whether the user can push.
 * @returns `draft-branch` for text changes, `main` for review-only saves with push
 * access, else `fork-branch`.
 */
export function decideReviewRoute(input: ReviewRouteInput): ReviewRoute {
  if (input.hasTextChanges) return 'draft-branch';
  return input.canPush ? 'main' : 'fork-branch';
}

/**
 * Pick the route to use when a delivery attempt is rejected.
 *
 * A rejected direct push to `main` usually means the branch is protected, so
 * the save is retried on a review-only branch and delivered through a PR.
 *
 * @param route - Route whose delivery failed.
 * @returns `review-branch` for a rejected `main` push, else the same route.
 */
export function fallbackRoute(route: ReviewRoute): ReviewRoute {
  return route === 'main' ? 'review-branch' : route;
}

/**
 * Build the review-only branch name for a user at a point in time.
 *
 * The timestamp is UTC so branch names sort chronologically regardless of the
 * viewer's timezone.
 *
 * @param login - GitHub login of the session author.
 * @param date - Session creation instant.
 * @returns Branch name `od-<login>/review-<YYYYMMDD-HHmmss>`.
 */
export function reviewBranchName(login: string, date: Date): string {
  return `od-${login.toLowerCase()}/review-${formatUtcTimestamp(date)}`;
}
