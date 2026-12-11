/**
 * Client helpers for the review and proposal flows: merging a pull request
 * with a merge commit, listing open proposals and reading proposal commits.
 * Every GitHub interaction goes through the BFF and the fetch implementation is
 * injectable for tests.
 */

import { BffError, get, post, readJson } from './bff-http';

const REPOS_PATH = '/@api/repos';

/** Stable BFF error code when GitHub refuses the merge as not mergeable. */
const NOT_MERGEABLE_CODE = 'not_mergeable';

/** Stable BFF error code when the pull request head moved under the user. */
const HEAD_MOVED_CODE = 'head_moved';

/** One open pull request serving as a review proposal. */
export interface Proposal {
  /** Pull request number within the repository. */
  number: number;
  /** Pull request title. */
  title: string;
  /** Login of the pull request author. */
  author: string;
  /** Head branch ref name. */
  headRef: string;
  /** Head ref label, e.g. `ada:od-ada/review-20260101-120000`. */
  headLabel: string;
  /** Head commit SHA of the pull request. */
  headSha: string;
  /** Merge-base commit SHA shared by the proposal and its base branch, when reported. */
  baseSha?: string;
  /** Browser URL of the pull request. */
  url: string;
}

/** Outcome of {@link mergePull}. */
export type MergePullResult =
  | { kind: 'merged'; sha: string }
  | { kind: 'not-mergeable' }
  | { kind: 'head-moved' };

/** Reviewers and brief announced for a review round. */
export interface RoundInput {
  /** Reviewer entries: `@login` GitHub users or plain display names. */
  reviewers: string[];
  /** Review brief placed in the pull request body. */
  body: string;
}

/** Annotated tag to create on a merge commit. */
export interface TagInput {
  /** Tag name, e.g. `v1.2.0`. */
  tag: string;
  /** Full 40-hex commit SHA the tag points at. */
  sha: string;
  /** Annotated tag message. */
  message: string;
}

/** Outcome of {@link createTag}. */
export type CreateTagResult = { kind: 'created' } | { kind: 'exists' };

/**
 * Build the BFF path of a repository resource.
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @returns Encoded repository path prefix.
 */
function repoPath(owner: string, repo: string): string {
  return `${REPOS_PATH}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

/**
 * Merge a pull request with a merge commit guarded by the head sha the user
 * saw. Squash and rebase merges are never requested so `base` and `commit`
 * shas stay reachable.
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param number - Pull request number.
 * @param sha - Head commit SHA the user saw.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns The merge outcome, including the merge commit SHA when merged.
 * @throws {@link BffError} for any other non-2xx BFF answer.
 */
// eslint-disable-next-line max-params -- public API keeps owner/repo/number/sha/fetchFn positional
export async function mergePull(
  owner: string,
  repo: string,
  number: number,
  sha: string,
  fetchFn: typeof fetch = fetch,
): Promise<MergePullResult> {
  const path = `${repoPath(owner, repo)}/pulls/${number}/merge`;
  try {
    const response = await post(path, { sha }, fetchFn);
    const body = await readJson<{ sha?: string }>(response);
    return { kind: 'merged', sha: body?.sha ?? sha };
  } catch (error) {
    if (error instanceof BffError && error.status === 409) {
      if (error.code === NOT_MERGEABLE_CODE) return { kind: 'not-mergeable' };
      if (error.code === HEAD_MOVED_CODE) return { kind: 'head-moved' };
    }
    throw error;
  }
}

/**
 * Create an annotated tag on a commit, treating an existing tag as benign.
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param input - Tag name, target commit SHA and annotation message.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns `created` when the tag was created, `exists` when it already did.
 * @throws {@link BffError} for any other non-2xx BFF answer.
 */
export async function createTag(
  owner: string,
  repo: string,
  input: TagInput,
  fetchFn: typeof fetch = fetch,
): Promise<CreateTagResult> {
  const path = `${repoPath(owner, repo)}/tags`;
  try {
    await post(path, { tag: input.tag, sha: input.sha, message: input.message }, fetchFn);
    return { kind: 'created' };
  } catch (error) {
    if (error instanceof BffError && error.status === 409) return { kind: 'exists' };
    throw error;
  }
}

/**
 * Announce a review round on a pull request, posting its reviewers and brief.
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param number - Pull request number.
 * @param input - Reviewer entries and review brief of the round.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns Resolves once the BFF accepted the round.
 * @throws {@link BffError} for any non-2xx BFF answer.
 */
// eslint-disable-next-line max-params -- public API keeps owner/repo/number/input/fetchFn positional
export async function announceRound(
  owner: string,
  repo: string,
  number: number,
  input: RoundInput,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const path = `${repoPath(owner, repo)}/pulls/${number}/round`;
  await post(path, { reviewers: input.reviewers, body: input.body }, fetchFn);
}

/**
 * List the open pull requests of a repository as review proposals.
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns The open proposals, empty when the BFF answers nothing.
 * @throws {@link BffError} for any non-2xx BFF answer.
 */
export async function listProposals(
  owner: string,
  repo: string,
  fetchFn: typeof fetch = fetch,
): Promise<Proposal[]> {
  const response = await get(`${repoPath(owner, repo)}/proposals`, fetchFn);
  return (await readJson<Proposal[]>(response)) ?? [];
}

/**
 * Read the commit SHAs a proposal is made of, used to decide which review
 * threads belong to the proposal.
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param number - Pull request number.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns The commit SHAs, empty when the BFF reports none.
 * @throws {@link BffError} for any non-2xx BFF answer.
 */
export async function proposalCommits(
  owner: string,
  repo: string,
  number: number,
  fetchFn: typeof fetch = fetch,
): Promise<string[]> {
  const response = await get(`${repoPath(owner, repo)}/proposals/${number}/commits`, fetchFn);
  const body = await readJson<{ shas?: string[] }>(response);
  return body?.shas ?? [];
}
