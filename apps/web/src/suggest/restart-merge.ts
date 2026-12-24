/* eslint-disable max-params -- injected git helpers mirror positional git signatures */
/**
 * Three-way merge glue for starting a new draft. A clean merge lands a single
 * parent commit on the default tip; overlapping edits save a restart session
 * that {@link completeRestart} finishes later.
 */
import type {
  Decisions,
  TreeMerge,
} from '@opendraft/manuscript';
import type {
  CommitTreeOptions,
  MergeCommitAuthor,
  PathAuthor,
} from '@opendraft/git';
import type {
  ProjectRecord,
  ProjectSourceGitHub,
} from '@opendraft/workspace';
import type {
  ConflictSession,
  RemoteAuthor,
  SessionStore,
} from '../conflicts/session-store';
import type { BffSession } from '../github/bff-client';
import { PLACEHOLDER, draftBranch } from './branches';
import { fileDigest, isSuggestionPath, scopedText } from './file-diff';
import { normalizeRestartFiles } from './normalize-files';

/** Commit message used for the merged restart commit. */
export const RESTART_MERGE_COMMIT_MESSAGE =
  'Start a new draft from the latest default branch';

/** An opened persistent draft repository. */
export interface RestartMergeRepo {
  fs: unknown;
  dir: string;
  branch: string;
}

/** Registry operations needed by the restart merge glue. */
export interface RestartMergeRegistry {
  get: (id: string) => Promise<ProjectRecord | undefined>;
  setSource: (id: string, source: ProjectSourceGitHub) => Promise<unknown>;
}

/** The three tree sides supplied to the merge engine. */
export interface RestartTreeSides {
  base: ReadonlyMap<string, string>;
  remote: ReadonlyMap<string, string>;
  local: ReadonlyMap<string, string>;
}

/** Injected dependencies of the restart merge and completion. */
export interface RestartMergeDeps {
  registry: RestartMergeRegistry;
  openRepo: (project: ProjectRecord) => Promise<RestartMergeRepo>;
  fetch: (fs: unknown, dir: string, url: string, branch: string) => Promise<void>;
  remoteHead: (fs: unknown, dir: string, branch: string) => Promise<string | null>;
  headSha: (fs: unknown, dir: string) => Promise<string>;
  readWorkingFiles: (fs: unknown, dir: string) => Promise<Map<string, string>>;
  readCommitFiles: (fs: unknown, dir: string, oid: string, filter: (path: string) => boolean) => Promise<Map<string, string>>;
  mergeTree: (sides: RestartTreeSides) => Promise<TreeMerge>;
  findMergeBaseDeepening: (fs: unknown, dir: string, a: string, b: string, deepen: (round: number) => Promise<void>) => Promise<string>;
  deepen?: (round: number) => Promise<void>;
  resolveTree: (merge: TreeMerge, decisions: Decisions) => Map<string, string | null> | null;
  commitTree: (fs: unknown, dir: string, opts: CommitTreeOptions) => Promise<string>;
  listPathAuthors: (fs: unknown, dir: string, opts: { base: string; tip: string; path: string }) => Promise<PathAuthor[]>;
  checkoutToWorkspace: (projectId: string) => Promise<void>;
  resetBranch: (fs: unknown, dir: string, branch: string, sha: string) => Promise<void>;
  renameBranch: (fs: unknown, dir: string, oldName: string, newName: string) => Promise<void>;
  relayUrl: (owner: string, repo: string) => string;
  sessionStore: SessionStore;
  sweepBranches?: (source: ProjectSourceGitHub) => Promise<unknown>;
  session: BffSession;
  author?: MergeCommitAuthor;
}

/** Result of a restart merge or completion. */
export type RestartMergeOutcome =
  | { kind: 'restarted'; projectId: string; branch: string; sha: string }
  | { kind: 'conflicted' };

/** Author used when the caller does not provide one. */
const DEFAULT_AUTHOR: MergeCommitAuthor = {
  name: 'OpenDraft',
  email: 'opendraft@example.com',
};

