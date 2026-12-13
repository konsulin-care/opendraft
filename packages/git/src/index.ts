import git from 'isomorphic-git';
import type { FsClient } from 'isomorphic-git';
import { MemoryFS } from './memory-fs.js';
import { stagePaths } from './stage.js';

/**
 * Git operations using isomorphic-git with in-memory filesystem.
 * In production, this would use LightningFS or another browser-compatible filesystem.
 */
export class GitOperations {
  private fs: MemoryFS;
  private dir: string;

  /**
   * Create Git operations instance.
   * @param _workspace - Workspace adapter (reserved for future use).
   * @param dir - Repository directory path (default: '/').
   */
  constructor(_workspace: unknown, dir = '/') {
    this.fs = new MemoryFS();
    this.dir = dir;
  }

  /**
   * Initialize a new Git repository.
   */
  async initRepo(): Promise<void> {
    await git.init({
      fs: this.fs,
      dir: this.dir,
    });
  }

  /**
   * Check if repository is initialized.
   * @returns True if .git directory exists.
   */
  async isInitialized(): Promise<boolean> {
    try {
      await git.resolveRef({
        fs: this.fs,
        dir: this.dir,
        ref: 'HEAD',
      });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Commit all staged files.
   * @param message - Commit message.
   * @returns Commit hash.
   * @throws Error if repository is not initialized.
   */
  async commit(message: string): Promise<string> {
    const isInit = await this.isInitialized();
    if (!isInit) {
      throw new Error('Repository not initialized');
    }

    // Stage all files
    const statusMatrix = await git.statusMatrix({
      fs: this.fs,
      dir: this.dir,
      ignored: true,
    });

    await stagePaths(
      this.fs as unknown as FsClient,
      this.dir,
      statusMatrix
        .map(([filepath]) => filepath)
        .filter((p) => p !== '.git' && !p.startsWith('.git/')),
    );

    // Create commit
    const sha = await git.commit({
      fs: this.fs,
      dir: this.dir,
      message,
      author: {
        name: 'OpenDraft',
        email: 'opendraft@example.com',
        timestamp: Date.now(),
        timezoneOffset: 0,
      },
    });

    return sha;
  }
}

export { MemoryFS } from './memory-fs.js';
export { isIgnoredPath } from './ignore.js';
export { gitBlobOid, readTreeOids } from './tree-oids.js';
export { openProjectFs, deleteProjectFs } from './indexeddb-fs.js';
export { commitFilesOnBranch, readWorkingFiles } from './branch-commit.js';
export { ensureBranch } from './ensure-branch.js';
export { findMergeBaseDeepening, MergeBaseNotFoundError } from './merge-base.js';
export { readCommitFiles, listPathAuthors } from './read-tree.js';
export type { PathAuthor, ListPathAuthorsOptions } from './read-tree.js';
export { commitTree } from './merge-commit.js';
export type {
  CommitTreeOptions,
  MergeCommitAuthor,
} from './merge-commit.js';
export type { CommitFilesOnBranchOptions } from './branch-commit.js';
export { preCommitAssembly } from './commit.js';
export { RemoteGit, relayUrl } from './remote.js';
export type { CloneResult, RemoteGitOptions } from './remote.js';
export { LocalRepo } from './local-repo.js';
export type {
  CloneShallowOptions,
  CloneShallowResult,
  FetchOptions,
  LocalRepoAuthor,
  PushOptions,
} from './local-repo.js';
export { seedRepo } from './gitstub/seed.js';
export { GitstubStore } from './gitstub/store.js';
export type {
  GitstubBranch,
  GitstubCreateResult,
  GitstubRepoRef,
} from './gitstub/store.js';
export { compareRefs } from './gitstub/compare.js';
export type {
  CompareRefResult,
  CompareStatus,
} from './gitstub/compare.js';
export {
  mergeBranches,
  mergeExternalBranch,
  pushPreparedCommit,
} from './gitstub/merge.js';
export type {
  MergeBranchesOptions,
  MergeBranchesResult,
  MergeExternalBranchOptions,
  PreparedCommitOptions,
} from './gitstub/merge.js';
export { buildInfoRefsAdvertisement } from './gitstub/info-refs.js';
export type {
  GitService,
  InfoRefsAdvertisement,
  InfoRefsOptions,
} from './gitstub/info-refs.js';
export { handleUploadPack } from './gitstub/upload-pack.js';
export type {
  UploadPackOptions,
  UploadPackResult,
} from './gitstub/upload-pack.js';
export { handleGitRequest } from './gitstub/handler.js';
export type { GitRequest, GitResponse } from './gitstub/handler.js';
export { createGitstubHttp } from './gitstub/http-client.js';
export type {
  CommitAuthorSpec,
  CommitSpec,
  RepoSpec,
  SeedResult,
} from './gitstub/types.js';
