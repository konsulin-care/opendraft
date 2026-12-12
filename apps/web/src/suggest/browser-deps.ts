/**
 * Browser wiring for the suggestion flow.
 *
 * Every factory lazily loads git so the reader path never pays for it until a
 * suggestion starts. The merge helpers live here so the repository wiring can
 * keep its own module under the size limit.
 */
import { workspaceManager } from '@opendraft/workspace';
import type { ProjectSourceGitHub } from '@opendraft/workspace';
import type { FsClient } from '../../../../packages/git/node_modules/isomorphic-git/index.js';
import { createConflictSessionStore } from '../conflicts/session-store';
import type { SessionStore } from '../conflicts/session-store';
import { createWorkspaceConflictStorage } from '../conflicts/workspace-conflict-storage';
import type { IntegrateDeps } from '../conflicts/integrate';
import { abortMerge, finishMerge } from '../conflicts/finish';
import type { AbortMergeResult, FinishDeps, FinishMergeResult } from '../conflicts/finish';
import type {
  BffSession,
  ForkResult,
  PullRequestInput,
  PullRequestResult,
} from '../github/bff-client';
import { createPullRequest, forkRepo } from '../github/bff-client';
import {
  deleteSuggestionBranch,
  findSuggestionPull as fetchSuggestionPull,
  listSuggestionBranches as fetchSuggestionBranches,
  syncFork,
} from '../github/bff-suggest';
import type { SuggestionBranch, SuggestionPull } from '../github/bff-suggest';
import { projectRegistry } from '../hooks/useProjects';
import { sweepBranches } from './cleanup-branches';
import type { SweepDeps } from './cleanup-branches';
import { createWaitForFork } from './fork-ready-deps';
import { applyDraftName } from './name-draft';
import { openProjectRepo } from './project-repo';
import {
  createMergeContext,
  createProjectRepoDeps,
  createRestartBrowserDeps,
  integrateProject,
  mergeShared,
  prepareProjectDraft,
} from './repo-deps';
import type { MergeContext } from './repo-deps';
import type { RestartDeps } from './restart';
import type { StartSuggestionDeps } from './start';
import { completeRestart } from './restart-merge';
import type { RestartMergeDeps } from './restart-merge';
import type { CheckSuggestionDeps } from './status';
import type { SendSuggestionDeps, SubmitDeps } from './submit';
import { createSaveDeps } from './save-deps';

export { createSaveDeps };

type GitModule = typeof import('@opendraft/git');
type IsoGit =
  typeof import('../../../../packages/git/node_modules/isomorphic-git/index.js').default;
type GitRemoteOptions = ConstructorParameters<GitModule['RemoteGit']>[0];
type GitHttp = GitRemoteOptions['http'];
type GitFs = Parameters<GitModule['commitFilesOnBranch']>[0];
interface BrowserGit {
  git: GitModule;
  http: GitHttp;
}

async function loadGit(): Promise<BrowserGit> {
  await import('../github/buffer-polyfill');
  const git = await import('@opendraft/git');
  const http = (
    await import('../../../../packages/git/node_modules/isomorphic-git/http/web/index.js')
  ).default;
  return { git, http };
}

function getWorkspace(id: string) {
  return workspaceManager.get(id);
}

function projectStore() {
  return {
    list: () => projectRegistry.list(),
    create: (name: string, source?: ProjectSourceGitHub) =>
      projectRegistry.create(name, source),
    get: (id: string) => projectRegistry.get(id),
    setSource: async (id: string, source: ProjectSourceGitHub) => {
      const updated = await projectRegistry.setSource(id, source);
      return { id: updated.id, source };
    },
  };
}

function listSuggestionBranches(
  owner: string,
  repo: string,
  prefix: string,
): Promise<SuggestionBranch[]> {
  return fetchSuggestionBranches(owner, repo, prefix);
}

function findSuggestionPull(
  owner: string,
  repo: string,
  head: string,
): Promise<SuggestionPull | null> {
  return fetchSuggestionPull(owner, repo, head);
}

function forkRepository(owner: string, repo: string): Promise<ForkResult> {
  return forkRepo(owner, repo);
}

function createPull(
  owner: string,
  repo: string,
  input: PullRequestInput,
): Promise<PullRequestResult> {
  return createPullRequest(owner, repo, input);
}

/** Build the dependencies of {@link startSuggestion}. */
export async function createStartDeps(): Promise<StartSuggestionDeps> {
  return {
    registry: projectStore(),
    getWorkspace,
    forkRepo: forkRepository,
    waitForFork: createWaitForFork(),
    syncFork: (owner, repo, branch) => syncFork(owner, repo, branch),
    listSuggestionBranches,
    findSuggestionPull,
    prepareRepo: prepareProjectDraft,
  };
}