/** Keep only suggestion-scoped text files; binaries never round-trip. */
const scoped = scopedText;

/** Paths whose content differs between the base and remote trees. */
function remoteChangedPaths(base: ReadonlyMap<string, string>, remote: ReadonlyMap<string, string>): string[] {
  const paths = new Set([...base.keys(), ...remote.keys()]);
  return [...paths]
    .filter((path) => base.get(path) !== remote.get(path))
    .sort((a, b) => a.localeCompare(b));
}

/** Collect the remote authors of every path changed between base and remote. */
async function collectAuthors(paths: string[], sha: { base: string; remote: string }, repo: RestartMergeRepo, deps: RestartMergeDeps): Promise<Record<string, RemoteAuthor[]>> {
  const authors: Record<string, RemoteAuthor[]> = {};
  for (const path of paths) {
    const entries = await deps.listPathAuthors(repo.fs, repo.dir, {
      base: sha.base,
      tip: sha.remote,
      path,
    });
    authors[path] = entries.map((entry) => ({
      name: entry.name,
      timestamp: new Date(entry.timestamp * 1000).toISOString(),
    }));
  }
  return authors;
}

/** Save a conflict session that waits for hunk decisions. */
async function saveRestartSession(
  repo: RestartMergeRepo,
  merge: TreeMerge,
  sha: { base: string; local: string; remote: string },
  deps: RestartMergeDeps,
): Promise<RestartMergeOutcome> {
  const changed = remoteChangedPaths(
    scoped(await deps.readCommitFiles(repo.fs, repo.dir, sha.base, isSuggestionPath)),
    scoped(await deps.readCommitFiles(repo.fs, repo.dir, sha.remote, isSuggestionPath)),
  );
  const authors = await collectAuthors(
    changed,
    { base: sha.base, remote: sha.remote },
    repo,
    deps,
  );
  const session: ConflictSession = {
    kind: 'restart',
    baseSha: sha.base,
    localSha: sha.local,
    remoteSha: sha.remote,
    branch: repo.branch,
    merge,
    authors,
    createdAt: new Date().toISOString(),
  };
  await deps.sessionStore.saveSession(session);
  return { kind: 'conflicted' };
}

/** Rename the branch, refresh the workspace and reset the stored source. */
async function finalizeRestart(
  projectId: string,
  repo: RestartMergeRepo,
  shas: { commit: string; upstream: string },
  deps: RestartMergeDeps,
): Promise<RestartMergeOutcome> {
  const project = await deps.registry.get(projectId);
  if (!project || project.source.kind !== 'github') {
    throw new Error(`Project is not a GitHub suggestion: ${projectId}`);
  }

  const branch = draftBranch(deps.session.login, PLACEHOLDER);
  if (repo.branch !== branch) {
    await deps.renameBranch(repo.fs, repo.dir, repo.branch, branch);
  }
  await deps.checkoutToWorkspace(projectId);

  const files = scoped(await deps.readWorkingFiles(repo.fs, repo.dir));
  const updated: ProjectSourceGitHub = {
    ...project.source,
    branch,
    pushed: false,
    pullNumber: null,
    syncedSha: shas.upstream,
    forkBase: shas.upstream,
    digest: fileDigest(files),
  };
  await deps.registry.setSource(projectId, updated);

  try {
    await deps.sweepBranches?.(updated);
  } catch {
    // A failed sweep must never leave the restarted draft inconsistent.
  }

  return { kind: 'restarted', projectId, branch, sha: shas.commit };
}

/** Read the three tree sides, deriving the base from the local commit graph. */
async function readSides(
  repo: RestartMergeRepo,
  shas: { local: string; remote: string },
  deepen: (round: number) => Promise<void>,
  deps: RestartMergeDeps,
): Promise<RestartTreeSides & { baseSha: string }> {
  const baseSha = await deps.findMergeBaseDeepening(
    repo.fs, repo.dir, shas.local, shas.remote, deepen,
  );
  const read = async (oid: string): Promise<Map<string, string>> =>
    scoped(await deps.readCommitFiles(repo.fs, repo.dir, oid, isSuggestionPath));
  const local = scoped(await deps.readWorkingFiles(repo.fs, repo.dir));
  return { baseSha, base: await read(baseSha), remote: await read(shas.remote), local };
}

