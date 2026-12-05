/**
 * Deliver a reader review save through a temporary shallow clone.
 *
 * The reader has no persistent working tree for a repository it merely reads.
 * This module clones the default branch once into an in-memory filesystem, on
 * the first delivery step that needs the repository, and reuses that clone for
 * the remaining steps of the save.
 */

import type { FsClient, HttpClient } from '../../../../packages/git/node_modules/isomorphic-git/index.js';
import type { BffSession, PullRequestInput, PullRequestResult } from '../github/bff-client';
import { author } from '../reader/convert';
import type { PushOutcome, ReviewSaveDeps } from './save-review';

/** Directory of the transient clone inside the in-memory filesystem. */
const CLONE_DIR = '/';

/** Repository operations used by the transient clone. */
export interface TransientRepo {
  /**
   * Shallow-clone a remote branch into the repository filesystem.
   *
   * @param opts - Remote URL, branch and HTTP client.
   * @returns Cloned HEAD SHA and branch name.
   */
  cloneShallow(opts: {
    url: string;
    ref?: string;
    http?: HttpClient;
  }): Promise<{ sha: string; branch: string }>;
  /**
   * Write and commit changed files as one commit.
   *
   * @param changes - Repository-relative paths mapped to contents.
   * @param message - Commit message.
   * @param who - Commit author details.
   * @returns The new commit SHA, or null when nothing changed.
   */
  commitFiles(
    changes: Map<string, string | null>,
    message: string,
    who: { name: string; email: string },
  ): Promise<string | null>;
  /**
   * Push a local branch to the relay URL.
   *
   * @param opts - Remote URL, branch and optional remote ref.
   */
  push(opts: { url: string; ref: string; remoteRef?: string }): Promise<void>;
}

/** Git and GitHub functions injected into the transient clone. */
export interface TransientGit {
  /** Create the in-memory filesystem for the clone. */
  createFs(): FsClient;
  /** Open a repository handle over a filesystem and directory. */
  LocalRepo: new (fs: FsClient, dir: string, http?: HttpClient) => TransientRepo;
  /** Build the authenticated relay URL of a repository. */
  relayUrl(owner: string, repo: string): string;
  /** Open a pull request on the repository. */
  createPullRequest(
    owner: string,
    repo: string,
    input: PullRequestInput,
  ): Promise<PullRequestResult>;
  /** Create and check out a branch in the clone. */
  ensureBranch(fs: FsClient, dir: string, name: string): Promise<void>;
  /** HTTP client used for relay operations. */
  http?: HttpClient;
}

/** Inputs of {@link createTransientReviewDeps}. */
export interface TransientReviewOptions {
  /** Signed-in viewer; commit author and session file owner. */
  session: BffSession;
  /** Repository owner login. */
  owner: string;
  /** Repository name. */
  repo: string;
  /** Default branch that is cloned and targeted by pull requests. */
  defaultBranch: string;
  /** Injected git and GitHub functions. */
  git: TransientGit;
}

/** Cloned repository plus its filesystem. */
interface TransientClone {
  fs: FsClient;
  local: TransientRepo;
}

/** Promise filesystem subset used to read committed content. */
interface PromiseFs {
  readFile: (filepath: string, opts?: { encoding?: string }) => Promise<unknown>;
}

/**
 * Classify a failed push as a protected-branch rejection or a hard failure.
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
 * Join the clone directory with a repository-relative path.
 *
 * @param path - Repository-relative path.
 * @returns Absolute path inside the in-memory filesystem.
 */
function joinPath(path: string): string {
  return `${CLONE_DIR === '/' ? '' : CLONE_DIR}/${path.replace(/^\/+/, '')}`;
}

/**
 * Read a working-tree file from the transient clone.
 *
 * @param fs - In-memory filesystem of the clone.
 * @param path - Repository-relative path.
 * @returns The file content, or null when it does not exist.
 */
