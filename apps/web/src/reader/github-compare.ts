/**
 * Public compare and pull metadata from api.github.com.
 *
 * These helpers back the GitHub-mirroring reader routes
 * (`/{owner}/{repo}/compare/...` and `/{owner}/{repo}/pull/{n}`) for anonymous
 * viewers. No token is involved; the same typed error semantics as the rest of
 * the public reader apply.
 */

import { NotFoundError, RateLimitedError } from './github-public';

export { NotFoundError, RateLimitedError } from './github-public';

const GITHUB_API = 'https://api.github.com';
const API_ACCEPT = 'application/vnd.github+json';

/** One changed file of a compare range. */
export interface CompareFile {
  /** Repository-relative path of the changed file. */
  path: string;
  /** GitHub change status, e.g. `added`, `modified` or `removed`. */
  status: string;
}

/** Metadata returned by the GitHub compare API. */
export interface CompareResult {
  /** SHA of the merge base commit. */
  mergeBaseSha: string;
  /** SHAs of the commits in the range, oldest first. */
  commits: string[];
  /** Total number of commits in the range. */
  totalCommits: number;
  /** Changed files in the range. */
  files: CompareFile[];
}

/** Metadata of a public pull request. */
export interface PublicPull {
  /** Pull request state, e.g. `open` or `closed`. */
  state: string;
  /** SHA of the head commit. */
  headSha: string;
  /** Head branch name. */
  headRef: string;
  /** Base branch name. */
  baseRef: string;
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
  if ((response.status === 403 || response.status === 429) && rateLimitRemaining === '0') {
    throw new RateLimitedError();
  }
  if (!response.ok) {
    throw new Error(`GitHub request failed with status ${response.status}`);
  }
}

/**
 * Build an API URL below `https://api.github.com/repos/{owner}/{repo}`.
 *
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param suffix - Path appended after the repository segments.
 * @returns The absolute API URL.
 */
function repoApiUrl(owner: string, repo: string, suffix: string): string {
  return `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${suffix}`;
}

/**
 * Compare two refs and return merge base, commits and changed files.
 *
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param base - Base ref (SHA, tag or branch name).
 * @param head - Head ref (SHA, tag, branch name or `HEAD`).
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns The compare metadata.
 */
// eslint-disable-next-line max-params -- public API keeps owner/repo/base/head/fetchFn positional
export async function compareRefs(
  owner: string,
  repo: string,
  base: string,
  head: string,
  fetchFn: typeof fetch = fetch,
): Promise<CompareResult> {
  const suffix = `/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`;
  const response = await fetchFn(repoApiUrl(owner, repo, suffix), {
    headers: { Accept: API_ACCEPT },
  });
  assertOk(response);
  const body = (await response.json()) as {
    merge_base_commit: { sha: string };
    commits: { sha: string }[];
    total_commits: number;
    files: { filename: string; status: string }[];
  };
  return {
    mergeBaseSha: body.merge_base_commit.sha,
    commits: body.commits.map((commit) => commit.sha),
    totalCommits: body.total_commits,
    files: body.files.map((file) => ({ path: file.filename, status: file.status })),
  };
}

/**
 * Load the metadata of a public pull request.
 *
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param n - Pull request number.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns The pull request state plus head and base refs.
 */
export async function loadPublicPull(
  owner: string,
  repo: string,
  n: number,
  fetchFn: typeof fetch = fetch,
): Promise<PublicPull> {
  const response = await fetchFn(repoApiUrl(owner, repo, `/pulls/${n}`), {
    headers: { Accept: API_ACCEPT },
  });
  assertOk(response);
  const body = (await response.json()) as {
    state: string;
    head: { sha: string; ref: string };
    base: { ref: string };
  };
  return {
    state: body.state,
    headSha: body.head.sha,
    headRef: body.head.ref,
    baseRef: body.base.ref,
  };
}
