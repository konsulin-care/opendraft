/**
 * Load the review sessions that live on the default branch.
 *
 * A proposal stores its threads on `main` while the reviewed text comes from
 * the proposal head, so the reader needs the `_review` session files of the
 * default branch in addition to the files of the head snapshot. Only
 * `manuscripts/<id>/_review/*.yml` blobs are returned; every other file of the
 * branch is ignored.
 */

import { loadPublicSnapshot } from '../reader/github-public';

/**
 * Match a session file path: `manuscripts/<id>/_review/<name>.yml`.
 *
 * The manuscript id and the file name must each be a single path segment.
 */
const REVIEW_SESSION_RE = /^manuscripts\/[^/]+\/_review\/[^/]+\.yml$/;

/** Repository location and plumbing needed to read the default branch. */
export interface DefaultBranchSessionsDeps {
  /** Repository owner login. */
  owner: string;
  /** Repository name. */
  repo: string;
  /** Ref to read; defaults to `HEAD`, which resolves to the default branch. */
  ref?: string;
  /** Fetch implementation; injectable for tests. */
  fetchFn?: typeof fetch;
  /** Snapshot loader override; defaults to `loadPublicSnapshot`. */
  loadSnapshot?: typeof loadPublicSnapshot;
}

/** Review session files read from the default branch. */
export interface DefaultBranchSessions {
  /** Commit sha the session files were read at. */
  sha: string;
  /** Session file contents keyed by repository-relative path. */
  files: Map<string, string>;
}

/**
 * Check whether a repository path is a YAML review session file.
 *
 * @param path - Repository-relative path.
 * @returns `true` for `manuscripts/<id>/_review/<name>.yml` paths.
 */
export function isReviewSessionPath(path: string): boolean {
  return REVIEW_SESSION_RE.test(path);
}

/**
 * Load the review session files of the default branch.
 *
 * Reads the branch snapshot through {@link loadPublicSnapshot} and keeps only
 * the `manuscripts/<id>/_review/*.yml` blobs, so threads recorded on `main`
 * can be folded with the text of a proposal head.
 *
 * @param deps - Repository location, optional ref and injectable plumbing.
 * @returns The snapshot sha and the session file contents keyed by path.
 */
export async function loadDefaultBranchSessions(
  deps: DefaultBranchSessionsDeps,
): Promise<DefaultBranchSessions> {
  const loadSnapshot = deps.loadSnapshot ?? loadPublicSnapshot;
  const snapshot = await loadSnapshot(
    deps.owner,
    deps.repo,
    deps.ref ?? 'HEAD',
    deps.fetchFn ?? fetch,
  );

  const files = new Map<string, string>();
  for (const [path, content] of snapshot.files) {
    if (isReviewSessionPath(path)) {
      files.set(path, content);
    }
  }
  return { sha: snapshot.sha, files };
}
