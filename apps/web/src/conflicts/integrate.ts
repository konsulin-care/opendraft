/* eslint-disable max-params -- injected git helpers mirror positional git signatures */
/**
 * Integrate a moved remote draft branch into the local draft branch.
 *
 * The save flow calls this after committing local edits. A clean three-way
 * merge becomes a two-parent commit that is pushed immediately. Undecided
 * hunks save a conflict session and leave the local branch and remote alone.
 */
import type { Decisions, TreeMerge } from '@opendraft/manuscript';
import type { CommitTreeOptions, MergeCommitAuthor, PathAuthor } from '@opendraft/git';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import { isSuggestionPath } from '../suggest/file-diff';
import type { ConflictSession, RemoteAuthor, SessionStore } from './session-store';
/** Commit message used for a save merge commit. */
export const INTEGRATE_COMMIT_MESSAGE = 'Merge remote draft changes';
/** An opened persistent draft repository. */
export interface IntegrateRepo {
  fs: unknown;
  dir: string;
  branch: string;
}
/** Registry operations needed by {@link integrateRemote}. */
export interface IntegrateRegistry {
  get: (id: string) => Promise<ProjectRecord | undefined>;
  setSource?: (id: string, source: ProjectSourceGitHub) => Promise<unknown>;
}
/** The three tree sides supplied to the merge engine. */
export interface IntegrateTreeSides {
  base: ReadonlyMap<string, string>;
  remote: ReadonlyMap<string, string>;
  local: ReadonlyMap<string, string>;
}
/** Injected dependencies of {@link integrateRemote}. */
export interface IntegrateDeps {
  registry: IntegrateRegistry;
  openRepo: (project: ProjectRecord) => Promise<IntegrateRepo>;
  fetch: (fs: unknown, dir: string, url: string, branch: string) => Promise<void>;
  remoteHead: (fs: unknown, dir: string, branch: string) => Promise<string | null>;
  headSha: (fs: unknown, dir: string) => Promise<string>;
  findMergeBaseDeepening: (
    fs: unknown,
    dir: string,
    a: string,
    b: string,
    deepen: (round: number) => Promise<void>,
  ) => Promise<string>;
  readCommitFiles: (
    fs: unknown,
    dir: string,
    oid: string,
    filter: (path: string) => boolean,
  ) => Promise<Map<string, string>>;
  readWorkingFiles: (fs: unknown, dir: string) => Promise<Map<string, string>>;
  mergeTree: (sides: IntegrateTreeSides) => Promise<TreeMerge>;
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
  listPathAuthors: (
    fs: unknown,
    dir: string,
    opts: { base: string; tip: string; path: string },
  ) => Promise<PathAuthor[]>;
  checkoutToWorkspace: (projectId: string) => Promise<void>;
  relayUrl: (owner: string, repo: string) => string;
  sessionStore: SessionStore;
  author?: MergeCommitAuthor;
  deepen?: (round: number) => Promise<void>;
  fastForward?: (
    fs: unknown,
    dir: string,
    branch: string,
    sha: string,
  ) => Promise<void>;
}
/** Result of {@link integrateRemote}. */
export type IntegrateResult =
  | { kind: 'current' }
  | { kind: 'fast-forward' }
  | { kind: 'merged'; sha: string; authors: string[] }
  | { kind: 'conflicted'; count: number };
const DEFAULT_AUTHOR: MergeCommitAuthor = { name: 'OpenDraft', email: 'opendraft@example.com' };
/** Load the GitHub source of a draft project. */
async function loadSource(
  projectId: string,
  deps: IntegrateDeps,
): Promise<ProjectSourceGitHub> {
  const project = await deps.registry.get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  if (project.source.kind !== 'github') {
    throw new Error(`Project is not a GitHub project: ${projectId}`);
  }
  return project.source;
}
/** Keep only suggestion-scoped files from a repository tree. */
function scoped(files: ReadonlyMap<string, string>): Map<string, string> {
  return new Map([...files].filter(([path]) => isSuggestionPath(path)));
}
/** Paths whose content differs between the base and remote trees. */
function remoteChangedPaths(
  base: ReadonlyMap<string, string>,
  remote: ReadonlyMap<string, string>,
): string[] {
  const paths = new Set([...base.keys(), ...remote.keys()]);
  return [...paths]
    .filter((path) => base.get(path) !== remote.get(path))
    .sort((a, b) => a.localeCompare(b));
}

/** Remote authors per path plus their distinct names in discovery order. */
interface CollectedAuthors {
  byPath: Record<string, RemoteAuthor[]>;
  names: string[];
}

/** Collect the remote authors of every path changed between base and remote. */
async function collectAuthors(
  paths: string[],
  baseSha: string,
  remoteSha: string,
  fs: unknown,
  dir: string,
  deps: IntegrateDeps,
): Promise<CollectedAuthors> {
  const byPath: Record<string, RemoteAuthor[]> = {};
  const names: string[] = [];
  const seen = new Set<string>();
  for (const path of paths) {
    const entries = await deps.listPathAuthors(fs, dir, {
      base: baseSha,
      tip: remoteSha,
      path,
    });
    byPath[path] = entries.map((entry) => ({
      name: entry.name,
      timestamp: new Date(entry.timestamp * 1000).toISOString(),
    }));
    for (const entry of entries) {
      if (seen.has(entry.name)) continue;
      seen.add(entry.name);
      names.push(entry.name);
    }
  }
  return { byPath, names };
}

