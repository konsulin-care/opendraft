import { parseCompareSpec, parsePullNumber } from './route-refs';
import type { CompareSpec } from './route-refs';

const OWNER_RE = /^[A-Za-z0-9-]{1,39}$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const SHA_RE = /^[0-9a-f]{40}$/;

/** A parsed reader URL: the repository, an optional git ref and manuscript. */
export interface ReaderRoute {
  owner: string;
  repo: string;
  ref?: string;
  /** Manuscript id from `?manuscript=<id>`, when present. */
  manuscript?: string;
  /** Proposal number from `?review=<number>`, when present. */
  review?: number;
  /** Base commit sha from `?since=<40-hex>`, when present. */
  since?: string;
  /** Compare refs from `/{owner}/{repo}/compare/{base}...{head}`, when present. */
  compare?: CompareSpec;
  /** Pull request number from `/{owner}/{repo}/pull/{n}`, when present. */
  pull?: number;
}

/**
 * Read the optional manuscript id from a query string.
 *
 * Accepts a search string with or without the leading `?`. Blank values and
 * repeated parameters resolve to the first non-empty value.
 *
 * @param search - URL query string such as `?manuscript=alpha`.
 * @returns The manuscript id, or undefined when the parameter is absent.
 */
export function readerManuscript(search: string): string | undefined {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  const value = new URLSearchParams(raw).get('manuscript');
  return value === null || value === '' ? undefined : value;
}

/**
 * Read the optional proposal number from a query string.
 *
 * Accepts a search string with or without the leading `?`. Values that are not
 * a non-negative integer resolve to undefined.
 *
 * @param search - URL query string such as `?review=7`.
 * @returns The proposal number, or undefined when the parameter is absent or invalid.
 */
export function readerReview(search: string): number | undefined {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  const value = new URLSearchParams(raw).get('review');
  if (value === null || !/^\d+$/.test(value)) {
    return undefined;
  }
  const review = Number(value);
  return Number.isSafeInteger(review) ? review : undefined;
}

/**
 * Read the optional base commit sha from a query string.
 *
 * Accepts a search string with or without the leading `?`. Values that are not
 * a 40-character lowercase hex sha resolve to undefined.
 *
 * @param search - URL query string such as `?since=<sha>`.
 * @returns The base commit sha, or undefined when absent or malformed.
 */
export function readerSince(search: string): string | undefined {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  const value = new URLSearchParams(raw).get('since');
  return value !== null && SHA_RE.test(value) ? value : undefined;
}

/** Decode one path segment, returning null when the encoding is malformed. */
function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/**
 * Validate an owner segment (GitHub login rules).
 *
 * @param value - The decoded owner segment.
 * @returns True when the value is a syntactically valid owner.
 */
function isValidOwner(value: string): boolean {
  return OWNER_RE.test(value);
}

/**
 * Validate a repository segment and strip a trailing `.git` suffix.
 *
 * @param value - The decoded repository segment.
 * @returns The normalized repo name, or null when invalid.
 */
function normalizeRepo(value: string): string | null {
  const repo = value.endsWith('.git') ? value.slice(0, -4) : value;
  return REPO_RE.test(repo) ? repo : null;
}

/**
 * Split a pathname into decoded, non-empty segments.
 *
 * Drops a single trailing slash and rejects empty or malformed segments.
 *
 * @param pathname - The URL pathname (starting with `/`).
 * @returns The decoded segments, or null when the path is malformed.
 */
function splitPath(pathname: string): string[] | null {
  if (!pathname.startsWith('/')) {
    return null;
  }

  const raw = pathname.slice(1);
  if (raw.length === 0) {
    return null;
  }

  const segments = raw.split('/');
  if (segments[segments.length - 1] === '') {
    segments.pop();
  }

  const decoded: string[] = [];
  for (const segment of segments) {
    const value = decodeSegment(segment);
    if (value === null || value === '') {
      return null;
    }
    decoded.push(value);
  }
  return decoded;
}

/**
 * Check whether a first segment is a valid, non-reserved owner.
 *
 * @param owner - The decoded first path segment.
 * @returns True when the segment can be an owner.
 */
