/**
 * Public tag listing from api.github.com.
 *
 * Backs the "Approve & merge" flow, which reads existing semver tags to pick the
 * next version. Anonymous requests only; no token is involved.
 */

import { NotFoundError, RateLimitedError } from './github-public';

export { NotFoundError, RateLimitedError } from './github-public';

const GITHUB_API = 'https://api.github.com';
const API_ACCEPT = 'application/vnd.github+json';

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
 * List the tag names of a public repository.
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
  const url = `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tags?per_page=100`;
  const response = await fetchFn(url, { headers: { Accept: API_ACCEPT } });
  assertOk(response);
  const body = (await response.json()) as { name: string }[];
  return body.map((tag) => tag.name);
}
