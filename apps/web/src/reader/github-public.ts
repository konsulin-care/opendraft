/**
 * Anonymous GitHub reader.
 *
 * Public repositories are read entirely in the browser against api.github.com
 * and raw.githubusercontent.com. Both send permissive CORS headers and no
 * token is ever involved.
 */

import type { BlobCacheAdapter } from './blob-cache';
import type { LazyWorkspaceEntry } from './lazy-workspace';

const GITHUB_API = 'https://api.github.com';
const GITHUB_RAW = 'https://raw.githubusercontent.com';
const API_ACCEPT = 'application/vnd.github+json';
const MAX_FILE_SIZE = 1_000_000;

/** File extensions treated as binary and excluded from text download. */
const BINARY_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'tif',
  'tiff',
  'eps',
  'pdf',
  'docx',
  'xlsx',
  'pptx',
  'zip',
]);

/** Raised when GitHub answers 404 for a repository, ref, tree or blob. */
export class NotFoundError extends Error {
  /**
   * @param message - Human readable description of the missing resource.
   */
  constructor(message = 'not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}

/** Raised when the GitHub anonymous rate limit is exhausted (403/429). */
export class RateLimitedError extends Error {
  /** Moment the rate limit resets, parsed from `x-ratelimit-reset`. */
  resetAt?: Date;

  /**
   * @param message - Human readable description of the rate limit failure.
   * @param resetAt - Optional moment the rate limit resets.
   */
  constructor(message = 'rate limited', resetAt?: Date) {
    super(message);
    this.name = 'RateLimitedError';
    this.resetAt = resetAt;
  }
}

/**
 * Parse the `x-ratelimit-reset` header (epoch seconds) into a Date.
 *
 * @param value - Raw header value, or null when absent.
 * @returns The reset moment, or undefined when the header is missing/invalid.
 */
function parseResetAt(value: string | null): Date | undefined {
  if (value === null) return undefined;
  const seconds = Number(value);
  return Number.isFinite(seconds) ? new Date(seconds * 1000) : undefined;
}

/** A resolved commit: its SHA plus the SHA of its root tree. */
export interface ResolvedCommit {
  /** Commit SHA. */
  sha: string;
  /** Root tree SHA of the commit. */
  treeSha: string;
}

/** One entry of a git tree as returned by the GitHub trees API. */
export interface TreeEntry {
  /** Git object type, e.g. `blob` or `tree`. */
  type: string;
  /** Repository-relative path. */
  path: string;
  /** Git object SHA; the blob SHA for `blob` entries. */
  sha: string;
  /** Blob size in bytes; 0 for trees. */
  size: number;
}

/** A public repository snapshot pinned to one commit. */
export interface PublicSnapshot {
  /** Commit SHA the snapshot was taken at. */
  sha: string;
  /** Eagerly downloaded file contents keyed by repository-relative path. */
  files: Map<string, string>;
  /** Complete text tree, including lazily loaded block blobs. */
  tree?: LazyWorkspaceEntry[];
  /** Download one lazy blob by path and SHA, reusing the blob cache. */
  fetchBlob?: (path: string, sha: string) => Promise<string>;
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
  if (response.status === 429 || (response.status === 403 && rateLimitRemaining === '0')) {
    const resetAt = parseResetAt(response.headers.get('x-ratelimit-reset'));
    throw new RateLimitedError(undefined, resetAt);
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
 * Resolve a ref (branch, tag or SHA) to a commit and its root tree.
 *
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param ref - Ref to resolve; defaults to `HEAD`.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns The commit SHA and its root tree SHA.
 */
export async function resolveCommit(
  owner: string,
  repo: string,
  ref = 'HEAD',
  fetchFn: typeof fetch = fetch,
): Promise<ResolvedCommit> {
  const url = repoApiUrl(owner, repo, `/commits/${encodeURIComponent(ref)}`);
  const response = await fetchFn(url, { headers: { Accept: API_ACCEPT } });
  assertOk(response);
  const body = (await response.json()) as {
    sha: string;
    commit: { tree: { sha: string } };
  };
  return { sha: body.sha, treeSha: body.commit.tree.sha };
}

/**
 * List the entries of a git tree recursively.
 *
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param treeSha - SHA of the tree to list.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns All tree entries, including nested ones.
 */
export async function listTree(
  owner: string,
  repo: string,
  treeSha: string,
  fetchFn: typeof fetch = fetch,
): Promise<TreeEntry[]> {
  const url = repoApiUrl(owner, repo, `/git/trees/${encodeURIComponent(treeSha)}?recursive=1`);
  const response = await fetchFn(url, { headers: { Accept: API_ACCEPT } });
  assertOk(response);
  const body = (await response.json()) as { tree: TreeEntry[] };
  return body.tree;
}

/** Check whether a path is `opendraft.yml` or below `manuscripts/`. */
function isSnapshotPath(path: string): boolean {
  return path === 'opendraft.yml' || path.startsWith('manuscripts/');
}

/** Check whether a path has an extension in the binary exclusion list. */
function isBinaryPath(path: string): boolean {
  const dot = path.lastIndexOf('.');
  if (dot === -1) return false;
  return BINARY_EXTENSIONS.has(path.slice(dot + 1).toLowerCase());
}

/** Check whether a path is a generated block below `manuscripts/<name>/blocks/`. */
function isLazyBlockPath(path: string): boolean {
  return /^manuscripts\/[^/]+\/blocks\//.test(path);
}

/** Build the raw download URL for one blob, pinned to a commit SHA. */
export function rawFileUrl(owner: string, repo: string, sha: string, path: string): string {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  return `${GITHUB_RAW}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${sha}/${encodedPath}`;
}

/** Optional controls for {@link loadPublicSnapshot}. */
export interface LoadPublicSnapshotOptions {
  /** Pre-resolved commit; when given the commit lookup is skipped. */
  commit?: ResolvedCommit;
  /** Maximum number of concurrent blob downloads; defaults to 6. */
  concurrency?: number;
  /** Content-addressed cache; cached blob SHAs skip the raw download. */
  blobs?: BlobCacheAdapter;
}

/** Default number of concurrent blob downloads. */
const DEFAULT_CONCURRENCY = 6;

/** Check whether a tree entry is an eligible reader text blob. */
function isEligibleEntry(entry: TreeEntry): boolean {
  return (
    entry.type === 'blob' &&
    entry.size <= MAX_FILE_SIZE &&
    isSnapshotPath(entry.path) &&
    !isBinaryPath(entry.path)
  );
}

/** Download entries through a bounded worker pool, preserving input order. */
async function downloadEntries(
  entries: TreeEntry[],
  concurrency: number,
  download: (entry: TreeEntry) => Promise<string>,
): Promise<string[]> {
  const contents: string[] = new Array(entries.length);
  const workerCount = Math.min(concurrency, entries.length);
  let cursor = 0;

  const worker = async (): Promise<void> => {
    while (cursor < entries.length) {
      const index = cursor++;
      contents[index] = await download(entries[index]);
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return contents;
}

/**
 * Load reader-visible files of a public repository at one commit.
 * Config and non-block manuscript files download eagerly; blocks load lazily
 * through the returned tree manifest and blob cache.
 *
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param ref - Ref to load; defaults to `HEAD`.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @param options - Optional resolved commit and concurrency cap.
 * @returns Commit SHA, eager files, tree manifest and lazy blob fetcher.
 */
// eslint-disable-next-line max-params -- public API keeps ref/fetchFn positional for compatibility
export async function loadPublicSnapshot(
  owner: string,
  repo: string,
  ref = 'HEAD',
  fetchFn: typeof fetch = fetch,
  options: LoadPublicSnapshotOptions = {},
): Promise<PublicSnapshot> {
  const commit = options.commit ?? (await resolveCommit(owner, repo, ref, fetchFn));
  const entries = await listTree(owner, repo, commit.treeSha, fetchFn);
  const eligible = entries.filter(isEligibleEntry);
  const eager = eligible.filter((entry) => !isLazyBlockPath(entry.path));
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? DEFAULT_CONCURRENCY));

  const download = async (entry: TreeEntry): Promise<string> => {
    const cached = options.blobs ? await options.blobs.get(entry.sha) : null;
    if (cached !== null) return cached;

    const response = await fetchFn(rawFileUrl(owner, repo, commit.sha, entry.path));
    assertOk(response);
    const text = await response.text();
    if (options.blobs) await options.blobs.set(entry.sha, text);
    return text;
  };

  const contents = await downloadEntries(eager, concurrency, download);
  const files = new Map<string, string>();
  eager.forEach((entry, index) => files.set(entry.path, contents[index]));

  return {
    sha: commit.sha,
    files,
    tree: eligible.map((entry) => ({ path: entry.path, sha: entry.sha })),
    fetchBlob: (path, sha) => download({ type: 'blob', path, sha, size: 0 }),
  };
}
