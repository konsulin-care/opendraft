/**
 * Browser wiring for the persistent project repository.
 *
 * Git, its Buffer polyfill and the isomorphic-git HTTP client load lazily, so
 * ordinary editor pages never pay for git until a project repository opens.
 */
import { mergeTree, resolveTree } from '@opendraft/manuscript';
import { workspaceManager } from '@opendraft/workspace';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import type { FsClient } from '../../../../packages/git/node_modules/isomorphic-git/index.js';
import type { HttpClient } from '../../../../packages/git/node_modules/isomorphic-git/http/web/index.js';
import type { FinishDeps } from '../conflicts/finish';
import type { IntegrateDeps, IntegrateResult } from '../conflicts/integrate';
import type { BffSession } from '../github/bff-client';
import { syncFork } from '../github/bff-suggest';
import { projectRegistry } from '../hooks/useProjects';
import { author } from '../reader/convert';
import type { PreparedDraftRepo } from './import';
import { checkoutToWorkspace as checkoutProjectWorkspace, commitWorkspace as commitProjectWorkspace, openProjectRepo } from './project-repo';
import type { ProjectRepoDeps } from './project-repo';
import type { RestartDeps } from './restart';
import type { RestartMergeDeps } from './restart-merge';
import { createIntegrateRemote, isNetworkFailure } from './save-integrate';
import type { SaveClone, SaveGitHubDeps } from './save';
type GitModule = typeof import('@opendraft/git');
type IsoGit =
  typeof import('../../../../packages/git/node_modules/isomorphic-git/index.js').default;
