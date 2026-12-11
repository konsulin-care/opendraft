/**
 * Deliver a reader review save through a temporary shallow clone.
 *
 * The reader has no persistent working tree for a repository it merely reads.
 * This module clones the default branch once into an in-memory filesystem, on
 * the first delivery step that needs the repository, and reuses that clone for
 * the remaining steps of the save.
 */

import type { FsClient, HttpClient } from '../../../../packages/git/node_modules/isomorphic-git/index.js';
import type { BffSession, ForkResult, PullRequestInput, PullRequestResult } from '../github/bff-client';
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
  /** Fork the repository into the viewer account; optional. */
  forkRepo?(owner: string, repo: string): Promise<ForkResult>;
  /** Find the viewer's open `od-<login>/review-*` pull request branch; optional. */
  findOpenReviewPull?(owner: string, repo: string, login: string): Promise<string | null>;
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

function pushFailure(error: unknown): Exclude<PushOutcome, 'ok'> {
  const status = (error as { data?: { statusCode?: number } }).data?.statusCode;
  const message = error instanceof Error ? error.message : String(error);
  if (status === 403 || /protected|not authorized|permission/i.test(message)) {
    return 'protected';
  }
  return 'failed';
}

function joinPath(path: string): string {
  return `${CLONE_DIR === '/' ? '' : CLONE_DIR}/${path.replace(/^\/+/, '')}`;
}

async function readWorkingFile(fs: FsClient, path: string): Promise<string | null> {
  const promises = (fs as unknown as { promises: PromiseFs }).promises;
  try {
    const content = await promises.readFile(joinPath(path), { encoding: 'utf8' });
    return typeof content === 'string' ? content : new TextDecoder().decode(content as Uint8Array);
  } catch {
    return null;
  }
}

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

/** Mutable delivery state shared by the dependency closures. */
interface TransientState {
  git: TransientGit;
  owner: string;
  repo: string;
  defaultBranch: string;
  relay: string;
  identity: { name: string; email: string };
  pending: Map<string, string>;
  clone: () => Promise<TransientClone>;
  pushedBranch: string;
  forkOwner: string | null;
  forkRepo: string;
}

async function writePending(state: TransientState, files: Map<string, string>): Promise<void> {
  await state.clone();
  for (const [path, content] of files) state.pending.set(path, content);
}

async function commitPending(state: TransientState, message: string): Promise<string> {
  const { local } = await state.clone();
  const sha = await local.commitFiles(new Map(state.pending), message, state.identity);
  state.pending.clear();
  if (sha === null) throw new Error(`Nothing to commit: ${message}`);
  return sha;
}

async function pushBranch(state: TransientState, ref: string): Promise<PushOutcome> {
  const { local } = await state.clone();
  const url =
    state.forkOwner === null ? state.relay : state.git.relayUrl(state.forkOwner, state.forkRepo);
  const outcome = await pushToRelay(local, url, ref);
  if (outcome === 'ok') state.pushedBranch = ref;
  return outcome;
}

async function createBranch(state: TransientState, name: string): Promise<void> {
  const { fs } = await state.clone();
  await state.git.ensureBranch(fs, CLONE_DIR, name);
  state.pushedBranch = name;
}

async function ensureFork(state: TransientState, login: string): Promise<void> {
  const fork = state.git.forkRepo;
  if (fork === undefined) {
    state.forkOwner = login;
    return;
  }
  const result = await fork(state.owner, state.repo);
  state.forkOwner = result.owner;
  state.forkRepo = result.repo;
}

async function openTransientPull(
  state: TransientState,
  title: string,
  head?: string,
): Promise<void> {
  await state.git.createPullRequest(state.owner, state.repo, {
    title,
    head: head ?? state.pushedBranch,
    base: state.defaultBranch,
    body: '',
  });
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
  const state: TransientState = {
    git,
    owner,
    repo,
    defaultBranch,
    relay: git.relayUrl(owner, repo),
    identity: author(session),
    pending: new Map(),
    clone: createCloneFactory(git, owner, repo, defaultBranch),
    pushedBranch: defaultBranch,
    forkOwner: null,
    forkRepo: repo,
  };

  return {
    readPrevious: async (path) => readPendingOrFile(state.pending, state.clone, path),
    writeFiles: async (files) => writePending(state, files),
    commit: async (message) => commitPending(state, message),
    push: async (ref) => pushBranch(state, ref),
    createReviewBranch: async (name) => createBranch(state, name),
    ensureFork: async () => ensureFork(state, session.login),
    findOpenReviewPull: async (login) => {
      const find = git.findOpenReviewPull;
      return find === undefined ? null : find(owner, repo, login);
    },
    openPullRequest: async (title, head) => openTransientPull(state, title, head),
    clearDraft: async () => undefined,
  };
}
