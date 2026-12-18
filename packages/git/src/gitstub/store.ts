import git from 'isomorphic-git';
import type { CallbackFsClient, FsClient } from 'isomorphic-git';
import { seedRepo } from './seed.js';
import type { RepoSpec, SeedResult } from './types.js';

/** Filesystem subset used to inspect and copy repository directories. */
interface StoreFs {
  readdir: (filepath: string) => Promise<string[]>;
  stat: (filepath: string) => Promise<unknown>;
  readFile: (filepath: string) => Promise<Uint8Array | string>;
  writeFile: (filepath: string, data: Uint8Array) => Promise<void>;
  mkdir: (filepath: string) => Promise<void>;
}

/**
 * Adapt either flavour of isomorphic-git filesystem to promise methods.
 * @param fs - Repository filesystem, promise or callback based.
 * @returns Promise-based directory helpers.
 */
function toStoreFs(fs: FsClient): StoreFs {
  if ('promises' in fs) {
    return fs.promises as unknown as StoreFs;
  }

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

/** Repository location returned by listing the store. */
export interface GitstubRepoRef {
  /** Repository owner. */
  owner: string;
  /** Repository name without the `.git` suffix. */
  repo: string;
}

/** Result of creating a repository in the store. */
export interface GitstubCreateResult extends GitstubRepoRef, SeedResult {
  /** Bare git directory of the created repository. */
  gitdir: string;
}

/** A branch ref of a gitstub repository. */
export interface GitstubBranch {
  /** Branch name without the `refs/heads/` prefix. */
  name: string;
  /** Commit oid the branch head points at. */
  sha: string;
}

/** Result of forking a repository in the store. */
export interface GitstubForkResult extends GitstubRepoRef {
  /** Bare git directory of the fork. */
  gitdir: string;
  /** Branch HEAD of the fork points at. */
  defaultBranch: string;
}

/** Map `owner/repo` identifiers onto bare git directories under a root. */
export class GitstubStore {
  private readonly fs: FsClient;
  private readonly storeFs: StoreFs;
  private readonly root: string;

  /**
   * Create a store over an isomorphic-git filesystem.
   * @param fs - Repository filesystem.
   * @param root - Directory containing owner directories (default: `/repos`).
   */
  constructor(fs: FsClient, root = '/repos') {
    this.fs = fs;
    this.storeFs = toStoreFs(fs);
    this.root = root.replace(/\/+$/, '') || '/';
  }

  /**
   * Resolve the bare git directory for a repository.
   * @param owner - Repository owner.
   * @param repo - Repository name without `.git`.
   * @returns Bare git directory path.
   */
  gitdirFor(owner: string, repo: string): string {
    return `${this.root}/${owner}/${repo}.git`;
  }

  /**
   * Check whether a repository exists in the store.
   * @param owner - Repository owner.
   * @param repo - Repository name without `.git`.
   * @returns True when the bare repository exists.
   */
  async has(owner: string, repo: string): Promise<boolean> {
    try {
      await this.storeFs.stat(`${this.gitdirFor(owner, repo)}/HEAD`);
      return true;
    } catch { return false; }
  }

  /**
   * Create and seed a bare repository in the store.
   * @param owner - Repository owner.
   * @param repo - Repository name without `.git`.
   * @param spec - Repository specification.
   * @returns Repository location and seeded oids.
   */
  async create(owner: string, repo: string, spec: RepoSpec): Promise<GitstubCreateResult> {
    const gitdir = this.gitdirFor(owner, repo);
    const seeded = await seedRepo(this.fs, gitdir, spec);
    return { owner, repo, gitdir, ...seeded };
  }

  /**
   * List every repository in the store.
   * @returns Repository references without the `.git` suffix.
   */
  async list(): Promise<GitstubRepoRef[]> {
    const repos: GitstubRepoRef[] = [];
    let owners: string[];
    try {
      owners = await this.storeFs.readdir(this.root);
    } catch {
      return repos;
    }

    for (const owner of owners.sort()) {
      let entries: string[];
      try {
        entries = await this.storeFs.readdir(`${this.root}/${owner}`);
      } catch {
        continue;
      }
      for (const entry of entries.sort()) {
        if (entry.endsWith('.git')) {
          repos.push({ owner, repo: entry.slice(0, -'.git'.length) });
        }
      }
    }

    return repos;
  }

  /**
   * Initialize only the bare repository without seeding commits.
   * @param owner - Repository owner.
   * @param repo - Repository name without `.git`.
   * @param defaultBranch - Branch HEAD should point at.
   * @returns Bare git directory path.
   */
  async init(owner: string, repo: string, defaultBranch: string): Promise<string> {
    const gitdir = this.gitdirFor(owner, repo);
    await git.init({ fs: this.fs, gitdir, bare: true, defaultBranch });
    return gitdir;
  }

  /**
   * Resolve the head oid of a branch, or null when it does not exist.
   * @param owner - Repository owner.
   * @param repo - Repository name without `.git`.
   * @param branch - Branch name without the `refs/heads/` prefix.
   * @returns Commit oid the branch points at, or null.
   */
  async branchSha(owner: string, repo: string, branch: string): Promise<string | null> {
    if (!(await this.has(owner, repo))) return null;
    try {
      return await git.resolveRef({
        fs: this.fs,
        gitdir: this.gitdirFor(owner, repo),
        ref: `refs/heads/${branch}`,
      });
    } catch {
      return null;
    }
  }

  /**
   * List every branch of a repository with its head oid.
   * @param owner - Repository owner.
   * @param repo - Repository name without `.git`.
   * @returns Branch names and head oids, sorted by name.
   */
  async listBranches(owner: string, repo: string): Promise<GitstubBranch[]> {
    if (!(await this.has(owner, repo))) return [];
    const gitdir = this.gitdirFor(owner, repo);
    const names = await git.listBranches({ fs: this.fs, gitdir });
    const branches: GitstubBranch[] = [];
    for (const name of names.sort()) {
      const sha = await this.branchSha(owner, repo, name);
      if (sha) branches.push({ name, sha });
    }
    return branches;
  }

  /**
   * Delete a branch ref from a repository.
   * @param owner - Repository owner.
   * @param repo - Repository name without `.git`.
   * @param branch - Branch name without the `refs/heads/` prefix.
   */
  async deleteBranch(owner: string, repo: string, branch: string): Promise<void> {
    const gitdir = this.gitdirFor(owner, repo);
    await git.deleteRef({ fs: this.fs, gitdir, ref: `refs/heads/${branch}` });
  }

  /**
   * Create a lightweight tag ref at a commit.
   * @param owner - Repository owner.
   * @param repo - Repository name without `.git`.
   * @param tag - Tag name without the `refs/tags/` prefix.
   * @param sha - Commit oid the tag points at.
   * @returns True when the tag was created, false when it already existed.
   */
  async createTag(owner: string, repo: string, tag: string, sha: string): Promise<boolean> {
    const gitdir = this.gitdirFor(owner, repo);
    try {
      await git.resolveRef({ fs: this.fs, gitdir, ref: `refs/tags/${tag}` });
      return false;
    } catch {
      // Tag does not exist yet.
    }
    await git.writeRef({ fs: this.fs, gitdir, ref: `refs/tags/${tag}`, value: sha });
    return true;
  }

  /**
   * Copy a bare repository to another owner, preserving every object and ref.
   *
   * @param sourceOwner - Owner of the repository to copy.
   * @param sourceRepo - Repository name without `.git`.
   * @param targetOwner - Owner of the fork.
   * @param targetRepo - Fork name, defaults to the source name.
   * @returns The fork location and default branch, or null when the source is
   *          missing.
   */
  async fork(sourceOwner: string, sourceRepo: string, targetOwner: string, targetRepo: string = sourceRepo): Promise<GitstubForkResult | null> {
    if (!(await this.has(sourceOwner, sourceRepo))) return null;
    const gitdir = this.gitdirFor(targetOwner, targetRepo);
    if (!(await this.has(targetOwner, targetRepo))) {
      const ownerDir = `${this.root}/${targetOwner}`;
      try { await this.storeFs.stat(ownerDir); } catch { await this.storeFs.mkdir(ownerDir); }
      await this.copyDirectory(this.gitdirFor(sourceOwner, sourceRepo), gitdir);
    }

    const defaultBranch = (await git.currentBranch({ fs: this.fs, gitdir })) ?? 'main';
    return { owner: targetOwner, repo: targetRepo, gitdir, defaultBranch };
  }

  /**
   * Recursively copy a repository directory tree.
   * @param source - Directory to read.
   * @param target - Directory to write.
   */
  private async copyDirectory(source: string, target: string): Promise<void> {
    await this.storeFs.mkdir(target);
    const entries = await this.storeFs.readdir(source);
    for (const entry of entries) {
      const from = `${source}/${entry}`;
      const to = `${target}/${entry}`;
      const stats = (await this.storeFs.stat(from)) as { isDirectory?: () => boolean };
      if (stats.isDirectory?.()) {
        await this.copyDirectory(from, to);
        continue;
      }
      const data = await this.storeFs.readFile(from);
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      await this.storeFs.writeFile(to, bytes);
    }
  }
}
