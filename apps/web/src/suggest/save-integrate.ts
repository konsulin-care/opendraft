/**
 * Glue between {@link saveDraft} and the three-way merge engine.
 *
 * The save flow only needs one integration call. This module adds the pending
 * session guard in front of {@link integrateRemote} and keeps the error
 * classifier used by saves and merge finishes in one place.
 */

import type { Decisions, TreeMerge } from '@opendraft/manuscript';
import { integrateRemote } from '../conflicts/integrate';
import type { IntegrateDeps, IntegrateResult } from '../conflicts/integrate';
import { fileDigest } from './file-diff';
import type { SaveGitHubDeps, SaveGitHubRepo, SaveGitHubResult } from './save';

export type { IntegrateResult } from '../conflicts/integrate';

/**
 * Decide whether a thrown value looks like a network failure.
 *
 * @param error Thrown value from a git or HTTP operation.
 * @returns True when the failure should keep the commit as a pending save.
 */
export function isNetworkFailure(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (typeof error !== 'object' || error === null) return false;
  const code = 'code' in error ? String((error as { code: unknown }).code) : '';
  if (/network|fetch|timeout|offline/i.test(code)) return true;
  if (code === 'HttpError') {
    const status = (error as { data?: { statusCode?: number } }).data?.statusCode;
    return status === undefined || status >= 500 || status === 408 || status === 429;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /failed to fetch|network|offline|timeout/i.test(message);
}

/**
 * Build a conflicted save outcome with the `{ kind, count }` contract shape.
 *
 * The legacy `sha` field stays non-enumerable so equality checks and JSON
 * output only see `kind` and `count`.
 *
 * @param count - Number of undecided conflict hunks.
 * @param sha - Pre-merge branch tip for legacy callers.
 * @returns A conflicted save result.
 */
export function conflictedResult(count: number, sha: string): SaveGitHubResult {
  const result = { kind: 'conflicted' as const, count };
  Object.defineProperty(result, 'sha', { value: sha, enumerable: false });
  return result as unknown as SaveGitHubResult;
}

/** Refresh the stored digest from the current repository worktree. */
async function refreshDigest(
  projectId: string,
  repo: SaveGitHubRepo,
  deps: SaveGitHubDeps,
): Promise<void> {
  const project = await deps.registry.get(projectId);
  if (project?.source.kind !== 'github') return;
  const files = await deps.readWorkingFiles(repo.fs, repo.dir);
  await deps.registry.setSource(projectId, {
    ...project.source,
    digest: fileDigest(files),
  });
}

/** Rebase onto a moved remote draft branch when no merge engine is injected. */
async function rebaseIfMoved(
  projectId: string,
  repo: SaveGitHubRepo,
  deps: SaveGitHubDeps,
): Promise<void> {
  const project = await deps.registry.get(projectId);
  if (project?.source.kind !== 'github') return;
  const source = project.source;
  if (!source.pushed || !source.syncedSha) return;
  const branch = source.branch;
  await deps.fetch(repo.fs, repo.dir, deps.relayUrl(source.owner, source.repo), branch);
  const head = await deps.remoteHead(repo.fs, repo.dir, branch);
  if (head === null || head === source.syncedSha) return;
  await deps.rebaseOnto({
    fs: repo.fs, dir: repo.dir, branch, onto: `origin/${branch}`,
    from: source.syncedSha, resolve: deps.resolveConflicts,
  });
}

/**
 * Integrate the moved remote branch before a save push.
 *
 * @param projectId Project id of the draft.
 * @param repo Opened persistent draft repository.
 * @param deps Injected save dependencies.
 * @returns A finished save result, or null when the caller should push.
 */
export async function integrateSave(
  projectId: string,
  repo: SaveGitHubRepo,
  deps: SaveGitHubDeps,
): Promise<SaveGitHubResult | null> {
  if (!deps.integrateRemote) {
    await rebaseIfMoved(projectId, repo, deps);
    return null;
  }
  const integrated = await deps.integrateRemote(projectId);
  if (integrated.kind === 'conflicted') {
    return conflictedResult(integrated.count, await deps.headSha(repo.fs, repo.dir));
  }
  if (integrated.kind === 'merged') {
    await refreshDigest(projectId, repo, deps);
    return { kind: 'merged', sha: integrated.sha, authors: integrated.authors };
  }
  if (integrated.kind === 'fast-forward') {
    const sha = await deps.headSha(repo.fs, repo.dir);
    await refreshDigest(projectId, repo, deps);
    return { kind: 'saved', sha };
  }
  return null;
}

/** Count the conflict hunks of a merge that still have no decision. */
function undecidedCount(merge: TreeMerge, decisions: Decisions): number {
  let count = 0;
  for (const file of merge.files) {
    for (const segment of file.segments) {
      const hunk = segment.kind === 'conflict' ? segment.hunk : null;
      if (hunk !== null && decisions[hunk.id] === undefined) count += 1;
    }
  }
  return count;
}

/**
 * Build the save integration call around a pending conflict session.
 *
 * A session that is already waiting blocks the save: the call reports the
 * current conflict count without fetching or pushing. Otherwise it delegates
 * to the three-way merge engine.
 *
 * @param deps Injected integration dependencies, including the session store.
 * @returns A function that integrates the remote draft for a project id.
 */
export function createIntegrateRemote(
  deps: IntegrateDeps,
): (projectId: string) => Promise<IntegrateResult> {
  return async (projectId: string): Promise<IntegrateResult> => {
    const session = await deps.sessionStore.loadSession();
    if (session !== null) {
      const decisions = await deps.sessionStore.decisionsFor(session.merge);
      return { kind: 'conflicted', count: undecidedCount(session.merge, decisions) };
    }
    return integrateRemote(projectId, deps);
  };
}

/**
 * Integrate the remote draft of a project once, with the session guard.
 *
 * @param projectId Project id of the draft.
 * @param deps Injected integration dependencies.
 * @returns The integration outcome.
 */
export function integrateDraft(
  projectId: string,
  deps: IntegrateDeps,
): Promise<IntegrateResult> {
  return createIntegrateRemote(deps)(projectId);
}

export default integrateDraft;