/**
 * Fetch the upstream default branch and merge it into the WIP branch.
 *
 * @param projectId Project id of the draft.
 * @param source Stored GitHub source of the draft.
 * @param repo Opened persistent repository after the WIP commit.
 * @param deps Injected git, merge, registry and session dependencies.
 * @returns A completed restart, or a conflicting restart session.
 */
export async function restartWithMerge(
  projectId: string,
  source: ProjectSourceGitHub,
  repo: RestartMergeRepo,
  deps: RestartMergeDeps,
): Promise<RestartMergeOutcome> {
  const defaultBranch = source.upstream.defaultBranch;
  const url = deps.relayUrl(source.upstream.owner, source.upstream.repo);
  await deps.fetch(repo.fs, repo.dir, url, defaultBranch);

  const remoteSha = await deps.remoteHead(repo.fs, repo.dir, defaultBranch);
  if (remoteSha === null) {
    throw new Error(`Cannot resolve origin/${defaultBranch}`);
  }
  const localSha = await deps.headSha(repo.fs, repo.dir);
  const deepen = deps.deepen ?? (async (): Promise<void> => {
    await deps.fetch(repo.fs, repo.dir, url, defaultBranch);
  });  const sides = await readSides(repo, { local: localSha, remote: remoteSha }, deepen, deps);
  if (sides.baseSha === localSha) {
    await deps.resetBranch(repo.fs, repo.dir, repo.branch, remoteSha);
    return finalizeRestart(projectId, repo, { commit: remoteSha, upstream: remoteSha }, deps);
  }

  const merge = await deps.mergeTree(sides);
  const decisions = await deps.sessionStore.decisionsFor(merge);
  const resolved = deps.resolveTree(merge, decisions);
  if (resolved === null) {
    return saveRestartSession(
      repo,
      merge,
      { base: sides.baseSha, local: localSha, remote: remoteSha },
      deps,
    );
  }

  const sha = await deps.commitTree(repo.fs, repo.dir, {
    branch: repo.branch,
    parents: [remoteSha],
    baseTree: remoteSha,
    files: normalizeRestartFiles(resolved),
    message: RESTART_MERGE_COMMIT_MESSAGE,
    author: deps.author ?? DEFAULT_AUTHOR,
  });
  return finalizeRestart(projectId, repo, { commit: sha, upstream: remoteSha }, deps);
}

/**
 * Complete a pending restart session with its resolved files.
 *
 * @param projectId Project id of the draft.
 * @param files Resolved file contents, or null to delete a path.
 * @param deps Injected git, registry and session dependencies.
 * @returns The restarted branch and its new commit SHA.
 */
export async function completeRestart(
  projectId: string,
  files: Map<string, string | null>,
  deps: RestartMergeDeps,
): Promise<RestartMergeOutcome> {
  const session = await deps.sessionStore.loadSession();
  if (session === null || session.kind !== 'restart') {
    throw new Error(`No restart session pending for ${projectId}`);
  }
  const project = await deps.registry.get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  const repo = await deps.openRepo(project);

  const sha = await deps.commitTree(repo.fs, repo.dir, {
    branch: session.branch,
    parents: [session.remoteSha],
    baseTree: session.remoteSha,
    files: normalizeRestartFiles(files),
    message: RESTART_MERGE_COMMIT_MESSAGE,
    author: deps.author ?? DEFAULT_AUTHOR,
  });
  return finalizeRestart(
    projectId,
    { ...repo, branch: session.branch },
    { commit: sha, upstream: session.remoteSha },
    deps,
  );
}

export default restartWithMerge;
