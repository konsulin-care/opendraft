import git from 'isomorphic-git';
import type { FsClient } from 'isomorphic-git';

/** Author of a commit that touched a path. */
export interface PathAuthor {
  name: string;
  timestamp: number;
}

/** Options for listing the authors that touched a path within a range. */
export interface ListPathAuthorsOptions {
  /** Exclusive lower bound of the range. */
  base: string;
  /** Inclusive upper bound of the range. */
  tip: string;
  /** Repository-relative path to inspect. */
  path: string;
}

/**
 * Read every file in a commit tree that passes the filter.
 * @param fs - Repository filesystem.
 * @param dir - Repository directory path.
 * @param oid - Commit oid to read from.
 * @param filter - Predicate on repository-relative paths.
 * @returns Map of path to UTF-8 contents for the matching files.
 */
export async function readCommitFiles(
  fs: FsClient,
  dir: string,
  oid: string,
  filter: (path: string) => boolean,
): Promise<Map<string, string>> {
  const filepaths = await git.listFiles({ fs, dir, ref: oid });
  const files = new Map<string, string>();

  for (const filepath of filepaths) {
    if (!filter(filepath)) {
      continue;
    }
    const { blob } = await git.readBlob({ fs, dir, oid, filepath });
    files.set(filepath, new TextDecoder().decode(blob));
  }

  return files;
}

/**
 * List the distinct authors of commits in `base..tip` that touched a path.
 * The newest commit for each author wins and results are newest first.
 * @param fs - Repository filesystem.
 * @param dir - Repository directory path.
 * @param opts - Base, tip and path.
 * @returns Distinct authors with the timestamp of their newest matching commit.
 */
export async function listPathAuthors(
  fs: FsClient,
  dir: string,
  opts: ListPathAuthorsOptions,
): Promise<PathAuthor[]> {
  const baseHistory = await git.log({ fs, dir, ref: opts.base, force: true });
  const excluded = new Set(baseHistory.map((entry) => entry.oid));

  const history = await git.log({
    fs,
    dir,
    ref: opts.tip,
    filepath: opts.path,
    force: true,
  });

  const authors: PathAuthor[] = [];
  const seen = new Set<string>();

  for (const entry of history) {
    if (excluded.has(entry.oid) || seen.has(entry.commit.author.name)) {
      continue;
    }
    seen.add(entry.commit.author.name);
    authors.push({
      name: entry.commit.author.name,
      timestamp: entry.commit.author.timestamp,
    });
  }

  return authors;
}
