/* eslint-disable max-params -- injected git helpers mirror positional git signatures */
/**
 * Finish or abort a pending conflict session.
 *
 * Finishing resolves the tree with the stored decisions and turns it into a
 * two-parent merge commit that is pushed straight away. A rejected push
 * re-integrates the moved remote branch so only new hunks surface. Aborting
 * restores the pre-merge branch and keeps the decisions for a later merge.
 */
import type { Decisions, TreeMerge } from '@opendraft/manuscript';
import type { CommitTreeOptions, MergeCommitAuthor } from '@opendraft/git';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import { fileDigest } from '../suggest/file-diff';
import { finishUpdate } from './finish-update';
import { INTEGRATE_COMMIT_MESSAGE } from './integrate';
import type { SessionStore } from './session-store';

/** Author used when the caller does not provide one. */
const DEFAULT_AUTHOR: MergeCommitAuthor = {
  name: 'OpenDraft',
  email: 'opendraft@example.com',
};

/** An opened persistent draft repository. */
export interface FinishRepo {
  fs: unknown;
  dir: string;
  branch: string;
}

/** Registry operations needed by {@link finishMerge} and {@link abortMerge}. */
export interface FinishRegistry {
  get: (id: string) => Promise<ProjectRecord | undefined>;
  setSource?: (id: string, source: ProjectSourceGitHub) => Promise<unknown>;
}

/** Injected dependencies of {@link finishMerge} and {@link abortMerge}. */
export interface FinishDeps {
  registry: FinishRegistry;
  openRepo: (project: ProjectRecord) => Promise<FinishRepo>;
  resolveTree: (
    merge: TreeMerge,
    decisions: Decisions,
  ) => Map<string, string | null> | null;
  commitTree: (
    fs: unknown,
    dir: string,
    opts: CommitTreeOptions,
  ) => Promise<string>;
  push: (fs: unknown, dir: string, url: string, branch: string) => Promise<void>;
  readWorkingFiles: (fs: unknown, dir: string) => Promise<Map<string, string>>;
  checkoutToWorkspace: (projectId: string) => Promise<void>;
  resetBranch: (
    fs: unknown,
    dir: string,
    branch: string,
    sha: string,
  ) => Promise<void>;
  integrateRemote: (projectId: string) => Promise<unknown>;
  completeRestart: (
    projectId: string,
    files: Map<string, string | null>,
  ) => Promise<unknown>;
  isNetworkFailure: (error: unknown) => boolean;
  relayUrl: (owner: string, repo: string) => string;
  sessionStore: SessionStore;
  author?: MergeCommitAuthor;
}

/** Outcome of {@link finishMerge}. */
export type FinishMergeResult =
  | { kind: 'merged'; sha: string }
  | { kind: 'restart' }
  | { kind: 'reintegrated' }
  | { kind: 'pending' }
  | { kind: 'unresolved'; count: number }
  | { kind: 'idle' };

/** Outcome of {@link abortMerge}. */
export type AbortMergeResult = { kind: 'aborted' } | { kind: 'idle' };

/** Count hunks that still have no decision. */
function undecidedCount(merge: TreeMerge, decisions: Decisions): number {
  let count = 0;
  for (const file of merge.files) {
    for (const segment of file.segments) {
      if (segment.kind === 'conflict' && decisions[segment.hunk.id] === undefined) {
        count += 1;
      }
    }
  }
  return count;
}

/** Whether a thrown value is a rejected push with the given reason. */
function isPushRejection(error: unknown, reason: string): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = 'code' in error ? String((error as { code: unknown }).code) : '';
  if (code !== 'PushRejectedError') return false;
  const data = (error as { data?: { reason?: unknown } }).data;
  return data?.reason === reason;
}

/** Load a project, requiring a GitHub-backed source. */
async function loadProject(
  projectId: string,
  deps: FinishDeps,
): Promise<ProjectRecord & { source: ProjectSourceGitHub }> {
  const project = await deps.registry.get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  if (project.source.kind !== 'github') {
    throw new Error(`Project is not a GitHub project: ${projectId}`);
  }
  return { ...project, source: project.source };
}

/** Record a finished merge as the new synced source. */
async function storeMerged(
  projectId: string,
  source: ProjectSourceGitHub,
  repo: FinishRepo,
  sha: string,
  deps: FinishDeps,
): Promise<void> {
  const files = await deps.readWorkingFiles(repo.fs, repo.dir);
  await deps.registry.setSource?.(projectId, {
    ...source,
    pushed: true,
    syncedSha: sha,
    digest: fileDigest(files),
  });
}