/** Store the integrated commit as the new synced source. */
async function storeIntegrated(
  projectId: string,
  source: ProjectSourceGitHub,
  sha: string,
  deps: IntegrateDeps,
): Promise<void> {
  await deps.registry.setSource?.(projectId, {
    ...source,
    pushed: true,
    syncedSha: sha,
  });
}

/** Fast-forward the local branch to the fetched remote head. */
async function fastForwardTo(
  projectId: string,
  source: ProjectSourceGitHub,
  repo: IntegrateRepo,
  remoteSha: string,
  remote: Map<string, string>,
  local: Map<string, string>,
  deps: IntegrateDeps,
): Promise<void> {
  const files = new Map<string, string | null>();
  for (const [path, content] of remote) files.set(path, content);
  for (const path of local.keys()) if (!remote.has(path)) files.set(path, null);
  if (deps.fastForward) {
    await deps.fastForward(repo.fs, repo.dir, repo.branch, remoteSha);
  } else {
    await deps.commitTree(repo.fs, repo.dir, {
      branch: repo.branch,
      parents: [remoteSha],
      files,
      message: INTEGRATE_COMMIT_MESSAGE,
      author: deps.author ?? DEFAULT_AUTHOR,
    });
  }
  await deps.checkoutToWorkspace(projectId);
  await storeIntegrated(projectId, source, remoteSha, deps);
}

/**
 * Integrate a moved remote draft branch into the local branch.
 *
 * @param projectId Project id of the draft.
 * @param deps Injected git, registry, workspace and conflict dependencies.
 * @returns Up-to-date, fast-forwarded, merged with authors, or conflicted.
 */
// eslint-disable-next-line max-lines-per-function -- single integration flow is easier to audit
export async function integrateRemote(
  projectId: string,
  deps: IntegrateDeps,
): Promise<IntegrateResult> {
  const project = await deps.registry.get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const source = await loadSource(projectId, deps);
  const repo = await deps.openRepo(project);
  const url = deps.relayUrl(source.owner, source.repo);

  await deps.fetch(repo.fs, repo.dir, url, source.branch);
  const remoteSha = await deps.remoteHead(repo.fs, repo.dir, source.branch);
  if (remoteSha === null || remoteSha === source.syncedSha) {
    return { kind: 'current' };
  }

  const localSha = await deps.headSha(repo.fs, repo.dir);
  const deepen = deps.deepen
    ?? (async (): Promise<void> => {
      await deps.fetch(repo.fs, repo.dir, url, source.branch);
    });
  const baseSha = await deps.findMergeBaseDeepening(
    repo.fs,
    repo.dir,
    localSha,
    remoteSha,
    deepen,
  );

  if (baseSha === localSha) {
    const remote = scoped(
      await deps.readCommitFiles(repo.fs, repo.dir, remoteSha, isSuggestionPath),
    );
    const local = scoped(await deps.readWorkingFiles(repo.fs, repo.dir));
    await fastForwardTo(projectId, source, repo, remoteSha, remote, local, deps);
    return { kind: 'fast-forward' };
  }
  if (baseSha === remoteSha) return { kind: 'current' };

  const base = scoped(
    await deps.readCommitFiles(repo.fs, repo.dir, baseSha, isSuggestionPath),
  );
  const remote = scoped(
    await deps.readCommitFiles(repo.fs, repo.dir, remoteSha, isSuggestionPath),
  );
  const local = scoped(await deps.readWorkingFiles(repo.fs, repo.dir));
  const changedPaths = remoteChangedPaths(base, remote);

  const merge = await deps.mergeTree({ base, remote, local });
  const decisions = await deps.sessionStore.decisionsFor(merge);
  const resolved = deps.resolveTree(merge, decisions);

  if (resolved === null) {
    const authors = await collectAuthors(
      changedPaths, baseSha, remoteSha, repo.fs, repo.dir, deps,
    );
    const session: ConflictSession = {
      kind: 'save',
      baseSha,
      localSha,
      remoteSha,
      branch: repo.branch,
      merge,
      authors: authors.byPath,
      createdAt: new Date().toISOString(),
    };
    await deps.sessionStore.saveSession(session);
    let count = 0;
    for (const file of merge.files) {
      for (const segment of file.segments) {
        if (segment.kind === 'conflict' && decisions[segment.hunk.id] === undefined) {
          count += 1;
        }
      }
    }
    return { kind: 'conflicted', count };
  }

  const sha = await deps.commitTree(repo.fs, repo.dir, {
    branch: repo.branch,
    parents: [localSha, remoteSha],
    baseTree: remoteSha,
    files: resolved,
    message: INTEGRATE_COMMIT_MESSAGE,
    author: deps.author ?? DEFAULT_AUTHOR,
  });
  await deps.push(repo.fs, repo.dir, url, source.branch);
  await storeIntegrated(projectId, source, sha, deps);
  const authors = await collectAuthors(
    changedPaths, baseSha, remoteSha, repo.fs, repo.dir, deps,
  );
  return { kind: 'merged', sha, authors: authors.names };
}

export default integrateRemote;
