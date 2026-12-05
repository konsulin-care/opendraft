/**
 * Read-only workspace overlay for default-branch review sessions.
 *
 * A proposal head carries reviewed text while its threads stay on the default
 * branch, so the reader sees a head snapshot overlaid with the `_review/*.yml`
 * files of `main`. Head files always win; the overlay only fills paths the
 * head does not have. Writes are refused because the overlay is a view.
 */

import type { WorkspaceAdapter } from '@opendraft/workspace';

import type { DefaultBranchSessions } from './main-sessions';

/** Session files accepted by the overlay, keyed by repository-relative path. */
export type OverlaySessionFiles = ReadonlyMap<string, string> | DefaultBranchSessions;

/** Raised when a caller tries to mutate the read-only overlay. */
export class ReadOnlyOverlayError extends Error {
  /**
   * @param operation - Rejected mutating operation.
   * @param path - Path the caller tried to change.
   */
  constructor(operation: string, path: string) {
    super(`Review session overlay is read-only: cannot ${operation} ${path}`);
    this.name = 'ReadOnlyOverlayError';
  }
}

/**
 * Check whether the argument is a bare file map rather than a session result.
 *
 * @param files - Session file map or default-branch session result.
 * @returns `true` when `files` is a `Map` of path to content.
 */
function isSessionMap(files: OverlaySessionFiles): files is ReadonlyMap<string, string> {
  return files instanceof Map;
}

/**
 * Unwrap a plain map or the result of `loadDefaultBranchSessions`.
 *
 * @param files - Session file map or default-branch session result.
 * @returns The file contents keyed by path.
 */
function sessionMap(files: OverlaySessionFiles): ReadonlyMap<string, string> {
  return isSessionMap(files) ? files : files.files;
}

/**
 * Overlay default-branch review session files on a workspace adapter.
 *
 * `readFile` returns the head content when the path exists on both, otherwise
 * falls back to the session file. `listAll` lists the head files plus the
 * session paths, sorted and deduplicated. `writeFile` and `deleteFile` throw
 * {@link ReadOnlyOverlayError}; every other method delegates to the workspace.
 *
 * @param workspace - Head workspace adapter.
 * @param files - Default-branch session files from `loadDefaultBranchSessions`.
 * @returns A read-only adapter exposing the merged view.
 */
export function overlaySessions(
  workspace: WorkspaceAdapter,
  files: OverlaySessionFiles,
): WorkspaceAdapter {
  const overlay = sessionMap(files);

  return {
    async readFile(path: string): Promise<string | null> {
      const head = await workspace.readFile(path);
      if (head !== null) {
        return head;
      }
      return overlay.get(path) ?? null;
    },
    async writeFile(path: string): Promise<void> {
      throw new ReadOnlyOverlayError('write', path);
    },
    async deleteFile(path: string): Promise<void> {
      throw new ReadOnlyOverlayError('delete', path);
    },
    async listFiles(dir: string): Promise<string[]> {
      return workspace.listFiles(dir);
    },
    async listAll(): Promise<string[]> {
      const paths = new Set(await workspace.listAll());
      for (const path of overlay.keys()) {
        paths.add(path);
      }
      return [...paths].sort();
    },
  };
}
