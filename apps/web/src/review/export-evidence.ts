/**
 * Evidence links of settled review points in the response export.
 *
 * A settled point links to the reader compare route of the round base against
 * the commit that changed the manuscript, or `HEAD` when no commit was
 * recorded.
 */

import type { ReviewRound, Thread } from '@opendraft/review';

import { readerCompareHref } from '../reader/route-refs';

/** Context needed to build the evidence links of one round. */
export interface EvidenceHrefInput {
  /** Site origin used to make the reader links absolute. */
  origin: string;
  /** Repository full name, e.g. `owner/repo`. */
  repo: string;
  /** Manuscript id carried as the reader `manuscript` query. */
  manuscript: string;
  /** Round whose base commit anchors the comparison. */
  round: ReviewRound;
}

/** Resolver returning the evidence link of a point. */
export type EvidenceHref = (thread: Thread) => string | undefined;

/**
 * Split a repository full name into owner and repository.
 *
 * @param repo - Full name in `owner/repo` form.
 * @returns The two parts, or null when the name is malformed.
 */
function splitRepo(repo: string): { owner: string; repo: string } | null {
  const slash = repo.indexOf('/');
  if (slash <= 0 || slash === repo.length - 1) return null;
  return { owner: repo.slice(0, slash), repo: repo.slice(slash + 1) };
}

/**
 * Strip trailing slashes from the site origin.
 *
 * @param origin - Absolute site origin, possibly with a trailing slash.
 * @returns The origin without trailing slashes.
 */
function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, '');
}

/**
 * Current site origin, or the empty string when no location is available.
 *
 * @returns The origin used to make evidence links absolute.
 */
export function currentOrigin(): string {
  return typeof window === 'undefined' ? '' : window.location.origin;
}

/**
 * Build the evidence resolver of a review round.
 *
 * Every link points at the reader compare route of the round base against the
 * point's change commit, falling back to the literal `HEAD`.
 *
 * @param input - Origin, repository, manuscript and round.
 * @returns The resolver, or undefined when the repository name is malformed.
 */
export function roundEvidenceHref(input: EvidenceHrefInput): EvidenceHref | undefined {
  const route = splitRepo(input.repo);
  if (route === null) return undefined;
  const origin = normalizeOrigin(input.origin);
  const ref = { ...route, manuscript: input.manuscript };
  return (thread) => {
    const head = thread.commit ?? 'HEAD';
    return `${origin}${readerCompareHref(ref, input.round.base, head)}`;
  };
}
