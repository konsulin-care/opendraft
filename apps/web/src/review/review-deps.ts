/**
 * Browser wiring for delivering a planned review save.
 *
 * Keeps the review save logic free of git and GitHub details: the persistent
 * project repository supplies local commits and pushes through
 * `LocalRepo`/`@opendraft/git`, the BFF client opens pull requests, and the
 * caller supplies how the local draft is cleared.
 */

import type { FsClient } from '../../../../packages/git/node_modules/isomorphic-git/index.js';
import type { LocalRepo, LocalRepoAuthor } from '@opendraft/git';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';

import type { BffSession } from '../github/bff-client';
import { createPullRequest } from '../github/bff-client';
import { author } from '../reader/convert';
import { openProjectRepo } from '../suggest/project-repo';
import { createProjectRepoDeps } from '../suggest/repo-deps';
import type { PushOutcome, ReviewSaveDeps } from './save-review';

/** Options of {@link createReviewDeps}. */
export interface ReviewRepoOptions {
  /** Signed-in viewer; commit author and session file owner. */
  session: BffSession;
  /** Project whose persistent repository receives the save. */
  project: ProjectRecord;
  /** Default branch the pull request targets. */
  defaultBranch: string;
  /** Clears the local draft after a successful delivery; a no-op by default. */
  clearDraft?: () => Promise<void>;
}

/** GitHub source of a project, or a thrown error for other sources. */
function githubSource(project: ProjectRecord): ProjectSourceGitHub {
  if (project.source.kind !== 'github') {
    throw new Error(`Project is not a GitHub project: ${project.id}`);
  }
  return project.source;
}

/**
 * Classify a failed push as a protected-branch rejection or a hard failure.
 *
 * GitHub answers a protected-branch push with 403, either as an HTTP error
 * status or inside the message, so both are inspected.
 *
 * @param error - Thrown push error.
 * @returns `protected` or `failed`.
 */
function pushFailure(error: unknown): Exclude<PushOutcome, 'ok'> {
  const status = (error as { data?: { statusCode?: number } }).data?.statusCode;
  const message = error instanceof Error ? error.message : String(error);
  if (status === 403 || /protected|not authorized|permission/i.test(message)) {
    return 'protected';
  }
  return 'failed';
}

/**
 * Create the commit dependency over the pending working-tree writes.
 *
 * The written files are committed as one commit and cleared afterwards, so a
 * following commit only contains newly written files.
 *
 * @param local - Local repository of the project.
 * @param pending - Files written but not yet committed.
 * @param identity - Commit author details.
 * @returns A commit function returning the new commit SHA.
 */
function commitDependency(
  local: LocalRepo,
  pending: Map<string, string>,
  identity: LocalRepoAuthor,
): (message: string) => Promise<string> {
  return async (message) => {
    const sha = await local.commitFiles(new Map(pending), message, identity);
    pending.clear();
    if (sha === null) throw new Error(`Nothing to commit: ${message}`);
    return sha;
  };
}

/**
 * Build the delivery dependencies of `saveReview` for the browser.
 *
 * Files are written through the repository filesystem and committed as one
 * commit per save step; pushes go through `LocalRepo.push`, and pull requests
 * through the BFF client.
 *
 * @param options - Session, project, target branch and draft clearing hook.
 * @returns Repository and remote dependencies used by the review save.
 */
export async function createReviewDeps(
  options: ReviewRepoOptions,
): Promise<ReviewSaveDeps> {
  const source = githubSource(options.project);
  await import('../github/buffer-polyfill');
  const git = await import('@opendraft/git');
  const repo = await openProjectRepo(options.project, await createProjectRepoDeps(options.session));
  const fs = repo.fs as FsClient;
  const dir = repo.dir;
  const local = new git.LocalRepo(fs, dir);
  const url = git.relayUrl(window.location.origin, source.owner, source.repo);
  const identity = author(options.session);
  const pending = new Map<string, string>();
  let pushedBranch = repo.branch;

  return {
    readPrevious: async (path) => {
      const files = await git.readWorkingFiles(fs, dir);
      return files.get(path) ?? null;
    },
    writeFiles: async (files) => {
      for (const [path, content] of files) pending.set(path, content);
    },
    commit: commitDependency(local, pending, identity),
    push: async (ref) => {
      try {
        await local.push({ url, ref });
        pushedBranch = ref;
        return 'ok';
      } catch (error) {
        return pushFailure(error);
      }
    },
    createReviewBranch: async (name) => {
      await git.ensureBranch(fs, dir, name);
      pushedBranch = name;
    },
    openPullRequest: async (title) => {
      await createPullRequest(source.owner, source.repo, {
        title,
        head: pushedBranch,
        base: options.defaultBranch,
        body: '',
      });
    },
    clearDraft: options.clearDraft ?? (async () => undefined),
  };
}