async function applyDraftNameFor(
  projectId: string,
  name: string,
  session: BffSession,
): Promise<string> {
  const [deps, project, browser] = await Promise.all([
    createProjectRepoDeps(session),
    projectRegistry.get(projectId),
    loadGit(),
  ]);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const repo = await openProjectRepo(project, deps);
  const local = new browser.git.LocalRepo(repo.fs as GitFs, repo.dir);
  return applyDraftName(projectId, name, {
    registry: projectStore(),
    login: session.login,
    repo: {
      renameBranch: (oldName, newName) => local.renameBranch(oldName, newName),
    },
  });
}

/** Build the dependencies of {@link submitSuggestion}. */
export async function createSubmitDeps(
  session: BffSession,
): Promise<SubmitDeps & SendSuggestionDeps> {
  const save = await createSaveDeps(session);
  return {
    ...save,
    applyName: (projectId, name) => applyDraftNameFor(projectId, name, session),
    findSuggestionPull,
    createPullRequest: createPull,
  };
}

/** Build the dependencies of {@link checkSuggestion}. */
export async function createCheckDeps(): Promise<CheckSuggestionDeps> {
  return { listSuggestionBranches, findSuggestionPull };
}

/** Sweep the signed-in viewer's stale remote draft branches. */
export async function sweepOwnBranches(
  source: ProjectSourceGitHub,
  session: BffSession,
): Promise<unknown> {
  const deps: SweepDeps = {
    listSuggestionBranches,
    findSuggestionPull,
    deleteBranch: deleteSuggestionBranch,
  };
  return sweepBranches(source, session.login, deps);
}

/** Build the dependencies of {@link restartSuggestion} and {@link pullLatest}. */
export async function createRestartDeps(
  session: BffSession,
  projectId?: string,
): Promise<RestartDeps> {
  return {
    ...(await createRestartBrowserDeps(session, projectId)),
    sweepBranches: (source) => sweepOwnBranches(source, session),
  };
}

/** Open the conflict store of a project's workspace. */
export async function projectConflictStore(projectId: string): Promise<SessionStore> {
  const workspace = await workspaceManager.get(projectId);
  return createConflictSessionStore(createWorkspaceConflictStorage(workspace));
}

/** Resolve a remote-tracking branch head, or null when it does not exist. */
export async function remoteBranchHead(
  iso: IsoGit,
  fs: unknown,
  dir: string,
  branch: string,
): Promise<string | null> {
  try {
    return await iso.resolveRef({
      fs: fs as FsClient,
      dir,
      ref: `refs/remotes/origin/${branch}`,
    });
  } catch {
    return null;
  }
}

/** Reset a local branch to a commit and check it out. */
export async function resetBranch(
  iso: IsoGit,
  fs: unknown,
  dir: string,
  target: { branch: string; sha: string },
): Promise<void> {
  const ref = `refs/heads/${target.branch}`;
  await iso.writeRef({ fs: fs as FsClient, dir, ref, value: target.sha, force: true });
  await iso.checkout({ fs: fs as FsClient, dir, ref: target.branch, force: true });
}

// eslint-disable-next-line max-params -- mirrors the positional git helper
function findBase(
  fs: unknown,
  dir: string,
  a: string,
  b: string,
  deepen: (round: number) => Promise<void>,
): ReturnType<IntegrateDeps['findMergeBaseDeepening']> {
  return import('@opendraft/git').then(({ findMergeBaseDeepening }) =>
    findMergeBaseDeepening(fs as FsClient, dir, a, b, deepen),
  );
}

/** Find the merge base of two commits, deepening a shallow clone as needed. */
// eslint-disable-next-line max-params -- mirrors the positional git helper
export function findMergeBaseDeepening(
  fs: unknown,
  dir: string,
  a: string,
  b: string,
  deepen: (round: number) => Promise<void>,
): ReturnType<IntegrateDeps['findMergeBaseDeepening']> {
  return findBase(fs, dir, a, b, deepen);
}

async function finishDepsFor(
  ctx: MergeContext,
  projectId: string,
  session: BffSession,
): Promise<FinishDeps> {
  const shared = await mergeShared(ctx, projectId);
  return {
    ...shared,
    integrateRemote: (id) => integrateProject(ctx, id),
    completeRestart: (id, files) =>
      completeRestart(id, files, { ...shared, session } as RestartMergeDeps),
  };
}

/** Finish a pending merge and push it. */
export async function finishProjectMerge(
  session: BffSession,
  projectId: string,
): Promise<FinishMergeResult> {
  const ctx = await createMergeContext(session);
  return finishMerge(projectId, await finishDepsFor(ctx, projectId, session));
}

/** Abort a pending merge, restoring the pre-merge branch. */
export async function abortProjectMerge(
  session: BffSession,
  projectId: string,
): Promise<AbortMergeResult> {
  const ctx = await createMergeContext(session);
  return abortMerge(projectId, await finishDepsFor(ctx, projectId, session));
}

/** Build the restart merge dependencies bound to one project. */
export async function restartMergeDeps(
  ctx: MergeContext,
  projectId: string,
  session: BffSession,
): Promise<RestartMergeDeps> {
  return { ...(await mergeShared(ctx, projectId)), session };
}
