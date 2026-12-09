/**
 * Public tag listing from api.github.com.
 *
 * Backs the "Approve & merge" flow, which reads existing semver tags to pick the
 * next version, and the review-link dialog, which lists version tags with their
 * commit sha. Anonymous requests only; no token is involved.
 */

import { NotFoundError, RateLimitedError } from './github-public';

export { NotFoundError, RateLimitedError } from './github-public';

const GITHUB_API = 'https://api.github.com';
const API_ACCEPT = 'application/vnd.github+json';
const VERSION_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

/** A version tag with the commit it points at. */
export interface TagRef {
  /** Tag name, e.g. `v1.2.0`. */
  name: string;
  /** Commit sha the tag points at. */
  sha: string;
}

/** Raw tag shape returned by the GitHub tags API. */
interface RawTag {
  /** Tag name. */
  name: string;
  /** Commit the tag points at. */
  commit: { sha: string };
}

/**
 * Throw the matching typed error for a failed GitHub response.
 *
 * @param response - Response returned by fetch.
 * @returns Nothing; throws when the response is not successful.
 */
function assertOk(response: Response): void {
  if (response.status === 404) throw new NotFoundError();
  const rateLimitRemaining = response.headers.get('x-ratelimit-remaining');
  if (response.status === 403 && rateLimitRemaining === '0') {
    throw new RateLimitedError();
  }
  if (!response.ok) {
    throw new Error(`GitHub request failed with status ${response.status}`);
  }
}

/**
 * List the version tags of a public repository with their commits.
 *
 * Only strict `vX.Y.Z` tags are kept; pre-releases and other tag names are
 * ignored. GitHub's ordering (newest first) is preserved.
 *
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns Version tag refs in GitHub's ordering (newest first).
 */
export async function listTagRefs(
  owner: string,
  repo: string,
  fetchFn: typeof fetch = fetch,
): Promise<TagRef[]> {
  const url = `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tags?per_page=100`;
  const response = await fetchFn(url, { headers: { Accept: API_ACCEPT } });
  assertOk(response);
  const body = (await response.json()) as RawTag[];
  return body
    .filter((tag) => VERSION_TAG.test(tag.name))
    .map((tag) => ({ name: tag.name, sha: tag.commit.sha }));
}

/**
 * List the version tag names of a public repository.
 *
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns Tag names in GitHub's ordering (newest first).
 */
export async function listTags(
  owner: string,
  repo: string,
  fetchFn: typeof fetch = fetch,
): Promise<string[]> {
  const refs = await listTagRefs(owner, repo, fetchFn);
  return refs.map((ref) => ref.name);
}
