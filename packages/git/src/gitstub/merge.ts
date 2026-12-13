import git from 'isomorphic-git';
import type { CallbackFsClient, FsClient } from 'isomorphic-git';
import type { MergeCommitAuthor } from '../merge-commit.js';
import type { GitstubRepoRef, GitstubStore } from './store.js';

/** Options for merging one branch into another in a gitstub repository. */
export interface MergeBranchesOptions {
  /** Branch the merge commit lands on. */
  base: string;
  /** Branch or ref merged into `base`. */
  head: string;
  /** Merge commit message; a default is generated when omitted. */
  message?: string;
  /** Author identity of the merge commit. */
  author: MergeCommitAuthor;
}

/** Outcome of {@link mergeBranches}. */
export type MergeBranchesResult = { kind: 'merged'; sha: string } | { kind: 'conflict' };

/** Options for {@link mergeExternalBranch}. */
export interface MergeExternalBranchOptions
  extends Omit<MergeBranchesOptions, 'head'> {
  /** Repository holding the branch to merge. */
  source: GitstubRepoRef;
  /** Branch name in the source repository. */
  branch: string;
}

/** Options for {@link pushPreparedCommit}. */
export interface PreparedCommitOptions {
  /** Commit message. */
  message: string;
  /** Author identity of the prepared commit. */
  author: MergeCommitAuthor;
}

/** Filesystem subset needed to copy repository objects. */
interface CopyFs {
  readdir: (filepath: string) => Promise<string[]>;
  stat: (filepath: string) => Promise<unknown>;
  readFile: (filepath: string) => Promise<Uint8Array | string>;
  writeFile: (filepath: string, data: Uint8Array) => Promise<void>;
  mkdir: (filepath: string) => Promise<void>;
}

/** Internal filesystem held by {@link GitstubStore}. */
interface StoreWithFs {
  fs: FsClient;
}

/**
 * Read the filesystem a store was created over.
 *
 * The store keeps its filesystem private; gitstub merge helpers need it to
 * write merge commits and copy objects between forks.
 *
 * @param store - Repository store.
 * @returns Filesystem client backing the store.
 */
function storeFs(store: GitstubStore): FsClient {
  const fs = (store as unknown as StoreWithFs).fs;
  if (!fs) throw new Error('GitstubStore filesystem is unavailable');
  return fs;
}

/**
 * Adapt either flavour of isomorphic-git filesystem to promise methods.
 * @param fs - Repository filesystem, promise or callback based.
 * @returns Promise-based filesystem helpers.
 */
function toCopyFs(fs: FsClient): CopyFs {
  if ('promises' in fs) return fs.promises as unknown as CopyFs;

  const callbackFs = fs as CallbackFsClient;
  return {
    readdir: (filepath) =>
      new Promise<string[]>((resolve, reject) => {
        callbackFs.readdir(filepath, (error: unknown, entries: string[]) =>
          error ? reject(error) : resolve(entries),
        );
      }),
    stat: (filepath) =>
      new Promise<unknown>((resolve, reject) => {
        callbackFs.stat(filepath, (error: unknown, stats: unknown) =>
          error ? reject(error) : resolve(stats),
        );
      }),
    readFile: (filepath) =>
      new Promise<Uint8Array | string>((resolve, reject) => {
        callbackFs.readFile(filepath, (error: unknown, data: Uint8Array | string) =>
          error ? reject(error) : resolve(data),
        );
      }),
    writeFile: (filepath, data) =>
      new Promise<void>((resolve, reject) => {
        callbackFs.writeFile(filepath, data, (error: unknown) =>
          error ? reject(error) : resolve(),
        );
      }),
    mkdir: (filepath) =>
      new Promise<void>((resolve, reject) => {
        callbackFs.mkdir(filepath, (error: unknown) =>
          error ? reject(error) : resolve(),
        );
      }),
  };
}

/** Normalize an author into the shape isomorphic-git expects. */
function normalizeAuthor(author: MergeCommitAuthor) {
  return {
    name: author.name,
    email: author.email,
    timestamp: author.timestamp ?? Math.floor(Date.now() / 1000),
    timezoneOffset: author.timezoneOffset ?? 0,
  };
}

/** Check whether a merge error means the branches conflict. */
function isConflict(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code ?? '';
  return (
    error instanceof git.Errors.MergeConflictError ||
    error instanceof git.Errors.MergeNotSupportedError ||
    code === 'MergeConflictError' ||
    code === 'MergeNotSupportedError'
  );
}

/**
 * Merge `head` into `base` inside a bare gitstub repository.
 *
 * The merge always creates a merge commit (never a fast-forward) and aborts on
 * a conflict instead of leaving conflict markers behind.
 *
 * @param store - Repository store holding the repository.
 * @param repo - Repository to merge in.
 * @param options - Base branch, head branch, message and author.
 * @returns The merge commit sha, or `conflict` when the branches diverge.
 */
