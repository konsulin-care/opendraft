import git from 'isomorphic-git';
import type { FsClient } from 'isomorphic-git';

/** Author identity used for merge commits. */
export interface MergeCommitAuthor {
  name: string;
  email: string;
  timestamp?: number;
  timezoneOffset?: number;
}

/** Options for creating a commit from an explicit tree write. */
export interface CommitTreeOptions {
  /** Branch to commit onto; it is left checked out afterwards. */
  branch: string;
  /** Parent commit shas in order. */
  parents: string[];
  /**
   * Optional commit whose tree becomes the starting point for the commit.
   * When set, the worktree and index are reset to this commit's tree while
   * HEAD stays on `branch`, so files not listed in `files` keep that tree's
   * content instead of the checked-out branch's content.
   */
  baseTree?: string;
  /** Files to write; a null value deletes the file. */
  files: Map<string, string | null>;
  message: string;
  author: MergeCommitAuthor;
}

/** Promise-based filesystem client used by isomorphic-git. */
interface PromiseFs {
  writeFile: (filepath: string, data: Uint8Array | string) => Promise<unknown>;
  mkdir: (filepath: string, opts?: { recursive?: boolean }) => Promise<unknown>;
  unlink: (filepath: string) => Promise<unknown>;
}

/**
 * Extract the promise-based API from an isomorphic-git filesystem client.
 * @param fs - Isomorphic-git filesystem client.
 * @returns Promise-based filesystem API.
 */
function getPromiseFs(fs: FsClient): PromiseFs {
  if ('promises' in fs && fs.promises) {
    return fs.promises as unknown as PromiseFs;
  }
  throw new Error('commitTree requires a promise-based filesystem');
}

/**
 * Join a repository directory with a repository-relative path.
 * @param dir - Repository directory.
 * @param filepath - Repository-relative path.
 * @returns Absolute path without duplicate slashes.
 */
function joinPath(dir: string, filepath: string): string {
  const base = dir === '/' ? '' : dir.replace(/\/+$/, '');
  return `${base}/${filepath.replace(/^\/+/, '')}`;
}

/**
 * Normalize a branch name into its full refs/heads form.
 * @param branch - Branch name or full ref.
 * @returns Fully qualified branch ref.
 */
function branchRef(branch: string): string {
  return branch.startsWith('refs/') ? branch : `refs/heads/${branch}`;
}

/**
 * Check out a branch, creating it when it does not exist yet.
 * @param fs - Isomorphic-git filesystem client.
 * @param dir - Repository directory.
 * @param branch - Branch name or full ref.
 */
async function checkoutBranch(
  fs: FsClient,
  dir: string,
  branch: string,
): Promise<void> {
  const current = await git.currentBranch({ fs, dir });
  const short = branch.replace(/^refs\/heads\//, '');
  if (current === short) {
    return;
  }
  try {
    await git.branch({ fs, dir, ref: branch, checkout: true });
  } catch {
    await git.checkout({ fs, dir, ref: branch });
  }
}

/**
 * Delete a file from the worktree and stage its removal.
 * @param fs - Isomorphic-git filesystem client.
 * @param dir - Repository directory.
 * @param filepath - Repository-relative path.
 */
async function removeFile(
  fs: FsClient,
  dir: string,
  filepath: string,
): Promise<void> {
  const promises = getPromiseFs(fs);
  try {
    await promises.unlink(joinPath(dir, filepath));
  } catch {
    // Missing working-tree file: nothing to delete.
  }
  try {
    await git.remove({ fs, dir, filepath });
  } catch {
    // Missing or untracked file: nothing to stage as removed.
  }
}

/**
 * Write a file to the worktree and stage it.
 * @param fs - Isomorphic-git filesystem client.
 * @param dir - Repository directory.
 * @param filepath - Repository-relative path.
 * @param content - File contents.
 */
async function writeFile(
  fs: FsClient,
  dir: string,
  filepath: string,
  content: string,
): Promise<void> {
  const promises = getPromiseFs(fs);
  const target = joinPath(dir, filepath);
  const parent = target.slice(0, target.lastIndexOf('/'));
  try {
    await promises.mkdir(parent, { recursive: true });
  } catch {
    // Parent directory already exists.
  }
  await promises.writeFile(target, content);
  await git.add({ fs, dir, filepath });
}

/**
 * Write a set of files to the worktree, stage them, and commit with explicit
 * parents on the given branch. Null values remove files from both.
 * @param fs - Isomorphic-git filesystem client.
 * @param dir - Repository directory.
 * @param opts - Branch, parents, files, commit message and author.
 * @returns The new commit sha.
 */
export async function commitTree(
  fs: FsClient,
  dir: string,
  opts: CommitTreeOptions,
): Promise<string> {
  const ref = branchRef(opts.branch);

  await checkoutBranch(fs, dir, opts.branch);

  if (opts.baseTree) {
    await git.checkout({
      fs,
      dir,
      ref: opts.baseTree,
      force: true,
      noUpdateHead: true,
    });
  }

  for (const [filepath, content] of opts.files) {
    if (content === null) {
      await removeFile(fs, dir, filepath);
      continue;
    }
    await writeFile(fs, dir, filepath, content);
  }

  const sha = await git.commit({
    fs,
    dir,
    message: opts.message,
    author: {
      name: opts.author.name,
      email: opts.author.email,
      timestamp: opts.author.timestamp ?? Math.floor(Date.now() / 1000),
      timezoneOffset: opts.author.timezoneOffset ?? 0,
    },
    parent: opts.parents,
    ref,
  });

  const current = await git.currentBranch({ fs, dir });
  const short = opts.branch.replace(/^refs\/heads\//, '');
  if (current !== short) {
    await git.writeRef({ fs, dir, ref: 'HEAD', value: ref, force: true });
  }

  return sha;
}
