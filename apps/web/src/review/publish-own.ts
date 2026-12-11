/**
 * Publish the owner's own review changes.
 *
 * "Save & publish" saves the session through the normal suggestion flow, which
 * pushes the owner's draft branch and opens (or updates) its pull request, then
 * merges that pull request with a merge commit guarded by the head sha the save
 * produced. The merge is never retried against a moved head: the owner is asked
 * to review the new changes first.
 */

import type { MergePullResult } from '../github/bff-review';

/** Input of {@link publishOwnChanges}. */
export interface PublishOwnInput {
  /** Title used for the save commit and the pull request. */
  title: string;
}

/** Repository operations needed to publish the owner's own changes. */
export interface PublishOwnDeps {
  /**
   * Save the session to the owner's draft branch and open its pull request.
   *
   * @param title - Pull request title.
   * @returns Number of the created or updated pull request.
   */
  send(title: string): Promise<number>;
  /**
   * Read the head commit SHA of a pull request.
   *
   * @param number - Pull request number.
   * @returns Current head commit SHA.
   */
  headSha(number: number): Promise<string>;
  /**
   * Merge a pull request with a merge commit, guarded by the head sha.
   *
   * @param number - Pull request number.
   * @param sha - Head commit SHA the user saw.
   * @returns The merge outcome.
   */
  mergePull(number: number, sha: string): Promise<MergePullResult>;
}

/** Result of {@link publishOwnChanges}. */
export type PublishOwnResult =
  | { kind: 'published'; sha: string }
  | { kind: 'changes-arrived' }
  | { kind: 'merge-commits-disabled' };

/**
 * Save the owner's changes and merge the resulting pull request.
 *
 * The head sha is read after the save, so the merge guard covers the commits
 * the save just pushed. A pull request that moved under the user is not
 * merged; neither is one the repository refuses to merge with a merge commit.
 *
 * @param deps - Save, head lookup and merge operations.
 * @param input - Pull request title of the save.
 * @returns The merge commit SHA, or why the pull request was left unmerged.
 */
export async function publishOwnChanges(
  deps: PublishOwnDeps,
  input: PublishOwnInput,
): Promise<PublishOwnResult> {
  const number = await deps.send(input.title);
  const sha = await deps.headSha(number);
  const merged = await deps.mergePull(number, sha);
  if (merged.kind === 'merged') return { kind: 'published', sha: merged.sha };
  if (merged.kind === 'head-moved') return { kind: 'changes-arrived' };
  return { kind: 'merge-commits-disabled' };
}
