import git from 'isomorphic-git';
import type { FsClient, TreeEntry } from 'isomorphic-git';
import type { CommitSpec, RepoSpec, SeedResult } from './types.js';

/** Directory entry produced while building a nested git tree. */
interface TreeDirectory {
  files: Map<string, string>;
  dirs: Map<string, TreeDirectory>;
}

/**
 * Create an empty tree directory node.
 * @returns Empty directory node.
 */
function createDirectory(): TreeDirectory {
  return { files: new Map(), dirs: new Map() };
}

/**
 * Insert a file into the nested directory structure.
 * @param root - Root directory node.
 * @param filepath - Repository-relative path.
 * @param oid - Blob oid for the file contents.
 */
function insertFile(root: TreeDirectory, filepath: string, oid: string): void {
  const parts = filepath.split('/').filter(Boolean);
  if (parts.length === 0) {
    return;
  }
  let current = root;
  for (const part of parts.slice(0, -1)) {
    let next = current.dirs.get(part);
    if (!next) {
      next = createDirectory();
      current.dirs.set(part, next);
    }
    current = next;
  }
  current.files.set(parts[parts.length - 1], oid);
}

/**
 * Sort tree entries the way git does: directories are compared as if their
 * name ended with a slash.
 * @param entries - Entries with a sort key.
 * @returns Sorted entries.
 */
function sortEntries(entries: Array<{ key: string; entry: TreeEntry }>): TreeEntry[] {
  return entries
    .sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0))
    .map((item) => item.entry);
}

/**
 * Recursively write a directory node as git tree objects.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param directory - Directory node to write.
 * @returns The tree oid for the directory.
 */
async function writeDirectory(
  fs: FsClient,
  gitdir: string,
  directory: TreeDirectory,
): Promise<string> {
  const entries: Array<{ key: string; entry: TreeEntry }> = [];

  for (const [name, oid] of directory.files) {
    entries.push({
      key: name,
      entry: { mode: '100644', path: name, oid, type: 'blob' },
    });
  }

  for (const [name, child] of directory.dirs) {
    const oid = await writeDirectory(fs, gitdir, child);
    entries.push({
      key: `${name}/`,
      entry: { mode: '040000', path: name, oid, type: 'tree' },
    });
  }

  return git.writeTree({ fs, gitdir, tree: sortEntries(entries) });
}

/**
 * Write the full file map as a nested tree.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param files - Map of path to UTF-8 contents.
 * @returns Root tree oid.
 */
async function writeTreeFromFiles(
  fs: FsClient,
  gitdir: string,
  files: Map<string, string>,
): Promise<string> {
  const root = createDirectory();
  const encoder = new TextEncoder();

  for (const [filepath, content] of files) {
    const oid = await git.writeBlob({
      fs,
      gitdir,
      blob: encoder.encode(content),
    });
    insertFile(root, filepath, oid);
  }

  return writeDirectory(fs, gitdir, root);
}

/**
 * Resolve the parent commit ids declared for a commit.
 * @param commit - Commit specification.
 * @param lastOnBranch - Most recent commit id per branch.
 * @returns Parent commit ids in declared order.
 */
function resolveParentIds(
  commit: CommitSpec,
  lastOnBranch: Map<string, string>,
): string[] {
  if (commit.parents) {
    return commit.parents;
  }
  const previous = lastOnBranch.get(commit.branch);
  return previous ? [previous] : [];
}

/** Mutable state accumulated while seeding commits. */
interface SeedState {
  commitOids: Record<string, string>;
  branchOids: Record<string, string>;
  filesByCommit: Map<string, Map<string, string>>;
  lastOnBranch: Map<string, string>;
}

/**
 * Create empty seed state.
 * @returns State accumulator for one repository.
 */
function createSeedState(): SeedState {
  return {
    commitOids: {},
    branchOids: {},
    filesByCommit: new Map(),
    lastOnBranch: new Map(),
  };
}

/**
 * Write one declared commit and record its oids and cumulative files.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param commit - Commit specification.
 * @param state - Accumulated seed state, mutated in place.
 */
async function seedCommit(
  fs: FsClient,
  gitdir: string,
  commit: CommitSpec,
  state: SeedState,
): Promise<void> {
  const parentIds = resolveParentIds(commit, state.lastOnBranch);
  const parentOids = parentIds.map((id) => {
    const oid = state.commitOids[id];
    if (!oid) {
      throw new Error(`Unknown parent commit id: ${id}`);
    }
    return oid;
  });

  const files = new Map(state.filesByCommit.get(parentIds[0] ?? '') ?? []);
  for (const [filepath, content] of Object.entries(commit.files)) {
    if (content === null) {
      files.delete(filepath);
    } else {
      files.set(filepath, content);
    }
  }

  const identity = {
    name: commit.author.name,
    email: commit.author.email,
    timestamp: commit.timestamp,
    timezoneOffset: 0,
  };
  const tree = await writeTreeFromFiles(fs, gitdir, files);
  const oid = await git.writeCommit({
    fs,
    gitdir,
    commit: {
      message: commit.message,
      tree,
      parent: parentOids,
      author: identity,
      committer: identity,
    },
  });

  state.commitOids[commit.id] = oid;
  state.filesByCommit.set(commit.id, files);
  state.lastOnBranch.set(commit.branch, commit.id);
}

/**
 * Point every branch at its last declared commit.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param state - Accumulated seed state, branch oids are recorded.
 */
async function writeBranchRefs(
  fs: FsClient,
  gitdir: string,
  state: SeedState,
): Promise<void> {
  for (const [branch, commitId] of state.lastOnBranch) {
    const oid = state.commitOids[commitId];
    state.branchOids[branch] = oid;
    await git.writeRef({
      fs,
      gitdir,
      ref: `refs/heads/${branch}`,
      value: oid,
      force: true,
    });
  }
}

/**
 * Create lightweight tags for the declared tag map.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory.
 * @param tags - Tag name to commit id mapping.
 * @param commitOids - Resolved commit oids by logical id.
 */
async function writeTagRefs(
  fs: FsClient,
  gitdir: string,
  tags: Record<string, string>,
  commitOids: Record<string, string>,
): Promise<void> {
  for (const [tag, commitId] of Object.entries(tags)) {
    const oid = commitOids[commitId];
    if (!oid) {
      throw new Error(`Unknown tag commit id: ${commitId}`);
    }
    await git.writeRef({
      fs,
      gitdir,
      ref: `refs/tags/${tag}`,
      value: oid,
      force: true,
    });
  }
}

/**
 * Seed a bare git repository from a declarative specification using the
 * isomorphic-git low-level object APIs. Files are cumulative from the first
 * parent's tree and commits keep their declared parent order.
 * @param fs - Repository filesystem.
 * @param gitdir - Bare git directory to create.
 * @param spec - Repository specification.
 * @returns Commit and branch oids keyed by logical id.
 */
export async function seedRepo(
  fs: FsClient,
  gitdir: string,
  spec: RepoSpec,
): Promise<SeedResult> {
  await git.init({ fs, gitdir, bare: true, defaultBranch: spec.defaultBranch });

  const state = createSeedState();
  for (const commit of spec.commits) {
    await seedCommit(fs, gitdir, commit, state);
  }

  await writeBranchRefs(fs, gitdir, state);
  await writeTagRefs(fs, gitdir, spec.tags ?? {}, state.commitOids);
  await git.writeRef({
    fs,
    gitdir,
    ref: 'HEAD',
    value: `refs/heads/${spec.defaultBranch}`,
    symbolic: true,
    force: true,
  });

  return { commitOids: state.commitOids, branchOids: state.branchOids };
}
