/**
 * Context of a review proposal and the reader path that opens it.
 *
 * Reviewing someone else's pull request needs the head sha the reviewer saw
 * (the session base) and the set of commit shas that make up the proposal (to
 * decide which threads belong to it). Both come from the BFF proposal
 * endpoints; the reader path is `/{owner}/{repo}/tree/{headSha}?review={number}`.
 */

import { listProposals, proposalCommits } from '../github/bff-review';

/** Repository location and fetch implementation needed to load a proposal. */
export interface ProposalContextDeps {
  /** Repository owner login. */
  owner: string;
  /** Repository name. */
  repo: string;
  /** Fetch implementation; injectable for tests. */
  fetchFn?: typeof fetch;
}

/** What the review reader needs to know about a proposal. */
export interface ProposalContext {
  /** Head commit sha the reviewer saw; becomes the session base. */
  headSha: string;
  /** Commit shas that make up the proposal. */
  commitShas: Set<string>;
}

/**
 * Load the head sha and commit shas of one proposal.
 *
 * The open proposals and the proposal commits are read in parallel. A proposal
 * that is no longer open is an error rather than an empty context, so the
 * caller never opens a review against a stale reference.
 *
 * @param deps - Repository location and fetch implementation.
 * @param number - Pull request number of the proposal.
 * @returns The head sha and the set of proposal commit shas.
 * @throws Error when the proposal is not among the open proposals.
 */
export async function loadProposalContext(
  deps: ProposalContextDeps,
  number: number,
): Promise<ProposalContext> {
  const fetchFn = deps.fetchFn ?? fetch;
  const [proposals, shas] = await Promise.all([
    listProposals(deps.owner, deps.repo, fetchFn),
    proposalCommits(deps.owner, deps.repo, number, fetchFn),
  ]);
  const proposal = proposals.find((entry) => entry.number === number);
  if (proposal === undefined) {
    throw new Error(`Proposal ${number} is not open`);
  }
  return { headSha: proposal.headSha, commitShas: new Set(shas) };
}

/**
 * Build the reader path that opens a proposal for review.
 *
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param headSha - Head commit sha of the proposal.
 * @param number - Pull request number of the proposal.
 * @returns `/{owner}/{repo}/tree/{headSha}?review={number}`.
 */
export function proposalReviewPath(
  owner: string,
  repo: string,
  headSha: string,
  number: number,
): string {
  const base = `/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  return `${base}/tree/${encodeURIComponent(headSha)}?review=${number}`;
}
