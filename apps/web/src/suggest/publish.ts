/**
 * Publish a local project as a new GitHub repository: the first commit imports
 * every suggestion-scoped workspace file, local review drafts are promoted in a
 * second commit, then the branch is pushed straight to `main`.
 */

import type {
  ProjectRecord,
  ProjectSourceGitHub,
  WorkspaceAdapter,
} from '@opendraft/workspace';
import { serializeSession } from '@opendraft/review';
import type {
  BffSession,
  CreateRepoInput,
  CreateRepoResult,
} from '../github/bff-client';
import { BffError } from '../github/bff-client';
import { author } from '../reader/convert';
import type { PromoteLocalDraftInput } from '../review/local-sessions';
import { promoteLocalDraft } from '../review/local-sessions';
import { fileDigest, isSuggestionPath } from './file-diff';

/** Branch that receives the first commit of a published project. */
export const PUBLISH_BRANCH = 'main';

/** Commit message of the initial manuscript import. */
export const PUBLISH_COMMIT_MESSAGE = 'Initial OpenDraft manuscript';

/** Commit message of the promoted local review sessions. */
export const PUBLISH_SESSION_COMMIT_MESSAGE = 'docs: import local review sessions';

/** Matches a manuscript's local review draft. */
const DRAFT_PATH_RE = /^manuscripts\/([^/]+)\/_review\/\.draft\.json$/;

/** Target repository chosen in the publish dialog. */
export interface PublishTarget {
  owner: string;
  ownerIsUser: boolean;
  name: string;
  private: boolean;
}

/** Persistent repository opened for the first commit. */
export interface PublishRepo {
  fs: unknown;
  dir: string;
}

/** Commit request handed to the injected commit operation. */
export interface PublishCommitOptions {
  branch: string;
  files: Map<string, string>;
  message: string;
  author: { name: string; email: string };
}

/** Registry operations needed by {@link publishProject}. */
export interface PublishRegistry {
  get: (id: string) => Promise<ProjectRecord | undefined>;
  setSource: (
    id: string,
    source: ProjectSourceGitHub,
  ) => Promise<unknown>;
}

/** Injected dependencies of {@link publishProject}. */
export interface PublishProjectDeps {
  registry: PublishRegistry;
  getWorkspace: (id: string) => Promise<WorkspaceAdapter>;
  createRepo: (input: CreateRepoInput) => Promise<CreateRepoResult>;
  initRepo: (projectId: string, branch: string) => Promise<PublishRepo>;
  commitFiles: (
    fs: unknown,
    dir: string,
    opts: PublishCommitOptions,
  ) => Promise<string>;
  push: (fs: unknown, dir: string, url: string, branch: string) => Promise<void>;
  relayUrl: (owner: string, repo: string) => string;
  session: BffSession;
}

/** A local review draft found in the workspace. */
interface LocalDraft {
  manuscriptDir: string;
  path: string;
  draft: PromoteLocalDraftInput;
}

/** Context of the second, session commit. */
interface SessionContext {
  repo: PublishRepo;
  workspace: WorkspaceAdapter;
  files: Map<string, string>;
  firstSha: string;
  deps: PublishProjectDeps;
}

async function readScopedFiles(
  workspace: WorkspaceAdapter,
): Promise<Map<string, string>> {
  const files = new Map<string, string>();

  for (const path of await workspace.listAll()) {
    if (!isSuggestionPath(path)) continue;
    const content = await workspace.readFile(path);
    if (content !== null) files.set(path, content);
  }

  return files;
}

async function createRepository(
  target: PublishTarget,
  deps: PublishProjectDeps,
): Promise<CreateRepoResult> {
  try {
    return await deps.createRepo({
      owner: target.owner,
      name: target.name,
      visibility: target.private ? 'private' : 'public',
    });
  } catch (error) {
    if (error instanceof BffError && error.status === 403) {
      throw new Error(
        `You don't have permission to create repositories in ${target.owner}.`,
        { cause: error },
      );
    }
    throw error;
  }
}

