/* eslint-disable max-params -- injected git helpers mirror positional git signatures */
/**
 * Pull the latest upstream default branch into an existing draft.
 *
 * The update never commits the workspace and never pushes. A clean merge
 * writes a local commit (two parents for a pushed draft, one for an unpushed
 * draft) and advances the stored fork base. Undecided hunks save an update
 * conflict session that the existing conflict UI resolves.
 */
import type { Decisions, TreeMerge } from '@opendraft/manuscript';
import type { CommitTreeOptions, MergeCommitAuthor, PathAuthor } from '@opendraft/git';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import type { ConflictSession, RemoteAuthor, SessionStore } from '../conflicts/session-store';
import { isSuggestionPath } from './file-diff';

/** An opened persistent draft repository. */
export interface UpdateRepo {
  fs: unknown;
  dir: string;
  branch: string;
}

/** Registry operations needed by {@link updateFromDefault}. */
export interface UpdateRegistry {
  get: (id: string) => Promise<ProjectRecord | undefined>;
  setSource?: (id: string, source: ProjectSourceGitHub) => Promise<unknown>;
}

/** The three tree sides supplied to the merge engine. */
export interface UpdateTreeSides {
  base: ReadonlyMap<string, string>;
  remote: ReadonlyMap<string, string>;
  local: ReadonlyMap<string, string>;
}

/** Injected dependencies of {@link updateFromDefault}. */
export interface UpdateDeps {
  registry: UpdateRegistry;
  openRepo: (project: ProjectRecord) => Promise<UpdateRepo>;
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
  mergeTree: (sides: UpdateTreeSides) => Promise<TreeMerge>;
  resolveTree: (
    merge: TreeMerge,
    decisions: Decisions,
  ) => Map<string, string | null> | null;
  commitTree: (
    fs: unknown,
    dir: string,
    opts: CommitTreeOptions,
  ) => Promise<string>;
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
}

/** Result of {@link updateFromDefault}. */
export type UpdateResult =
  | { kind: 'current' }
  | { kind: 'updated'; sha: string; upstreamSha: string }
  | { kind: 'conflicted'; count: number };

const DEFAULT_AUTHOR: MergeCommitAuthor = { name: 'OpenDraft', email: 'opendraft@example.com' };