async function readWorkingFile(fs: FsClient, path: string): Promise<string | null> {
  const promises = (fs as unknown as { promises: PromiseFs }).promises;
  try {
    const content = await promises.readFile(joinPath(path), { encoding: 'utf8' });
    return typeof content === 'string' ? content : new TextDecoder().decode(content as Uint8Array);
  } catch {
    return null;
  }
}

/**
 * Create a lazily triggered factory for the transient clone.
 *
 * @param git - Injected git and GitHub functions.
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param defaultBranch - Branch that is shallow-cloned.
 * @returns Factory that clones once and memoises the result.
 */
function createCloneFactory(
  git: TransientGit,
  owner: string,
  repo: string,
  defaultBranch: string,
): () => Promise<TransientClone> {
  let clonePromise: Promise<TransientClone> | null = null;
  return () => {
    clonePromise ??= (async () => {
      const fs = git.createFs();
      const local = new git.LocalRepo(fs, CLONE_DIR, git.http);
      await local.cloneShallow({
        url: git.relayUrl(owner, repo),
        ref: defaultBranch,
        http: git.http,
      });
      return { fs, local };
    })();
    return clonePromise;
  };
}

/**
 * Read a pending file before falling back to the cloned working tree.
 *
 * @param pending - Files written but not yet committed.
 * @param clone - Lazily created transient clone.
 * @param path - Repository-relative path.
 * @returns Pending content, committed content or null.
 */
async function readPendingOrFile(
  pending: Map<string, string>,
  clone: () => Promise<TransientClone>,
  path: string,
): Promise<string | null> {
  const pendingContent = pending.get(path);
  if (pendingContent !== undefined) return pendingContent;
  const { fs } = await clone();
  return readWorkingFile(fs, path);
}

/**
 * Push a branch to the relay and classify the outcome.
 *
 * @param local - Repository handle of the transient clone.
 * @param url - Relay URL of the repository.
 * @param ref - Local branch to push.
 * @returns `ok`, `protected` or `failed`.
 */
async function pushToRelay(
  local: TransientRepo,
  url: string,
  ref: string,
): Promise<PushOutcome> {
  try {
    await local.push({ url, ref });
    return 'ok';
  } catch (error) {
    return pushFailure(error);
  }
}

/**
 * Build review delivery dependencies over a temporary shallow clone.
 *
 * The clone is created on the first dependency call and reused afterwards, so
 * a save that reads, writes, commits and pushes touches the relay only once.
 *
 * @param options - Session, repository, default branch and injected git.
 * @returns Review save dependencies backed by the transient clone.
 */
export function createTransientReviewDeps(options: TransientReviewOptions): ReviewSaveDeps {
  const { session, owner, repo, defaultBranch, git } = options;
  const identity = author(session);
  const pending = new Map<string, string>();
  const relay = git.relayUrl(owner, repo);
  let pushedBranch = defaultBranch;
  const clone = createCloneFactory(git, owner, repo, defaultBranch);

  return {
    readPrevious: async (path) => readPendingOrFile(pending, clone, path),
    writeFiles: async (files) => {
      await clone();
      for (const [path, content] of files) pending.set(path, content);
    },
    commit: async (message) => {
      const { local } = await clone();
      const sha = await local.commitFiles(new Map(pending), message, identity);
      pending.clear();
      if (sha === null) throw new Error(`Nothing to commit: ${message}`);
      return sha;
    },
    push: async (ref) => {
      const { local } = await clone();
      const outcome = await pushToRelay(local, relay, ref);
      if (outcome === 'ok') pushedBranch = ref;
      return outcome;
    },
    createReviewBranch: async (name) => {
      const { fs } = await clone();
      await git.ensureBranch(fs, CLONE_DIR, name);
      pushedBranch = name;
    },
    openPullRequest: async (title) => {
      await git.createPullRequest(owner, repo, {
        title,
        head: pushedBranch,
        base: defaultBranch,
        body: '',
      });
    },
    clearDraft: async () => undefined,
  };
}