function isReaderOwner(owner: string): boolean {
  return !owner.startsWith('@') && !owner.includes('.') && isValidOwner(owner);
}

/** Add the manuscript id, proposal number and base sha carried by the query string. */
function withQuery(
  route: ReaderRoute,
  manuscript: string | undefined,
  review: number | undefined,
  since: string | undefined,
): ReaderRoute {
  const next: ReaderRoute = { ...route };
  if (manuscript !== undefined) next.manuscript = manuscript;
  if (review !== undefined) next.review = review;
  if (since !== undefined) next.since = since;
  return next;
}

/**
 * Build the href to open a reader at a route with a base commit to compare against.
 *
 * Preserves the owner, repository, ref and manuscript of the route and sets
 * `since` to the given base commit sha.
 *
 * @param route - Route whose repository, ref and manuscript are kept.
 * @param sha - Base commit sha to compare against.
 * @returns The reader URL path with its `manuscript` and `since` query.
 */
export function readerSinceHref(route: ReaderRoute, sha: string): string {
  const owner = encodeURIComponent(route.owner);
  const repo = encodeURIComponent(route.repo);
  const base = route.ref !== undefined
    ? `/${owner}/${repo}/tree/${encodeURIComponent(route.ref)}`
    : `/${owner}/${repo}`;
  const query = new URLSearchParams();
  if (route.manuscript !== undefined) query.set('manuscript', route.manuscript);
  query.set('since', sha);
  return `${base}?${query.toString()}`;
}

/** The shape fields contributed by the path suffix after `/{owner}/{repo}`. */
interface RouteShape {
  ref?: string;
  compare?: CompareSpec;
  pull?: number;
}

/**
 * Parse the path suffix of a reader route into its shape fields.
 *
 * @param decoded - The decoded path segments, at least two long.
 * @returns The ref/compare/pull shape, or null when the suffix is invalid.
 */
function parseRouteShape(decoded: string[]): RouteShape | null {
  if (decoded.length === 2) {
    return {};
  }

  const kind = decoded[2];
  const rest = decoded.slice(3);

  if (kind === 'tree' && rest.length > 0) {
    return { ref: rest.join('/') };
  }
  if (kind === 'compare' && rest.length > 0) {
    const compare = parseCompareSpec(rest.join('/'));
    return compare === null ? null : { compare };
  }
  if (kind === 'pull' && rest.length === 1) {
    const pull = parsePullNumber(rest[0]);
    return pull === undefined ? null : { pull };
  }
  return null;
}

/**
 * Parse an SPA pathname into a reader route.
 *
 * Accepts `/{owner}/{repo}`, `/{owner}/{repo}/`,
 * `/{owner}/{repo}/tree/{ref...}` where the ref may contain slashes,
 * `/{owner}/{repo}/compare/{base}...{head}` and `/{owner}/{repo}/pull/{n}`.
 * Every segment is individually URI-decoded. An optional search string supplies the
 * manuscript id (`?manuscript=<id>`), the proposal number (`?review=<n>`) and
 * the base commit sha (`?since=<40-hex>`).
 * Returns null for `/`, single-segment
 * paths, reserved or file-like first segments (starting with `@` or
 * containing a dot) and any other shape.
 *
 * @param pathname - The URL pathname to parse.
 * @param search - Optional URL query string with `?manuscript=<id>`, `?review=<n>` or `?since=<sha>`.
 * @returns The parsed route, or null when the path is not a reader route.
 */
export function parseReaderRoute(pathname: string, search?: string): ReaderRoute | null {
  const decoded = splitPath(pathname);
  if (decoded === null || decoded.length < 2) {
    return null;
  }

  const [owner, repoValue] = decoded;
  const repo = normalizeRepo(repoValue);
  if (repo === null || !isReaderOwner(owner)) {
    return null;
  }

  const shape = parseRouteShape(decoded);
  if (shape === null) {
    return null;
  }

  const manuscript = search === undefined ? undefined : readerManuscript(search);
  const review = search === undefined ? undefined : readerReview(search);
  const since = search === undefined ? undefined : readerSince(search);

  return withQuery({ owner, repo, ...shape }, manuscript, review, since);
}
