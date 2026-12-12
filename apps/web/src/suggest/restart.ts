/**
 * Start a new draft or pull the latest remote version into its workspace.
 *
 * A restart keeps the unsent commits: workspace edits are committed as WIP,
 * the upstream default branch is fetched (the fork is synced best-effort first)
 * and the range after the last pushed commit is merged onto it. Pulling latest
 * keeps the current branch and pull request and only refreshes the scoped files
 * from the branch head. Every GitHub, git, registry and workspace operation is
 * injected for unit tests.
 */

import type {
  ProjectRecord,
  ProjectSourceGitHub,
  WorkspaceAdapter,
} from '@opendraft/workspace';
import { restartWithMerge } from './restart-merge';
import type {
  RestartMergeDeps,
  RestartMergeOutcome,
} from './restart-merge';
import { fileDigest, isSuggestionPath } from './file-diff';

/** Commit message used for unsent edits when a new draft starts. */
export const RESTART_COMMIT_MESSAGE =
  'WIP: save unsent edits before starting a new draft';

/** A cloned repository branch with its suggestion-scoped files. */
export interface RestartClone {
  /** Head commit SHA of the cloned branch. */
  sha: string;
  /** Repository-relative files of the cloned branch. */
  files: Map<string, string>;
}

/** An opened persistent draft repository. */
export interface RestartRepo {
  /** Project filesystem holding the repository. */
  fs: unknown;
  /** Repository working directory. */
  dir: string;
  /** Currently checked-out branch. */
  branch: string;
}

/** Registry operations needed by {@link restartSuggestion} and {@link pullLatest}. */
export interface RestartRegistry {
  /** Read a project record. */
  get: (id: string) => Promise<ProjectRecord | undefined>;
  /** Replace a project's GitHub source. */
  setSource: (
    id: string,
    source: ProjectSourceGitHub,
  ) => Promise<{ id: string; source: ProjectSourceGitHub }>;
}

/** Merge-only dependencies, wired by the browser repository layer. */
const MERGE_KEYS = [
  'remoteHead',
  'readCommitFiles',
  'mergeTree',
  'resolveTree',
  'commitTree',
  'listPathAuthors',
  'findMergeBaseDeepening',
  'resetBranch',
  'sessionStore',
] as const;

/** Merge dependencies that {@link restartSuggestion} requires at runtime. */
export type RestartMergeCapability = Pick<
  RestartMergeDeps,
  (typeof MERGE_KEYS)[number]
>;

/**
 * Injected dependencies of {@link restartSuggestion} and {@link pullLatest}.
 *
 * The merge capability is optional in the type so legacy browser wiring keeps
 * compiling; {@link restartSuggestion} reports a missing wiring at runtime.
 */
export type RestartDeps = Omit<
  RestartMergeDeps,
  (typeof MERGE_KEYS)[number] | 'registry' | 'openRepo'
> &
  Partial<RestartMergeCapability> & {
    /** Registry used to read and update the project source. */
    registry: RestartRegistry;
    /** Open the workspace of a project id. */
    getWorkspace: (id: string) => Promise<WorkspaceAdapter>;
    /** Open or clone the persistent repository of a project. */
    openRepo: (project: ProjectRecord) => Promise<RestartRepo>;
    /** Commit unsent workspace edits into the repository. */
    commitWorkspace: (
      projectId: string,
      message: string,
    ) => Promise<string | null>;
    /** Clone a repository, optionally at a branch, through the git relay. */
    clone: (owner: string, repo: string, ref?: string) => Promise<RestartClone>;
    /** Merge the upstream default branch into a target branch. */
    syncFork: (owner: string, repo: string, branch: string) => Promise<void>;
  };

/** Result of {@link restartSuggestion} and {@link pullLatest}. */
export type RestartResult = RestartMergeOutcome;

/**
 * Load the GitHub source of a draft project.
 *
 * @param projectId - Project id to load.
 * @param deps - Injected dependencies.
 * @returns The stored GitHub source.
 * @throws Error when the project is missing or is not backed by GitHub.
 */
async function loadSource(
  projectId: string,
  deps: RestartDeps,
): Promise<ProjectSourceGitHub> {
  const project = await deps.registry.get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);
  if (project.source.kind !== 'github') {
    throw new Error(`Project is not a GitHub suggestion: ${projectId}`);
  }
  return project.source;
}

