/** Author identity declared for a seeded commit. */
export interface CommitAuthorSpec {
  /** Display name of the author. */
  name: string;
  /** Email address of the author. */
  email: string;
}

/** A single commit declared in a repository specification. */
export interface CommitSpec {
  /** Stable logical id used to reference this commit from parents and tags. */
  id: string;
  /** Branch the commit belongs to. */
  branch: string;
  /**
   * Parent commit ids in order. Defaults to the previous commit declared on
   * the same branch, or no parent for the first commit on a branch.
   */
  parents?: string[];
  /** Commit message. */
  message: string;
  /** Author and committer identity. */
  author: CommitAuthorSpec;
  /** Deterministic commit timestamp in seconds since the Unix epoch. */
  timestamp: number;
  /** Files to write for this commit; a null value deletes the path. */
  files: Record<string, string | null>;
}

/** Declarative description of a repository to seed. */
export interface RepoSpec {
  /** Branch HEAD points at, e.g. `main`. */
  defaultBranch: string;
  /** Commits in creation order. */
  commits: CommitSpec[];
  /** Optional tags mapping a tag name to a commit id. */
  tags?: Record<string, string>;
}

/** Object ids produced by seeding a repository, keyed by logical id. */
export interface SeedResult {
  /** Commit oid for every declared commit id. */
  commitOids: Record<string, string>;
  /** Head commit oid for every branch that received commits. */
  branchOids: Record<string, string>;
}
