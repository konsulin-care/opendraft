/**
 * Deliver a planned review save to the repository.
 *
 * A save is validated as a review session file before anything is committed,
 * then makes at most two commits: the accepted text changes (commit A) and the
 * session file whose accepted responses carry `commit: <A>`. Delivery pushes
 * once; when a direct push to the default branch is rejected as protected the
 * save falls back to a review-only branch delivered through a pull request.
 * The local draft is cleared only after delivery succeeded.
 */

import { preCommitReview } from '@opendraft/review';

import type { PlannedSession } from './save-plan';
import type { ReviewRoute } from './save-route';
import { fallbackRoute, reviewBranchName } from './save-route';

/** Commit message of the accepted-suggestion text commit. */
export const TEXT_COMMIT_MESSAGE = 'Apply accepted suggestions';

/** Outcome of a push attempt. */
export type PushOutcome = 'ok' | 'protected' | 'failed';

/** Repository and draft operations needed to deliver a review save. */
export interface ReviewSaveDeps {
  /**
   * Read the previously committed content of a repository path.
   *
   * @param path - Repository-relative path.
   * @returns The committed content, or null for a new file.
   */
  readPrevious(path: string): Promise<string | null>;
  /**
   * Write changed files into the working tree without committing.
   *
   * @param files - Repository-relative paths mapped to their new content.
   */
  writeFiles(files: Map<string, string>): Promise<void>;
  /**
   * Commit the written files with a message.
   *
   * @param message - Commit message.
   * @returns The new commit SHA.
   */
  commit(message: string): Promise<string>;
  /**
   * Push a local branch to the remote.
   *
   * @param ref - Branch name to push.
   * @returns `ok`, `protected` when the branch rejects the push, or `failed`.
   */
  push(ref: string): Promise<PushOutcome>;
  /**
   * Create (and check out, or point at HEAD) a new branch.
   *
   * @param name - Branch name.
   */
  createReviewBranch(name: string): Promise<void>;
  /**
   * Open a pull request for the delivered branch.
   *
   * @param title - Pull request title.
   * @param head - Optional head ref, for example `budi:od-budi/review-...`.
   */
  openPullRequest(title: string, head?: string): Promise<void>;
  /**
   * Ensure the viewer's fork exists before a fork-branch save.
   *
   * When present, subsequent pushes target the fork rather than the upstream.
   */
  ensureFork?(): Promise<void>;
  /**
   * Find an open `od-<login>/review-*` pull request of a reviewer.
   *
   * @param login - GitHub login of the reviewer.
   * @returns The existing review branch, or null when none is open.
   */
  findOpenReviewPull?(login: string): Promise<string | null>;
  /** Clear the local draft after a successful delivery. */
  clearDraft(): Promise<void>;
}

/** A save plan ready for delivery; produced by `planReviewSave`. */
export interface SaveReviewPlan {
  /** Rewritten files, or null when no suggestion was accepted. */
  textChanges: Map<string, string> | null;
  /**
   * Render the session file for the text commit.
   *
   * @param textCommitSha - SHA of the text commit, or null for a review-only save.
   * @returns Session file path and YAML content.
   */
  sessionFor(textCommitSha: string | null): PlannedSession;
  /** GitHub login of the saving user; the committer of both commits. */
  login: string;
}

/** Destination of a review save. */
export interface SaveReviewRoute {
  /** Route chosen before delivery. */
  route: ReviewRoute;
  /** Branch that receives saves carrying text changes. */
  draftBranch: string;
  /** Default branch of the repository. */
  defaultBranch: string;
  /** Save instant, used to name a fallback review branch. */
  now: Date;
}

/** Successful delivery. */
export interface SaveReviewSuccess {
  /** Discriminant for a delivered save. */
  ok: true;
  /** Route actually used, after any protected-branch fallback. */
  route: ReviewRoute;
  /** Branch that was pushed. */
  branch: string;
  /** SHA of the text commit, or null for a review-only save. */
  textSha: string | null;
  /** Repository-relative path of the written session file. */
  sessionPath: string;
  /** Whether a pull request was opened. */
  pulled: boolean;
}

/** Save rejected before committing. */
export interface SaveReviewInvalid {
  /** Discriminant for a rejected save. */
  ok: false;
  /** Why the save was rejected. */
  kind: 'invalid';
  /** One message per pre-commit problem. */
  errors: string[];
}

/** Save rejected because the push did not succeed. */
export interface SaveReviewPushFailure {
  /** Discriminant for a rejected save. */
  ok: false;
  /** Why the save was rejected. */
  kind: 'push-failed';
  /** Branch whose push failed. */
  branch: string;
  /** Push outcome reported by the remote. */
  outcome: Exclude<PushOutcome, 'ok'>;
}

/** Result of {@link saveReview}. */
export type SaveReviewResult =
  | SaveReviewSuccess
  | SaveReviewInvalid
  | SaveReviewPushFailure;

/** File name of a repository path, used in commit and pull request titles. */
function fileNameOf(path: string): string {
  return path.split('/').pop() ?? path;
}