/** Delegate a restart session to the restart flow and drop the session. */
async function finishRestart(
  projectId: string,
  resolved: Map<string, string | null>,
  deps: FinishDeps,
): Promise<FinishMergeResult> {
  await deps.completeRestart(projectId, resolved);
  await deps.sessionStore.purgeSession();
  return { kind: 'restart' };
}

/**
 * Push a session branch and recover from a rejected or offline push.
 *
 * @param projectId Project id of the draft.
 * @param repo The opened draft repository.
 * @param url Relay URL of the push-target repository.
 * @param branch Branch to push.
 * @param deps Injected git, registry, workspace and conflict dependencies.
 * @returns A reintegrated or pending result, or null when the push succeeded.
 */
export async function pushDraft(
  projectId: string,
  repo: FinishRepo,
  url: string,
  branch: string,
  deps: FinishDeps,
): Promise<FinishMergeResult | null> {
  try {
    await deps.push(repo.fs, repo.dir, url, branch);
    return null;
  } catch (error) {
    if (isPushRejection(error, 'not-fast-forward')) {
      await deps.sessionStore.abortSession();
      await deps.integrateRemote(projectId);
      return { kind: 'reintegrated' };
    }
    await deps.sessionStore.abortSession();
    if (deps.isNetworkFailure(error)) return { kind: 'pending' };
    throw error;
  }
}

/** Push the merge commit and handle a rejected or offline push. */
async function pushMerged(
  projectId: string,
  source: ProjectSourceGitHub,
  repo: FinishRepo,
  sha: string,
  deps: FinishDeps,
): Promise<FinishMergeResult> {
  const failure = await pushDraft(
    projectId,
    repo,
    deps.relayUrl(source.owner, source.repo),
    source.branch,
    deps,
  );
  if (failure !== null) return failure;
  await storeMerged(projectId, source, repo, sha, deps);
  await deps.checkoutToWorkspace(projectId);
  await deps.sessionStore.abortSession();
  return { kind: 'merged', sha };
}

/**
 * Finish the pending conflict session of a project.
 *
 * @param projectId Project id of the draft.
 * @param deps Injected git, registry, workspace and conflict dependencies.
 * @returns The merge outcome, or idle when no session is pending.
 */
export async function finishMerge(
  projectId: string,
  deps: FinishDeps,
): Promise<FinishMergeResult> {
  const session = await deps.sessionStore.loadSession();
  if (session === null) return { kind: 'idle' };
  const decisions = await deps.sessionStore.decisionsFor(session.merge);
  const resolved = deps.resolveTree(session.merge, decisions);
  if (resolved === null) {
    return { kind: 'unresolved', count: undecidedCount(session.merge, decisions) };
  }
  if (session.kind === 'restart') {
    return finishRestart(projectId, resolved, deps);
  }
  if (session.kind === 'update') {
    return finishUpdate(projectId, session, resolved, deps);
  }
  const project = await loadProject(projectId, deps);
  const source = project.source;
  const repo = await deps.openRepo(project);
  const sha = await deps.commitTree(repo.fs, repo.dir, {
    branch: session.branch,
    parents: [session.localSha, session.remoteSha],
    baseTree: session.remoteSha,
    files: resolved,
    message: INTEGRATE_COMMIT_MESSAGE,
    author: deps.author ?? DEFAULT_AUTHOR,
  });
  return pushMerged(projectId, source, repo, sha, deps);
}

/**
 * Restore the pre-merge branch of the pending session.
 *
 * @param projectId Project id of the draft.
 * @param deps Injected git, registry, workspace and conflict dependencies.
 * @returns The abort outcome, or idle when no session is pending.
 */
export async function abortMerge(
  projectId: string,
  deps: FinishDeps,
): Promise<AbortMergeResult> {
  const session = await deps.sessionStore.loadSession();
  if (session === null) return { kind: 'idle' };
  const project = await deps.registry.get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const repo = await deps.openRepo(project);
  await deps.resetBranch(repo.fs, repo.dir, session.branch, session.localSha);
  await deps.checkoutToWorkspace(projectId);
  await deps.sessionStore.abortSession();
  return { kind: 'aborted' };
}

export default finishMerge;