function buildSource(
  target: PublishTarget,
  syncedSha: string,
  files: ReadonlyMap<string, string>,
): ProjectSourceGitHub {
  return {
    kind: 'github',
    owner: target.owner,
    repo: target.name,
    branch: PUBLISH_BRANCH,
    upstream: {
      owner: target.owner,
      repo: target.name,
      defaultBranch: PUBLISH_BRANCH,
    },
    private: target.private,
    pushed: true,
    pullNumber: null,
    syncedSha,
    digest: fileDigest(files),
  };
}

function parseDraft(raw: string | null): PromoteLocalDraftInput | null {
  if (raw === null) return null;
  try {
    const draft = JSON.parse(raw) as PromoteLocalDraftInput;
    return Array.isArray(draft.items) && draft.items.length > 0 ? draft : null;
  } catch {
    return null;
  }
}

async function readDrafts(workspace: WorkspaceAdapter): Promise<LocalDraft[]> {
  const drafts: LocalDraft[] = [];

  for (const path of await workspace.listAll()) {
    const match = DRAFT_PATH_RE.exec(path);
    if (match === null) continue;
    const draft = parseDraft(await workspace.readFile(path));
    if (draft === null) continue;
    drafts.push({ manuscriptDir: `manuscripts/${match[1]}`, path, draft });
  }

  return drafts;
}

async function commitReviewSessions(ctx: SessionContext): Promise<string> {
  const { repo, workspace, files, firstSha, deps } = ctx;
  const drafts = await readDrafts(workspace);
  if (drafts.length === 0) return firstSha;

  const now = new Date();
  const sessions = new Map<string, string>();
  for (const { manuscriptDir, draft } of drafts) {
    const promoted = promoteLocalDraft(draft, {
      login: deps.session.login,
      base: firstSha,
      now,
      manuscriptDir,
    });
    sessions.set(promoted.path, serializeSession(promoted.session));
  }

  const sha = await deps.commitFiles(repo.fs, repo.dir, {
    branch: PUBLISH_BRANCH,
    files: sessions,
    message: PUBLISH_SESSION_COMMIT_MESSAGE,
    author: author(deps.session),
  });
  for (const [path, content] of sessions) {
    await workspace.writeFile(path, content);
    files.set(path, content);
  }
  for (const { path } of drafts) await workspace.deleteFile(path);
  return sha;
}

/**
 * Publish a local project as a new GitHub repository.
 *
 * Repository creation happens first, so a permission or naming failure leaves
 * the project untouched. The first commit contains every suggestion-scoped
 * workspace file, local review drafts are promoted in a second commit, and the
 * branch is pushed straight to `main`; the project source then points at its
 * own repository.
 *
 * @param projectId - Local project to publish.
 * @param target - Owner, name and visibility of the new repository.
 * @param deps - Injected BFF, git, workspace and registry dependencies.
 * @returns The GitHub source stored on the project.
 * @throws Error when the project does not exist or repository creation fails.
 */
export async function publishProject(
  projectId: string,
  target: PublishTarget,
  deps: PublishProjectDeps,
): Promise<ProjectSourceGitHub> {
  const project = await deps.registry.get(projectId);
  if (!project) throw new Error(`Project not found: ${projectId}`);

  await createRepository(target, deps);

  const repo = await deps.initRepo(projectId, PUBLISH_BRANCH);
  const workspace = await deps.getWorkspace(projectId);
  const files = await readScopedFiles(workspace);
  const firstSha = await deps.commitFiles(repo.fs, repo.dir, {
    branch: PUBLISH_BRANCH,
    files,
    message: PUBLISH_COMMIT_MESSAGE,
    author: author(deps.session),
  });

  const syncedSha = await commitReviewSessions({
    repo,
    workspace,
    files,
    firstSha,
    deps,
  });
  await deps.push(
    repo.fs,
    repo.dir,
    deps.relayUrl(target.owner, target.name),
    PUBLISH_BRANCH,
  );
  const source = buildSource(target, syncedSha, files);
  await deps.registry.setSource(projectId, source);
  return source;
}

export default publishProject;
