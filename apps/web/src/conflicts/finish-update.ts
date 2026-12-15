/* eslint-disable max-params -- injected git helpers mirror positional git signatures */
/**
 * Finish a pending update conflict session.
 *
 * The resolved files become a merge commit of the upstream default branch:
 * a pushed draft gets a two-parent commit that is pushed straight away, while
 * an unpushed draft gets a local single-parent commit on the upstream sha.
 * Both paths advance the stored fork base to the merged upstream commit.
 */
import type { CommitTreeOptions, MergeCommitAuthor } from '@opendraft/git';
import type { ProjectSourceGitHub } from '@opendraft/workspace';
import { fileDigest } from '../suggest/file-diff';
import type { FinishDeps, FinishMergeResult } from './finish';
import { pushDraft } from './finish';
import type { ConflictSession } from './session-store';

/** Author used when the caller does not provide one. */
const DEFAULT_AUTHOR: MergeCommitAuthor = {
  name: 'OpenDraft',
  email: 'opendraft@example.com',
};

/**
 * Finish an update session by committing the resolved tree and syncing it.
 *
 * @param projectId Project id of the draft.
 * @param session The pending update conflict session.
 * @param resolved Resolved tree keyed by repository-relative path.
 * @param deps Injected git, registry, workspace and conflict dependencies.
 * @returns The merge outcome, including push rejection and offline handling.
 */
export async function finishUpdate(
  projectId: string,
  session: ConflictSession,
  resolved: Map<string, string | null>,
  deps: FinishDeps,
): Promise<FinishMergeResult> {
  const project = await deps.registry.get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  if (project.source.kind !== 'github') {
    throw new Error(`Project is not a GitHub project: ${projectId}`);
  }
  const source: ProjectSourceGitHub = project.source;
  const repo = await deps.openRepo(project);
  const options: CommitTreeOptions = {
    branch: session.branch,
    parents: source.pushed
      ? [session.localSha, session.remoteSha]
      : [session.remoteSha],
    baseTree: session.remoteSha,
    files: resolved,
    message: `Merge ${source.upstream.defaultBranch} into draft`,
    author: deps.author ?? DEFAULT_AUTHOR,
  };
  const sha = await deps.commitTree(repo.fs, repo.dir, options);

  if (source.pushed) {
    const failure = await pushDraft(
      projectId,
      repo,
      deps.relayUrl(source.owner, source.repo),
      source.branch,
      deps,
    );
    if (failure !== null) return failure;
  }

  const files = await deps.readWorkingFiles(repo.fs, repo.dir);
  await deps.registry.setSource?.(projectId, {
    ...source,
    pushed: source.pushed,
    syncedSha: source.pushed ? sha : session.remoteSha,
    forkBase: session.remoteSha,
    digest: fileDigest(files),
  });
  await deps.checkoutToWorkspace(projectId);
  await deps.sessionStore.abortSession();
  return { kind: 'merged', sha };
}

export default finishUpdate;