/** Validate the session change before any commit happens. */
async function validateSession(
  deps: ReviewSaveDeps,
  plan: SaveReviewPlan,
  session: PlannedSession,
): Promise<SaveReviewInvalid | null> {
  const previous = await deps.readPrevious(session.path);
  const check = preCommitReview(
    [{ path: session.path, previous, next: session.content }],
    plan.login,
  );
  return check.success ? null : { ok: false, kind: 'invalid', errors: check.errors };
}

/** Write and commit the text changes and the session file. */
async function commitSave(
  deps: ReviewSaveDeps,
  plan: SaveReviewPlan,
  sessionPath: string,
): Promise<string | null> {
  let textSha: string | null = null;
  if (plan.textChanges !== null && plan.textChanges.size > 0) {
    await deps.writeFiles(plan.textChanges);
    textSha = await deps.commit(TEXT_COMMIT_MESSAGE);
  }
  const session = plan.sessionFor(textSha);
  await deps.writeFiles(new Map([[session.path, session.content]]));
  await deps.commit(`Add review session ${fileNameOf(sessionPath)}`);
  return textSha;
}

/** Strip an optional `login:` prefix from a reused pull request head. */
function branchOf(head: string, login: string): string {
  const prefix = `${login.toLowerCase()}:`;
  return head.toLowerCase().startsWith(prefix) ? head.slice(prefix.length) : head;
}

/** Push a fork-branch save, reusing the reviewer's open review pull request. */
async function pushForkSave(
  deps: ReviewSaveDeps,
  route: SaveReviewRoute,
  login: string,
  sessionPath: string,
): Promise<
  { ok: true; route: ReviewRoute; branch: string; pulled: boolean }
  | { ok: false; branch: string; outcome: Exclude<PushOutcome, 'ok'> }
> {
  await deps.ensureFork?.();
  const existing = await deps.findOpenReviewPull?.(login);
  if (existing !== null && existing !== undefined) {
    const branch = branchOf(existing, login);
    await deps.createReviewBranch(branch);
    const outcome = await deps.push(branch);
    if (outcome !== 'ok') return { ok: false, branch, outcome };
    return { ok: true, route: 'fork-branch', branch, pulled: false };
  }

  const branch = reviewBranchName(login, route.now);
  await deps.createReviewBranch(branch);
  const outcome = await deps.push(branch);
  if (outcome !== 'ok') return { ok: false, branch, outcome };
  await deps.openPullRequest(
    `Add review session ${fileNameOf(sessionPath)}`,
    `${login}:${branch}`,
  );
  return { ok: true, route: 'fork-branch', branch, pulled: true };
}

/** Push a branch, falling back from a protected default branch to a review branch. */
async function pushSave(
  deps: ReviewSaveDeps,
  route: SaveReviewRoute,
  login: string,
  sessionPath: string,
): Promise<
  { ok: true; route: ReviewRoute; branch: string; pulled: boolean }
  | { ok: false; branch: string; outcome: Exclude<PushOutcome, 'ok'> }
> {
  if (route.route === 'fork-branch') {
    return pushForkSave(deps, route, login, sessionPath);
  }
  const reviewBranch = reviewBranchName(login, route.now);
  let used: ReviewRoute = route.route;
  if (used === 'review-branch') await deps.createReviewBranch(reviewBranch);
  let branch = used === 'draft-branch' ? route.draftBranch : route.defaultBranch;
  let outcome = await deps.push(branch);

  if (outcome === 'protected' && used === 'main') {
    used = fallbackRoute('main');
    await deps.createReviewBranch(reviewBranch);
    branch = reviewBranch;
    outcome = await deps.push(branch);
  }
  if (outcome !== 'ok') return { ok: false, branch, outcome };

  if (used === 'review-branch') {
    await deps.openPullRequest(`Add review session ${fileNameOf(sessionPath)}`);
  }
  return { ok: true, route: used, branch, pulled: used === 'review-branch' };
}

/**
 * Deliver a planned review save.
 *
 * The session file is validated with `preCommitReview` before any commit, so a
 * bad session aborts the save without touching the repository. A save with
 * text changes commits them first and stamps their SHA onto accepted
 * responses; the draft is cleared only after the push (and any pull request)
 * succeeded.
 *
 * @param deps - Repository, remote and draft operations.
 * @param plan - Text changes and session factory produced by the save planner.
 * @param route - Branches and instant chosen for this save.
 * @returns The delivered branch, or the reason the save was rejected.
 */
export async function saveReview(
  deps: ReviewSaveDeps,
  plan: SaveReviewPlan,
  route: SaveReviewRoute,
): Promise<SaveReviewResult> {
  const planned = plan.sessionFor(null);
  const validation = await validateSession(deps, plan, planned);
  if (validation !== null) return validation;

  const textSha = await commitSave(deps, plan, planned.path);
  const pushed = await pushSave(deps, route, plan.login, planned.path);
  if (!pushed.ok) {
    return { ok: false, kind: 'push-failed', branch: pushed.branch, outcome: pushed.outcome };
  }

  await deps.clearDraft();
  return {
    ok: true,
    route: pushed.route,
    branch: pushed.branch,
    textSha,
    sessionPath: planned.path,
    pulled: pushed.pulled,
  };
}