/** Load the GitHub source of a draft project. */
async function loadSource(
  projectId: string,
  deps: UpdateDeps,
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

/** Paths whose content differs between the base and upstream trees. */
function upstreamChangedPaths(
  base: ReadonlyMap<string, string>,
  upstream: ReadonlyMap<string, string>,
): string[] {
  const paths = new Set([...base.keys(), ...upstream.keys()]);
  return [...paths]
    .filter((path) => base.get(path) !== upstream.get(path))
    .sort((a, b) => a.localeCompare(b));
}

/** Collect the upstream authors of every path changed between base and tip. */
async function collectAuthors(
  paths: string[],
  sha: { base: string; upstream: string },
  repo: UpdateRepo,
  deps: UpdateDeps,
): Promise<Record<string, RemoteAuthor[]>> {
  const authors: Record<string, RemoteAuthor[]> = {};
  for (const path of paths) {
    const entries = await deps.listPathAuthors(repo.fs, repo.dir, {
      base: sha.base,
      tip: sha.upstream,
      path,
    });
    authors[path] = entries.map((entry) => ({
      name: entry.name,
      timestamp: new Date(entry.timestamp * 1000).toISOString(),
    }));
  }
  return authors;
}

/** Count conflict hunks that still have no stored decision. */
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

/** Save a conflict session that waits for hunk decisions. */
async function saveUpdateSession(
  repo: UpdateRepo,
  upstreamSha: string,
  localSha: string,
  baseSha: string,
  merge: TreeMerge,
  decisions: Decisions,
  deps: UpdateDeps,
): Promise<UpdateResult> {
  const base = scoped(
    await deps.readCommitFiles(repo.fs, repo.dir, baseSha, isSuggestionPath),
  );
  const upstream = scoped(
    await deps.readCommitFiles(repo.fs, repo.dir, upstreamSha, isSuggestionPath),
  );
  const authors = await collectAuthors(
    upstreamChangedPaths(base, upstream),
    { base: baseSha, upstream: upstreamSha },
    repo,
    deps,
  );
  const session: ConflictSession = {
    kind: 'update',
    baseSha,
    localSha,
    remoteSha: upstreamSha,
    branch: repo.branch,
    merge,
    authors,
    createdAt: new Date().toISOString(),
  };
  await deps.sessionStore.saveSession(session);
  return { kind: 'conflicted', count: undecidedCount(merge, decisions) };
}

/** Store the advanced fork base (and synced commit for unpushed drafts). */
async function storeUpdated(
  projectId: string,
  source: ProjectSourceGitHub,
  upstreamSha: string,
  deps: UpdateDeps,
): Promise<void> {
  const updated: ProjectSourceGitHub = {
    ...source,
    forkBase: upstreamSha,
  };
  if (!source.pushed) updated.syncedSha = upstreamSha;
  await deps.registry.setSource?.(projectId, updated);
}

interface MergeContext {
  projectId: string;
  source: ProjectSourceGitHub;
  repo: UpdateRepo;
  localSha: string;
  upstreamSha: string;
  baseSha: string;
  defaultBranch: string;
}

/** Merge the scoped trees and either commit or save an update session. */
async function mergeAndCommit(
  ctx: MergeContext,
  deps: UpdateDeps,
): Promise<UpdateResult> {
  const { repo, localSha, upstreamSha, baseSha, source, projectId } = ctx;
  const base = scoped(
    await deps.readCommitFiles(repo.fs, repo.dir, baseSha, isSuggestionPath),
  );
  const upstream = scoped(
    await deps.readCommitFiles(repo.fs, repo.dir, upstreamSha, isSuggestionPath),
  );
  const local = scoped(await deps.readWorkingFiles(repo.fs, repo.dir));

  const merge = await deps.mergeTree({ base, remote: upstream, local });
  const decisions = await deps.sessionStore.decisionsFor(merge);
  const resolved = deps.resolveTree(merge, decisions);
  if (resolved === null) {
    return saveUpdateSession(
      repo,
      upstreamSha,
      localSha,
      baseSha,
      merge,
      decisions,
      deps,
    );
  }

  const sha = await deps.commitTree(repo.fs, repo.dir, {
    branch: repo.branch,
    parents: source.pushed ? [localSha, upstreamSha] : [upstreamSha],
    baseTree: upstreamSha,
    files: resolved,
    message: `Merge ${ctx.defaultBranch} into draft`,
    author: deps.author ?? DEFAULT_AUTHOR,
  });
  await deps.checkoutToWorkspace(projectId);
  await storeUpdated(projectId, source, upstreamSha, deps);
  return { kind: 'updated', sha, upstreamSha };
}

/**
 * Merge the latest upstream default branch into the draft.
 *
 * @param projectId Project id of the draft.
 * @param deps Injected git, registry, workspace and conflict dependencies.
 * @returns Up-to-date, updated with the merge commit, or conflicted.
 */
export async function updateFromDefault(
  projectId: string,
  deps: UpdateDeps,
): Promise<UpdateResult> {
  const project = await deps.registry.get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const source = await loadSource(projectId, deps);
  const repo = await deps.openRepo(project);
  const defaultBranch = source.upstream.defaultBranch;
  const url = deps.relayUrl(source.upstream.owner, source.upstream.repo);

  await deps.fetch(repo.fs, repo.dir, url, defaultBranch);
  const upstreamSha = await deps.remoteHead(repo.fs, repo.dir, defaultBranch);
  if (upstreamSha === null) return { kind: 'current' };
  if (upstreamSha === (source.forkBase ?? source.syncedSha)) {
    return { kind: 'current' };
  }

  const localSha = await deps.headSha(repo.fs, repo.dir);
  const deepen = deps.deepen
    ?? (async (): Promise<void> => {
      await deps.fetch(repo.fs, repo.dir, url, defaultBranch);
    });
  const baseSha = await deps.findMergeBaseDeepening(
    repo.fs,
    repo.dir,
    localSha,
    upstreamSha,
    deepen,
  );
  if (baseSha === upstreamSha) return { kind: 'current' };

  return mergeAndCommit(
    { projectId, source, repo, localSha, upstreamSha, baseSha, defaultBranch },
    deps,
  );
}

export default updateFromDefault;
