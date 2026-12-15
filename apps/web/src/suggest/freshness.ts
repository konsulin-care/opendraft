/**
 * Upstream freshness check of a GitHub-backed draft.
 *
 * The draft is compared against the upstream default branch through the BFF
 * compare endpoint. A check never throws: transport errors report `unknown`
 * and GitHub rate limiting reports the delay to honour before retrying.
 */

import type { ProjectSourceGitHub } from '@opendraft/workspace';
import type { CompareResult } from '../github/bff-compare';

/** Outcome of a freshness check for the draft banner. */
export type Freshness =
  | { state: 'fresh' | 'behind'; behindBy: number; upstreamSha: string }
  | { state: 'unknown' }
  | { state: 'rate-limited'; retryAfterMs: number };

/** Injected dependencies of {@link checkFreshness}. */
export interface FreshnessDeps {
  /** Compare a repository base ref against a head ref on the BFF. */
  compare: (owner: string, repo: string, base: string, head: string) => Promise<CompareResult>;
}

/**
 * Resolve the head ref compared against the upstream default branch.
 *
 * A pushed draft is compared by its branch, qualified as `owner:branch`.
 * An unpushed draft has no remote branch, so it is compared by the upstream
 * commit it was based on, falling back to the last synced commit.
 *
 * @param source - Stored GitHub source of the draft.
 * @returns Head ref accepted by the compare API.
 */
function headRef(source: ProjectSourceGitHub): string {
  if (source.pushed) return `${source.owner}:${source.branch}`;
  return source.forkBase ?? source.syncedSha;
}

/**
 * Check whether the upstream default branch moved since the draft was based.
 *
 * @param source - Stored GitHub source of the draft.
 * @param deps - Compare dependency, injected for tests.
 * @returns Freshness outcome; never throws.
 */
export async function checkFreshness(
  source: ProjectSourceGitHub,
  deps: FreshnessDeps,
): Promise<Freshness> {
  try {
    const { owner, repo, defaultBranch } = source.upstream;
    const result = await deps.compare(owner, repo, defaultBranch, headRef(source));
    if (result.kind === 'rate-limited') {
      return { state: 'rate-limited', retryAfterMs: result.retryAfterMs };
    }
    if (result.kind === 'ok') {
      return {
        state: result.behindBy > 0 ? 'behind' : 'fresh',
        behindBy: result.behindBy,
        upstreamSha: result.upstreamSha,
      };
    }
    return { state: 'unknown' };
  } catch {
    return { state: 'unknown' };
  }
}