/** Keep only suggestion-scoped files from a repository working tree. */
function scoped(
  files: ReadonlyMap<string, string>,
): Map<string, string> {
  return new Map([...files].filter(([path]) => isSuggestionPath(path)));
}

/**
 * Replace the suggestion-scoped files of a workspace with cloned content.
 *
 * Scoped files that are absent from the clone are deleted; files outside the
 * suggestion scope are left untouched.
 *
 * @param workspace - Project workspace to update.
 * @param files - Repository-relative files of the cloned branch.
 */
async function replaceScopedFiles(
  workspace: WorkspaceAdapter,
  files: ReadonlyMap<string, string>,
): Promise<void> {
  const remote = scoped(files);

  for (const path of await workspace.listAll()) {
    if (isSuggestionPath(path) && !remote.has(path)) {
      await workspace.deleteFile(path);
    }
  }

  for (const [path, content] of remote) {
    await workspace.writeFile(path, content);
  }
}

/**
 * Narrow restart dependencies to the merge capability.
 *
 * @param deps - Injected restart dependencies.
 * @returns The same dependencies with every merge operation present.
 * @throws Error when the browser wiring lacks a merge operation.
 */
function mergeDeps(deps: RestartDeps): RestartMergeDeps {
  const missing = MERGE_KEYS.filter((key) => deps[key] === undefined);
  if (missing.length > 0) {
    throw new Error(
      `Restart merge dependencies are missing: ${missing.join(', ')}`,
    );
  }
  return deps as unknown as RestartMergeDeps;
}

/** Compare repository names the way GitHub does: case-insensitively. */
function sameRepo(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * Sync the target default branch into the fork, ignoring every failure.
 *
 * The draft branch lives on the upstream itself when the source repository is
 * the upstream repository, so there is no fork to sync and GitHub would reject
 * the merge-upstream call.
 *
 * @param source - Stored GitHub source of the draft.
 * @param deps - Injected dependencies.
 */
async function syncBestEffort(
  source: ProjectSourceGitHub,
  deps: RestartDeps,
): Promise<void> {
  if (
    sameRepo(source.owner, source.upstream.owner) &&
    sameRepo(source.repo, source.upstream.repo)
  ) {
    return;
  }

  try {
    await deps.syncFork(source.owner, source.repo, source.upstream.defaultBranch);
  } catch {
    // A failed sync only means the new draft may be slightly behind.
  }
}

/**
 * Start a new draft from the latest upstream default branch.
 *
 * Unsent edits are committed as WIP, the fork is synced best-effort, and the
 * upstream default branch is merged into the unpushed range. A clean merge
 * lands a single-parent commit on the default tip, so accepted history never
 * moves. Overlapping edits save a restart session instead. The local branch
 * becomes the placeholder draft branch, the workspace is refreshed and the
 * source is reset to unpushed with no pull request.
 *
 * @param projectId - Project id of the draft.
 * @param deps - Injected GitHub, git, registry and workspace dependencies.
 * @returns The project id, the new branch and the synced commit SHA, or a
 *   conflicted restart waiting for hunk decisions.
 */
export async function restartSuggestion(
  projectId: string,
  deps: RestartDeps,
): Promise<RestartResult> {
  const source = await loadSource(projectId, deps);
  const project = await deps.registry.get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);

  const repo = await deps.openRepo(project);
  await deps.commitWorkspace(projectId, RESTART_COMMIT_MESSAGE);
  await syncBestEffort(source, deps);

  return restartWithMerge(projectId, source, repo, mergeDeps(deps));
}

/**
 * Pull the latest suggestion branch head into the workspace.
 *
 * The branch and pull request number are kept; only the synced commit and the
 * per-file digest move to the new head.
 *
 * @param projectId - Project id of the suggestion.
 * @param deps - Injected GitHub, git, registry and workspace dependencies.
 * @returns The project id, the kept branch and the synced commit SHA.
 */
export async function pullLatest(
  projectId: string,
  deps: RestartDeps,
): Promise<RestartResult> {
  const source = await loadSource(projectId, deps);
  const cloned = await deps.clone(source.owner, source.repo, source.branch);

  const workspace = await deps.getWorkspace(projectId);
  await replaceScopedFiles(workspace, cloned.files);

  await deps.registry.setSource(projectId, {
    ...source,
    syncedSha: cloned.sha,
    digest: fileDigest(scoped(cloned.files)),
  });

  return {
    kind: 'restarted',
    projectId,
    branch: source.branch,
    sha: cloned.sha,
  };
}

export default restartSuggestion;
