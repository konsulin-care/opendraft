import git from 'isomorphic-git';
import type { FsClient } from 'isomorphic-git';
import type { GitstubRepoRef, GitstubStore } from './store.js';

/** Relationship between a base and a head ref. */
export type CompareStatus = 'ahead' | 'behind' | 'diverged' | 'identical';

/** Result of comparing two refs inside a gitstub repository. */
export interface CompareRefResult {
  /** Commits reachable from head but not from base. */
  aheadBy: number;
  /** Commits reachable from base but not from head. */
  behindBy: number;
  /** Relationship derived from the ahead and behind counts. */
  status: CompareStatus;
  /** Merge base commit shared by both refs. */
  mergeBaseSha: string;
  /** Paths whose content differs between the merge base and head. */
  files: string[];
}

/** Internal filesystem held by {@link GitstubStore}. */
interface StoreWithFs {
  fs: FsClient;
}

/**
 * Read the filesystem a store was created over.
 * @param store - Repository store.
 * @returns Filesystem client backing the store.
 */
function storeFs(store: GitstubStore): FsClient {
  const fs = (store as unknown as StoreWithFs).fs;
  if (!fs) throw new Error('GitstubStore filesystem is unavailable');
  return fs;
}

/**
 * Resolve a branch, tag, ref or full commit sha to an object id.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param ref - Ref name or commit sha.
 * @returns The resolved commit oid.
 */
async function resolveCommit(fs: FsClient, gitdir: string, ref: string): Promise<string> {
  if (/^[0-9a-f]{40}$/.test(ref)) return ref;
  try {
    return await git.resolveRef({ fs, gitdir, ref: `refs/heads/${ref}` });
  } catch {
    // Not a branch.
  }
  try {
    return await git.resolveRef({ fs, gitdir, ref: `refs/tags/${ref}` });
  } catch {
    // Not a tag.
  }
  return git.resolveRef({ fs, gitdir, ref });
}

/** Traversal state carried while flattening a tree. */
interface TreeWalk {
  /** Path prefix accumulated so far. */
  prefix: string;
  /** Map receiving the path to blob oid entries. */
  out: Map<string, string>;
}

/**
 * Flatten a tree into a map of path to blob oid.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param treeOid - Root tree oid to read.
 * @param walk - Path prefix and map receiving the entries.
 */
async function flattenTree(
  fs: FsClient,
  gitdir: string,
  treeOid: string,
  walk: TreeWalk,
): Promise<void> {
  const { tree } = await git.readTree({ fs, gitdir, oid: treeOid });
  for (const entry of tree) {
    const path = walk.prefix ? `${walk.prefix}/${entry.path}` : entry.path;
    if (entry.type === 'tree') {
      await flattenTree(fs, gitdir, entry.oid, { prefix: path, out: walk.out });
      continue;
    }
    walk.out.set(path, entry.oid);
  }
}

/**
 * List the blob oid of every file in a commit.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param oid - Commit oid to read.
 * @returns Map of repository-relative path to blob oid.
 */
async function commitFiles(
  fs: FsClient,
  gitdir: string,
  oid: string,
): Promise<Map<string, string>> {
  const { commit } = await git.readCommit({ fs, gitdir, oid });
  const files = new Map<string, string>();
  await flattenTree(fs, gitdir, commit.tree, { prefix: '', out: files });
  return files;
}

/**
 * Compare the trees of the merge base and head, returning changed paths.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param baseOid - Merge base commit oid.
 * @param headOid - Head commit oid.
 * @returns Sorted paths whose blob oid differs between the two commits.
 */
async function changedFiles(
  fs: FsClient,
  gitdir: string,
  baseOid: string,
  headOid: string,
): Promise<string[]> {
  const [baseFiles, headFiles] = await Promise.all([
    commitFiles(fs, gitdir, baseOid),
    commitFiles(fs, gitdir, headOid),
  ]);
  const paths = new Set([...baseFiles.keys(), ...headFiles.keys()]);
  const changed: string[] = [];
  for (const path of paths) {
    if (baseFiles.get(path) !== headFiles.get(path)) changed.push(path);
  }
  return changed.sort();
}

/** Derive the compare status from ahead and behind counts. */
function statusFor(aheadBy: number, behindBy: number): CompareStatus {
  if (aheadBy > 0 && behindBy > 0) return 'diverged';
  if (aheadBy > 0) return 'ahead';
  if (behindBy > 0) return 'behind';
  return 'identical';
}

/**
 * Compare two refs of a gitstub repository.
 *
 * Counts commits reachable from only one side, finds the merge base and lists
 * the paths changed between the merge base and head.
 *
 * @param store - Repository store holding the repository.
 * @param repo - Repository to compare in.
 * @param base - Base branch, tag or commit sha.
 * @param head - Head branch, tag or commit sha.
 * @returns Ahead and behind counts, status, merge base and changed files.
 */
export async function compareRefs(
  store: GitstubStore,
  repo: GitstubRepoRef,
  base: string,
  head: string,
): Promise<CompareRefResult> {
  const fs = storeFs(store);
  const gitdir = store.gitdirFor(repo.owner, repo.repo);
  const [baseSha, headSha] = await Promise.all([
    resolveCommit(fs, gitdir, base),
    resolveCommit(fs, gitdir, head),
  ]);

  const bases = await git.findMergeBase({ fs, gitdir, oids: [baseSha, headSha] });
  const mergeBaseSha = bases.find((oid): oid is string => typeof oid === 'string');
  if (!mergeBaseSha) throw new Error(`No merge base for ${base} and ${head}`);

  const [baseHistory, headHistory] = await Promise.all([
    git.log({ fs, gitdir, ref: baseSha, force: true }),
    git.log({ fs, gitdir, ref: headSha, force: true }),
  ]);
  const baseSet = new Set(baseHistory.map((entry) => entry.oid));
  const headSet = new Set(headHistory.map((entry) => entry.oid));
  const aheadBy = headHistory.filter((entry) => !baseSet.has(entry.oid)).length;
  const behindBy = baseHistory.filter((entry) => !headSet.has(entry.oid)).length;

  const files = await changedFiles(fs, gitdir, mergeBaseSha, headSha);

  return {
    aheadBy,
    behindBy,
    status: statusFor(aheadBy, behindBy),
    mergeBaseSha,
    files,
  };
}
