import git from 'isomorphic-git';
import type { FsClient } from 'isomorphic-git';

/** Error thrown when no merge base is found within the allowed rounds. */
export class MergeBaseNotFoundError extends Error {
  /**
   * Create a merge base failure for two commits.
   * @param a - First commit oid.
   * @param b - Second commit oid.
   * @param rounds - Number of deepening rounds attempted.
   */
  constructor(a: string, b: string, rounds: number) {
    super(`Merge base not found for ${a} and ${b} after ${rounds} rounds`);
    this.name = 'MergeBaseNotFoundError';
  }
}

/**
 * Find the merge base of two commits, deepening a shallow clone when needed.
 * @param fs - Repository filesystem.
 * @param dir - Repository directory path.
 * @param a - First commit oid.
 * @param b - Second commit oid.
 * @param deepen - Callback that deepens the clone for a given round.
 * @param maxRounds - Maximum number of deepening rounds before failing.
 * @returns The merge base oid.
 * @throws MergeBaseNotFoundError when no merge base is reachable.
 */
// eslint-disable-next-line max-params -- positional API mirrors isomorphic-git
export async function findMergeBaseDeepening(
  fs: FsClient,
  dir: string,
  a: string,
  b: string,
  deepen: (round: number) => Promise<void>,
  maxRounds = 5,
): Promise<string> {
  let round = 0;
  for (;;) {
    const bases = await git.findMergeBase({ fs, dir, oids: [a, b] });
    const base = bases.find((oid) => typeof oid === 'string');
    if (base) {
      return base;
    }
    if (round >= maxRounds) {
      throw new MergeBaseNotFoundError(a, b, round);
    }
    await deepen(round);
    round += 1;
  }
}
