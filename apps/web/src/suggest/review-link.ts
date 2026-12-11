/**
 * Review link composition.
 *
 * A published round is handed off with a reader compare link that shows the
 * default-branch `HEAD` against the pushed revision. The link targets the push
 * repository and keeps the manuscript query so the reader opens the right
 * manuscript.
 */

import { readerCompareHref } from '../reader/route-refs';

/** Context needed to compose a review link. */
export interface ReviewLinkInput {
  /** Site origin used to make the compare link absolute. */
  origin: string;
  /** Repository owner; when omitted, `repo` must be in `owner/repo` form. */
  owner?: string;
  /** Push target repository name, or full `owner/repo` name. */
  repo: string;
  /** Selected revision commit sha used as the compare head. */
  sha: string;
  /** Optional manuscript id kept as the reader `manuscript` query. */
  manuscript?: string;
}

/** Split the push target into its owner and repository parts. */
function splitTarget(input: ReviewLinkInput): { owner: string; repo: string } {
  if (input.owner !== undefined) {
    return { owner: input.owner, repo: input.repo };
  }
  const slash = input.repo.indexOf('/');
  if (slash <= 0 || slash === input.repo.length - 1) {
    return { owner: '', repo: input.repo };
  }
  return { owner: input.repo.slice(0, slash), repo: input.repo.slice(slash + 1) };
}

/** Strip trailing slashes from the site origin. */
function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, '');
}

/**
 * Build the absolute review link of a selected revision.
 *
 * The default branch is the compare base (`HEAD`) and the selected revision is
 * the head, e.g. `https://example.test/owner/repo/compare/HEAD...<sha>`.
 *
 * @param input - Origin, push target, selected sha and optional manuscript id.
 * @returns The absolute reader compare URL.
 */
export function reviewLinkUrl(input: ReviewLinkInput): string {
  const { owner, repo } = splitTarget(input);
  const href = readerCompareHref(
    { owner, repo, manuscript: input.manuscript },
    'HEAD',
    input.sha,
  );
  return `${normalizeOrigin(input.origin)}${href}`;
}