/** Loaded git implementation, its HTTP client and raw isomorphic-git. */
interface BrowserRepoGit {
  git: GitModule;
  iso: IsoGit;
  http: HttpClient;
}
/** Load the Buffer polyfill, git implementation and isomorphic-git HTTP client. */
async function loadGit(): Promise<BrowserRepoGit> {
  await import('../github/buffer-polyfill');
  const git = await import('@opendraft/git');
  const iso = (
    await import('../../../../packages/git/node_modules/isomorphic-git/index.js')
  ).default as IsoGit;
  const http = (
    await import('../../../../packages/git/node_modules/isomorphic-git/http/web/index.js')
  ).default as HttpClient;
  return { git, iso, http };
}
async function repoExists(iso: IsoGit, fs: unknown, dir: string): Promise<boolean> {
  try {
    await iso.resolveRef({ fs: fs as FsClient, dir, ref: 'HEAD' });
    return true;
  } catch {
    return false;
  }
}
async function currentBranch(iso: IsoGit, fs: unknown, dir: string): Promise<string> {
  return (await iso.currentBranch({ fs: fs as FsClient, dir })) ?? '';
}
async function headSha(iso: IsoGit, fs: unknown, dir: string): Promise<string> {
  return iso.resolveRef({ fs: fs as FsClient, dir, ref: 'HEAD' });
}
/** Shared browser dependencies of the three merge flows. */
type MergeShared = Omit<RestartMergeDeps, 'session' | 'sweepBranches'> & {
  push: FinishDeps['push'];
  resetBranch: FinishDeps['resetBranch'];
  findMergeBaseDeepening: IntegrateDeps['findMergeBaseDeepening'];
  isNetworkFailure: FinishDeps['isNetworkFailure'];
};
interface MergeContext {
  git: GitModule;
  iso: IsoGit;
  http: HttpClient;
  repoDeps: ProjectRepoDeps;
  identity: { name: string; email: string };
  registry: ReturnType<typeof projectStore>;
}
export type { MergeContext };
export async function createMergeContext(session: BffSession): Promise<MergeContext> {
  const { git, iso, http } = await loadGit();
  return {
    git,
    iso,
    http,
    repoDeps: await createProjectRepoDeps(session),
    identity: author(session),
    registry: projectStore(),
  };
}
// eslint-disable-next-line max-params -- mirrors the positional git helper
function mergeBaseDeepening(
  fs: unknown,
  dir: string,
  a: string,
  b: string,
  deepen: (round: number) => Promise<void>,
): ReturnType<IntegrateDeps['findMergeBaseDeepening']> {
  return import('./browser-deps').then((helpers) =>
    helpers.findMergeBaseDeepening(fs, dir, a, b, deepen),
  );
}
export async function mergeShared(ctx: MergeContext, projectId: string): Promise<MergeShared> {
  const { git, iso, http, repoDeps, identity, registry } = ctx;
  const helpers = await import('./browser-deps');
  return {
    registry,
    openRepo: (project) => openProjectRepo(project, repoDeps),
    fetch: async (fs, dir, url, branch) => {
      const local = new git.LocalRepo(fs as FsClient, dir, http);
      await local.fetch({ url, ref: branch });
    },
    remoteHead: (fs, dir, branch) => helpers.remoteBranchHead(iso, fs, dir, branch),
    headSha: (fs, dir) => headSha(iso, fs, dir),
    readWorkingFiles: (fs, dir) => git.readWorkingFiles(fs as FsClient, dir),
    readCommitFiles: (fs, dir, oid, filter) =>
      git.readCommitFiles(fs as FsClient, dir, oid, filter),
    mergeTree,
    resolveTree,
    commitTree: (fs, dir, opts) => git.commitTree(fs as FsClient, dir, opts),
    listPathAuthors: (fs, dir, opts) => git.listPathAuthors(fs as FsClient, dir, opts),
    checkoutToWorkspace: (id) => checkoutProjectWorkspace(id, repoDeps),
    renameBranch: async (fs, dir, oldName, newName) => {
      const local = new git.LocalRepo(fs as FsClient, dir);
      await local.renameBranch(oldName, newName);
    },
    relayUrl: (owner, repo) => git.relayUrl(window.location.origin, owner, repo),
    sessionStore: await helpers.projectConflictStore(projectId),
    author: identity,
    push: async (fs, dir, url, branch) => {
      const local = new git.LocalRepo(fs as FsClient, dir, http);
      await local.push({ url, ref: branch });
    },
    resetBranch: (fs, dir, branch, sha) =>
      helpers.resetBranch(iso, fs, dir, { branch, sha }),
    findMergeBaseDeepening: mergeBaseDeepening,
    isNetworkFailure,
  };
}
export async function integrateProject(ctx: MergeContext, projectId: string): Promise<IntegrateResult> {
  const project = await ctx.registry.get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const repo = await openProjectRepo(project, ctx.repoDeps);
  const shared = await mergeShared(ctx, projectId);
  const source = project.source.kind === 'github' ? project.source : null;
  const deps: IntegrateDeps = {
    ...shared,
    openRepo: async () => ({ fs: repo.fs, dir: repo.dir, branch: repo.branch }),
    deepen: async (round) => {
      if (source === null) return;
      await ctx.iso.fetch({
        fs: repo.fs as FsClient,
        http: ctx.http,
        dir: repo.dir,
        url: shared.relayUrl(source.owner, source.repo),
        ref: source.branch,
        singleBranch: true,
        depth: 50 * round,
        relative: true,
      });
    },
  };
  return createIntegrateRemote(deps)(projectId);
}
/** Build the dependencies of the project repository. */
export async function createProjectRepoDeps(session: BffSession): Promise<ProjectRepoDeps> {
  const { git, iso, http } = await loadGit();
  const identity = author(session);
  return {
    getWorkspace: (id) => workspaceManager.get(id),
    openFs: (id) => git.openProjectFs(id),
    repoExists: (fs, dir) => repoExists(iso, fs, dir),
    currentBranch: (fs, dir) => currentBranch(iso, fs, dir),
    headSha: (fs, dir) => headSha(iso, fs, dir),
    clone: async (fs, dir, opts) => {
      const repo = new git.LocalRepo(fs as FsClient, dir, http);
      return repo.cloneShallow({
        url: git.relayUrl(window.location.origin, opts.owner, opts.repo),
        ref: opts.ref,
      });
    },
    ensureBranch: async (fs, dir, branch) => {
      await git.ensureBranch(fs as FsClient, dir, branch);
    },
    readWorkingFiles: (fs, dir) => git.readWorkingFiles(fs as FsClient, dir),
    commitFiles: (fs, dir, opts) => {
      const repo = new git.LocalRepo(fs as FsClient, dir);
      return repo.commitFiles(opts.changes, opts.message, identity);
    },
  };
}
function projectStore() {
  return {
    get: (id: string) => projectRegistry.get(id),
    setSource: async (id: string, source: ProjectSourceGitHub) => {
      const updated = await projectRegistry.setSource(id, source);
      return { id: updated.id, source };
    },
  };
}
async function cloneRepo(
  git: GitModule,
  http: HttpClient,
  opts: { owner: string; repo: string; ref?: string },
): Promise<SaveClone> {
  const remote = new git.RemoteGit({ http });
  const url = git.relayUrl(window.location.origin, opts.owner, opts.repo);
  const cloned = await remote.clone(url, opts.ref);
  return { sha: cloned.sha, fs: remote.fs, dir: remote.dir };
}
/** Build the dependencies of {@link saveDraft}. */
export async function createSaveDeps(session: BffSession): Promise<SaveGitHubDeps> {
  const context = await createMergeContext(session);
  const { git, iso, http, repoDeps } = context;
  const deps: Omit<SaveGitHubDeps, 'rebaseOnto' | 'resolveConflicts'> = {
    registry: context.registry,
    getWorkspace: (id) => workspaceManager.get(id),
    clone: (owner, repo, ref) => cloneRepo(git, http, { owner, repo, ref }),
    relayUrl: (owner, repo) => git.relayUrl(window.location.origin, owner, repo),
    readWorkingFiles: (fs, dir) => git.readWorkingFiles(fs as FsClient, dir),
    commitFilesOnBranch: (fs, dir, opts) =>
      git.commitFilesOnBranch(fs as FsClient, dir, opts),
    push: async (fs, dir, url, branch) => {
      const local = new git.LocalRepo(fs as FsClient, dir, http);
      await local.push({ url, ref: branch });
    },
    session,
    openRepo: (project) => openProjectRepo(project, repoDeps),
    commitWorkspace: (id, message) => commitProjectWorkspace(id, message, repoDeps),
    headSha: (fs, dir) => headSha(iso, fs, dir),
    fetch: async (fs, dir, url, branch) => {
      const local = new git.LocalRepo(fs as FsClient, dir, http);
      await local.fetch({ url, ref: branch });
    },
    remoteHead: async (fs, dir, branch) => {
      const helpers = await import('./browser-deps');
      return helpers.remoteBranchHead(iso, fs, dir, branch);
    },
    unpushed: async (fs, dir, ref) => {
      const local = new git.LocalRepo(fs as FsClient, dir);
      return local.unpushed(ref);
    },
    integrateRemote: (projectId) => integrateProject(context, projectId),
  };
  return deps as SaveGitHubDeps;
}
/** Open or clone a project's persistent repository for a draft. */
export async function prepareProjectDraft(
  project: ProjectRecord,
  branch: string,
  createBranch: boolean,
  session: BffSession,
): Promise<PreparedDraftRepo> {
  const deps = await createProjectRepoDeps(session);
  const repo = await openProjectRepo(project, deps);
  let checkedOut = repo.branch;
  if (createBranch && checkedOut !== branch) {
    const { git } = await loadGit();
    const local = new git.LocalRepo(repo.fs as FsClient, repo.dir);
    await local.renameBranch(checkedOut, branch);
    checkedOut = branch;
  }
  const files = await deps.readWorkingFiles(repo.fs, repo.dir);
  return { sha: repo.sha, branch: checkedOut, files };
}
/** Alias of {@link createProjectRepoDeps}. */
export function createRepoDeps(session: BffSession): Promise<ProjectRepoDeps> {
  return createProjectRepoDeps(session);
}
/** Build the dependencies of restart and pull-latest. */
export async function createRestartBrowserDeps(
  session: BffSession,
  projectId?: string,
): Promise<RestartDeps> {
  const { git, http } = await loadGit();
  const save = await createSaveDeps(session);
  const merge =
    projectId === undefined
      ? {}
      : await (await import('./browser-deps')).restartMergeDeps(
          await createMergeContext(session),
          projectId,
          session,
        );
  return {
    ...save,
    registry: projectStore(),
    checkoutToWorkspace: (id) => checkoutProjectWorkspace(id),
    renameBranch: async (fs, dir, oldName, newName) => {
      const local = new git.LocalRepo(fs as FsClient, dir);
      await local.renameBranch(oldName, newName);
    },
    clone: async (owner, repo, ref) => {
      const remote = new git.RemoteGit({ http });
      const url = git.relayUrl(window.location.origin, owner, repo);
      const cloned = await remote.clone(url, ref);
      const files = await git.readWorkingFiles(remote.fs as FsClient, remote.dir);
      return { sha: cloned.sha, files };
    },
    syncFork: (owner, repo, branch) => syncFork(owner, repo, branch),
    ...merge,
  };
}
export default createProjectRepoDeps;