export async function mergeBranches(
  store: GitstubStore,
  repo: GitstubRepoRef,
  options: MergeBranchesOptions,
): Promise<MergeBranchesResult> {
  const fs = storeFs(store);
  const gitdir = store.gitdirFor(repo.owner, repo.repo);
  const baseSha = await store.branchSha(repo.owner, repo.repo, options.base);
  if (!baseSha) return { kind: 'conflict' };
  const scratch = `/.gitstub-merge/${repo.owner}/${repo.repo}`;
  try {
    await toCopyFs(fs).mkdir(scratch);
  } catch {
    // Scratch directory already exists.
  }
  try {
    const result = await git.merge({
      fs,
      dir: scratch,
      gitdir,
      ours: options.base,
      theirs: options.head,
      fastForward: false,
      abortOnConflict: true,
      author: normalizeAuthor(options.author),
      message: options.message ?? `Merge ${options.head} into ${options.base}`,
    });
    const sha =
      result.oid ?? (await store.branchSha(repo.owner, repo.repo, options.base));
    if (!sha) return { kind: 'conflict' };
    return { kind: 'merged', sha };
  } catch (error) {
    if (isConflict(error)) return { kind: 'conflict' };
    throw error;
  }
}

/**
 * Copy every object of a source repository that the target does not have.
 * @param fs - Repository filesystem.
 * @param source - Source bare git directory.
 * @param target - Target bare git directory.
 */
async function copyObjects(
  fs: FsClient,
  source: string,
  target: string,
): Promise<void> {
  const helper = toCopyFs(fs);
  const walk = async (relative: string): Promise<void> => {
    const from = `${source}/objects${relative}`;
    const to = `${target}/objects${relative}`;
    let entries: string[];
    try {
      entries = await helper.readdir(from);
    } catch {
      return;
    }
    try {
      await helper.mkdir(to);
    } catch {
      // Target directory already exists.
    }
    for (const entry of entries) {
      const child = `${relative}/${entry}`;
      const stats = (await helper.stat(`${from}/${entry}`)) as { isDirectory?: () => boolean };
      if (stats.isDirectory?.()) {
        await walk(child);
        continue;
      }
      try {
        await helper.stat(`${to}/${entry}`);
        continue;
      } catch {
        // Missing in the target: copy it below.
      }
      const data = await helper.readFile(`${from}/${entry}`);
      await helper.writeFile(
        `${to}/${entry}`,
        typeof data === 'string' ? new TextEncoder().encode(data) : data,
      );
    }
  };
  await walk('');
}

/**
 * Merge a branch from another repository, copying missing objects first.
 *
 * The source branch is exposed as a remote-tracking ref in the target so the
 * merge can resolve it without sharing a filesystem layout with the source.
 *
 * @param store - Repository store holding both repositories.
 * @param target - Repository receiving the merge commit.
 * @param options - Source repository, branch, base, message and author.
 * @returns The merge commit sha, or `conflict` when the branches diverge.
 */
export async function mergeExternalBranch(
  store: GitstubStore,
  target: GitstubRepoRef,
  options: MergeExternalBranchOptions,
): Promise<MergeBranchesResult> {
  const { source, branch } = options;
  const sha = await store.branchSha(source.owner, source.repo, branch);
  if (!sha) return { kind: 'conflict' };

  const fs = storeFs(store);
  const targetDir = store.gitdirFor(target.owner, target.repo);
  await copyObjects(
    fs,
    store.gitdirFor(source.owner, source.repo),
    targetDir,
  );

  const ref = `refs/remotes/${source.owner}/${branch}`;
  await git.writeRef({ fs, gitdir: targetDir, ref, value: sha, force: true });

  return mergeBranches(store, target, { ...options, head: ref });
}

/**
 * Push a prepared commit onto a branch without changing the tree.
 *
 * Used by demo scenarios that pre-arrange a moved pull request head.
 *
 * @param store - Repository store holding the repository.
 * @param repo - Repository to commit in.
 * @param branch - Branch that receives the commit.
 * @param options - Commit message and author identity.
 * @returns The new commit sha.
 */
export async function pushPreparedCommit(
  store: GitstubStore,
  repo: GitstubRepoRef,
  branch: string,
  options: PreparedCommitOptions,
): Promise<string> {
  const fs = storeFs(store);
  const gitdir = store.gitdirFor(repo.owner, repo.repo);
  const head = await store.branchSha(repo.owner, repo.repo, branch);
  if (!head) throw new Error(`Unknown branch: ${branch}`);

  const { commit } = await git.readCommit({ fs, gitdir, oid: head });
  const author = normalizeAuthor(options.author);
  const sha = await git.writeCommit({
    fs,
    gitdir,
    commit: {
      message: options.message,
      tree: commit.tree,
      parent: [head],
      author,
      committer: author,
    },
  });
  await git.writeRef({ fs, gitdir, ref: `refs/heads/${branch}`, value: sha, force: true });
  return sha;
}
