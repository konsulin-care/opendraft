/**
 * Proposal context for anonymous viewers and session-aware callers.
 *
 * Signed-in users read proposals through the BFF. Viewers without a session
 * (or without GitHub access) resolve the same context from the public GitHub
 * pull and compare APIs, so review routes keep working in the browser.
 */
import { BffError } from '../github/bff-http';
import { compareRefs, loadPublicPull } from '../reader/github-compare';
import { loadProposalContext, type ProposalContext } from './proposal-review';

/** What the review reader needs to know about a proposal. */
export type { ProposalContext } from './proposal-review';

/**
 * Build a proposal context from public GitHub pull and compare metadata.
 *
 * The pull request must be open; a closed or merged pull is treated as a
 * stale proposal rather than an empty context. The merge base of
 * `baseRef...headSha` becomes the diff base and the compare commits become the
 * proposal commit set.
 *
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param n - Pull request number.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns The head sha, merge-base sha and set of proposal commit shas.
 * @throws Error when the pull request is not open.
 */
export async function loadPublicProposalContext(
  owner: string,
  repo: string,
  n: number,
  fetchFn: typeof fetch = fetch,
): Promise<ProposalContext> {
  const pull = await loadPublicPull(owner, repo, n, fetchFn);
  if (pull.state !== 'open') {
    throw new Error(`Proposal ${n} is not open`);
  }
  const compare = await compareRefs(owner, repo, pull.baseRef, pull.headSha, fetchFn);
  return {
    headSha: pull.headSha,
    baseSha: compare.mergeBaseSha,
    commitShas: new Set(compare.commits),
  };
}

/**
 * Load a proposal context for a viewer with or without a BFF session.
 *
 * The BFF is tried first so signed-in users get repo-aware data. A 401 means
 * there is no session, so the public GitHub APIs are used instead. Any other
 * error is rethrown to the caller.
 *
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param n - Pull request number.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns The proposal context from the BFF or the public fallback.
 * @throws The BFF error when it is not a 401.
 */
export async function loadProposalContextAnyViewer(
  owner: string,
  repo: string,
  n: number,
  fetchFn: typeof fetch = fetch,
): Promise<ProposalContext> {
  try {
    return await loadProposalContext({ owner, repo, fetchFn }, n);
  } catch (error) {
    if (error instanceof BffError && error.status === 401) {
      return loadPublicProposalContext(owner, repo, n, fetchFn);
    }
    throw error;
  }
}
