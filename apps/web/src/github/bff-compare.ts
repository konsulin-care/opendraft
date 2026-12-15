/**
 * Client helper for the upstream freshness check: asks the BFF to compare the
 * upstream default branch with a draft ref. Responses are cached per URL by
 * ETag so a repeated check on an unchanged upstream costs GitHub nothing.
 */

import { toBffError } from './bff-http';

const REPOS_PATH = '/@api/repos';
const DEFAULT_RETRY_AFTER_S = 60;

/** Successful upstream comparison as reported by the BFF. */
export interface CompareOk {
  /** Current head SHA of the upstream default branch. */
  upstreamSha: string;
  /** Commits the upstream branch is behind the draft ref. */
  behindBy: number;
  /** Commits the draft ref is ahead of the upstream branch. */
  aheadBy: number;
  /** Merge base SHA shared by both refs. */
  mergeBaseSha: string;
}

/** GitHub rate limiting answer with the delay to honour before retrying. */
export interface CompareRateLimited {
  /** Discriminator for a rate-limited answer. */
  kind: 'rate-limited';
  /** Milliseconds to wait before the next check. */
  retryAfterMs: number;
}

/** Result of {@link fetchCompare}. */
export type CompareResult = ({ kind: 'ok' } & CompareOk) | CompareRateLimited;

/** Cached compare answer keyed by request URL. */
interface CompareCacheEntry {
  /** ETag reported by the BFF, when present. */
  etag: string;
  /** Parsed result of the original successful request. */
  result: CompareResult;
}

const cache = new Map<string, CompareCacheEntry>();

/**
 * Drop every cached compare answer. Intended for tests and full resets.
 */
export function clearCompareCache(): void {
  cache.clear();
}

/**
 * Build the BFF path of the compare resource.
 * @param owner - Upstream repository owner login.
 * @param repo - Upstream repository name.
 * @param base - Base ref, usually the upstream default branch.
 * @param head - Head ref, either `owner:branch` or a commit SHA.
 * @returns Encoded compare request path.
 */
function comparePath(owner: string, repo: string, base: string, head: string): string {
  const prefix = `${REPOS_PATH}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  return `${prefix}/compare?base=${encodeURIComponent(base)}&head=${encodeURIComponent(head)}`;
}

/**
 * Parse the Retry-After header into milliseconds.
 * @param response - Rate-limited response.
 * @returns Delay in milliseconds, defaulting to 60 seconds.
 */
function retryAfterMs(response: Response): number {
  const raw = response.headers.get('retry-after');
  const seconds = raw === null ? Number.NaN : Number.parseInt(raw, 10);
  return (Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_RETRY_AFTER_S) * 1000;
}

/**
 * Compare the upstream default branch against a draft ref.
 * @param owner - Upstream repository owner login.
 * @param repo - Upstream repository name.
 * @param base - Base ref, usually the upstream default branch.
 * @param head - Head ref, either `owner:branch` or a commit SHA.
 * @param fetchFn - Optional fetch implementation; injectable for tests.
 * @returns The parsed comparison, or a rate-limited marker.
 * @throws {@link BffError} for any other non-2xx BFF answer.
 */
// eslint-disable-next-line max-params -- public API keeps owner/repo/base/head/fetchFn positional
export async function fetchCompare(
  owner: string,
  repo: string,
  base: string,
  head: string,
  fetchFn: typeof fetch = fetch,
): Promise<CompareResult> {
  const path = comparePath(owner, repo, base, head);
  const cached = cache.get(path);
  const headers: Record<string, string> = {};
  if (cached) headers['If-None-Match'] = cached.etag;
  const init: RequestInit = { credentials: 'same-origin', cache: 'no-store' };
  if (cached) init.headers = headers;
  const response = await fetchFn(path, init);

  if (response.status === 304 && cached) return cached.result;
  if (response.status === 429) {
    return { kind: 'rate-limited', retryAfterMs: retryAfterMs(response) };
  }
  if (!response.ok) throw await toBffError(response);

  const body = (await response.json()) as CompareOk;
  const result: CompareResult = { kind: 'ok', ...body };
  const etag = response.headers.get('etag');
  if (etag) cache.set(path, { etag, result });
  return result;
}
