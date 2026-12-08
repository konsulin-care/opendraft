/**
 * Context of a review proposal and the reader path that opens it.
 *
 * Reviewing someone else's pull request needs the head sha the reviewer saw
 * (the session base) and the set of commit shas that make up the proposal (to
 * decide which threads belong to it). Both come from the BFF proposal
 * endpoints; the reader path is `/{owner}/{repo}/pull/{number}`.
 */

import { listProposals, proposalCommits } from '../github/bff-review';
import type { LoadedRepo } from '../reader/load-repo';
import { readerPullHref } from '../reader/route-refs';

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
  /** Merge-base commit sha shared with the base branch; the diff base. */
  baseSha: string;
  /** Commit shas that make up the proposal. */
  commitShas: Set<string>;
}

/**
 * Load the head sha and commit shas of one proposal.
 *
 * The open proposals and the proposal commits are read in parallel. A proposal
 * that is no longer open is an error rather than an empty context, so the
 * caller never opens a review against a stale reference. The merge-base
 * `baseSha` from the listing becomes the diff base; when the BFF omits it the
 * head is used, which renders an empty diff rather than a misleading one.
 *
 * @param deps - Repository location and fetch implementation.
 * @param number - Pull request number of the proposal.
 * @returns The head sha, base sha and set of proposal commit shas.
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
  return {
    headSha: proposal.headSha,
    baseSha: proposal.baseSha ?? proposal.headSha,
    commitShas: new Set(shas),
  };
}

/**
 * Read a base snapshot's manuscript block files as diff-base entries.
 *
 * Keys are manuscript-relative (`blocks/<file>`) because the block editor
 * resolves its diff text by that key. When a manuscript is requested only
 * that manuscript is read; without one every manuscript is read so navigating
 * between manuscripts still finds a base text.
 *
 * @param repo - Repository snapshot pinned to the proposal merge base.
 * @param requestedId - Manuscript id from the reader route, when present.
 * @returns Base file contents keyed by manuscript-relative block path.
 */
export async function proposalDiffBase(
  repo: LoadedRepo,
  requestedId: string | undefined,
): Promise<Map<string, string>> {
  const requested = requestedId === undefined
    ? []
    : repo.manuscripts.filter((manuscript) => manuscript.id === requestedId);
  const manuscripts = requested.length > 0 ? requested : repo.manuscripts;
  const files = new Map<string, string>();
  for (const manuscript of manuscripts) {
    const dir = `${manuscript.path}/blocks`;
    const names = await repo.workspace.listFiles(dir);
    for (const name of names) {
      const content = await repo.workspace.readFile(`${dir}/${name}`);
      if (content !== null) files.set(`blocks/${name}`, content);
    }
  }
  return files;
}

/**
 * Build the reader path that opens a proposal for review.
 *
 * The path mirrors GitHub's pull request route, so the reader resolves the
 * proposal by number rather than by head sha.
 *
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param headSha - Head commit sha of the proposal; no longer used in the path.
 * @param number - Pull request number of the proposal.
 * @returns `/{owner}/{repo}/pull/{number}`.
 */
export function proposalReviewPath(
  owner: string,
  repo: string,
  headSha: string,
  number: number,
): string {
  void headSha;
  return readerPullHref(owner, repo, number);
}
