/**
 * Save-pipeline glue around the upstream default-branch update.
 *
 * A save integrates the moved draft remote first, then pulls the upstream
 * default branch into the draft. This module maps the update outcome onto the
 * save contract: conflicts become a conflicted save result, everything else
 * lets the caller continue with the push.
 */

import type { SaveGitHubDeps, SaveGitHubRepo, SaveGitHubResult } from './save';
import { conflictedResult } from './save-integrate';
import type { UpdateResult } from './update-from-default';

/** Outcome of the optional upstream update step of a save. */
export interface UpstreamUpdateStep {
  /** Conflicted save result when the update must stop the save. */
  result: SaveGitHubResult | null;
  /** Whether the update produced a new branch tip. */
  updated: boolean;
}

/**
 * Run the optional upstream update and describe its effect on the save.
 *
 * @param projectId - Project id of the draft.
 * @param repo - Opened persistent draft repository.
 * @param deps - Injected save dependencies.
 * @returns The conflict result, if any, plus whether the tip advanced.
 */
export async function runUpstreamUpdate(
  projectId: string,
  repo: SaveGitHubRepo,
  deps: SaveGitHubDeps,
): Promise<UpstreamUpdateStep> {
  if (deps.updateFromDefault === undefined) return { result: null, updated: false };
  const update: UpdateResult = await deps.updateFromDefault(projectId);
  if (update.kind !== 'conflicted') {
    return { result: null, updated: update.kind === 'updated' };
  }
  return {
    result: conflictedResult(update.count, await deps.headSha(repo.fs, repo.dir)),
    updated: false,
  };
}

/**
 * Apply the upstream default-branch update during a save.
 *
 * The update is optional: requests without {@link SaveGitHubDeps.updateFromDefault}
 * leave the save flow unchanged.
 *
 * @param projectId - Project id of the draft.
 * @param repo - Opened persistent draft repository.
 * @param deps - Injected save dependencies.
 * @returns A conflicted save result when the update conflicts, otherwise null.
 */
export async function applyUpstreamUpdate(
  projectId: string,
  repo: SaveGitHubRepo,
  deps: SaveGitHubDeps,
): Promise<SaveGitHubResult | null> {
  return (await runUpstreamUpdate(projectId, repo, deps)).result;
}

export default applyUpstreamUpdate;
