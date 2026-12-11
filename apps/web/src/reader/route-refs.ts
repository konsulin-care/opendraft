const FULL_SHA_RE = /^[0-9a-f]{40}$/;
const SHORT_HEX_RE = /^[0-9a-f]{7,39}$/;
const FORBIDDEN_REF_RE = /(\.\.|~|\^|:|\?|\*|\[|\\| |@\{)/;

/** Minimal route shape needed to build reader ref hrefs. */
export interface ReaderRefRoute {
  owner: string;
  repo: string;
  /** Manuscript id from `?manuscript=<id>`, when present. */
  manuscript?: string;
}

/** A compare spec split into its base and optional head refs. */
export interface CompareSpec {
  base: string;
  /** Head ref; undefined means the repository default branch. */
  head?: string;
}

/**
 * Validate a git ref usable in a reader route.
 *
 * Accepts a full 40-character lowercase hex sha, the literal `HEAD`, or a git
 * ref name. Rejects short hex strings (7-39 chars), sequences git forbids
 * (`..`, `~`, `^`, `:`, `?`, `*`, `[`, `\`, spaces, `@{`) and names ending in
 * `/`, `.` or `.lock`.
 *
 * @param value - The decoded ref value.
 * @returns True when the value is a valid reader ref.
 */
export function isValidRef(value: string): boolean {
  if (value === '') {
    return false;
  }
  if (value === 'HEAD' || FULL_SHA_RE.test(value)) {
    return true;
  }
  if (SHORT_HEX_RE.test(value)) {
    return false;
  }
  if (FORBIDDEN_REF_RE.test(value)) {
    return false;
  }
  return !value.endsWith('/') && !value.endsWith('.') && !value.endsWith('.lock');
}

/**
 * Split a compare spec into validated base and head refs.
 *
 * The spec is split on the first `...`; without it the whole spec is the base
 * and the head stays undefined (the default branch).
 *
 * @param spec - The decoded compare spec, e.g. `v1.2.0...feature/x`.
 * @returns The compare base/head pair, or null when either ref is invalid.
 */
export function parseCompareSpec(spec: string): CompareSpec | null {
  if (spec === '') {
    return null;
  }
  const index = spec.indexOf('...');
  if (index === -1) {
    return isValidRef(spec) ? { base: spec } : null;
  }
  const base = spec.slice(0, index);
  const head = spec.slice(index + 3);
  if (!isValidRef(base) || !isValidRef(head)) {
    return null;
  }
  return { base, head };
}

/**
 * Read a positive pull request number.
 *
 * @param value - The decoded pull segment.
 * @returns The positive integer, or undefined when it is not one.
 */
export function parsePullNumber(value: string): number | undefined {
  if (!/^\d+$/.test(value)) {
    return undefined;
  }
  const pull = Number(value);
  return Number.isSafeInteger(pull) && pull > 0 ? pull : undefined;
}

/** Attach the optional manuscript query to a reader path. */
function withManuscript(path: string, manuscript: string | undefined): string {
  if (manuscript === undefined) {
    return path;
  }
  const query = new URLSearchParams();
  query.set('manuscript', manuscript);
  return `${path}?${query.toString()}`;
}

/**
 * Build the href to compare a base ref against an optional head ref.
 *
 * @param route - Route whose owner, repository and manuscript are kept.
 * @param base - Base ref of the comparison.
 * @param head - Optional head ref; omitted means the default branch.
 * @returns The reader compare URL path with its `manuscript` query.
 */
export function readerCompareHref(route: ReaderRefRoute, base: string, head?: string): string {
  const owner = encodeURIComponent(route.owner);
  const repo = encodeURIComponent(route.repo);
  const spec = head === undefined
    ? encodeURIComponent(base)
    : `${encodeURIComponent(base)}...${encodeURIComponent(head)}`;
  return withManuscript(`/${owner}/${repo}/compare/${spec}`, route.manuscript);
}

/**
 * Build the href to open a pull request in the reader.
 *
 * @param owner - Repository owner.
 * @param repo - Repository name.
 * @param n - Pull request number.
 * @param manuscript - Optional manuscript id.
 * @returns The reader pull URL path with its `manuscript` query.
 */
export function readerPullHref(
  owner: string,
  repo: string,
  n: number,
  manuscript?: string,
): string {
  const path = `/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pull/${n}`;
  return withManuscript(path, manuscript);
}
