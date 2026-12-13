import git from 'isomorphic-git';
import type { CallbackFsClient, FsClient } from 'isomorphic-git';
import { seedRepo } from './seed.js';
import type { RepoSpec, SeedResult } from './types.js';

/** Filesystem subset used to inspect repository directories. */
interface StoreFs {
  readdir: (filepath: string) => Promise<string[]>;
  stat: (filepath: string) => Promise<unknown>;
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

/**
 * Map `owner/repo` identifiers onto bare git directories under a root such as
 * `/repos/<owner>/<repo>.git`.
 */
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
    } catch {
      return false;
    }
  }

  /**
   * Create and seed a bare repository in the store.
   * @param owner - Repository owner.
   * @param repo - Repository name without `.git`.
   * @param spec - Repository specification.
   * @returns Repository location and seeded oids.
   */
  async create(
    owner: string,
    repo: string,
    spec: RepoSpec,
  ): Promise<GitstubCreateResult> {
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
}
