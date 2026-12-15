/**
 * Conflict session storage backed by a workspace file.
 *
 * The pending merge and its decisions live in
 * `.opendraft/conflict-session.draft.json`. The file sits outside the
 * suggestion scope and is never committed. The storage key is ignored because
 * the location already identifies the project.
 */

import type { WorkspaceAdapter } from '@opendraft/workspace';

import type { ConflictStorage } from './session-store';

/** Workspace-relative path of the conflict session JSON. */
export const CONFLICT_SESSION_PATH = '.opendraft/conflict-session.draft.json';

/**
 * Create a {@link ConflictStorage} that persists the conflict document in the
 * workspace at {@link CONFLICT_SESSION_PATH}.
 *
 * @param workspace Workspace adapter used for file I/O.
 * @returns Storage whose key argument is ignored.
 */
export function createWorkspaceConflictStorage(
  workspace: WorkspaceAdapter,
): ConflictStorage {
  return {
    async get(): Promise<string | null> {
      return workspace.readFile(CONFLICT_SESSION_PATH);
    },
    async set(_key: string, value: string): Promise<void> {
      await workspace.writeFile(CONFLICT_SESSION_PATH, value);
    },
    async delete(_key: string): Promise<void> {
      await workspace.deleteFile(CONFLICT_SESSION_PATH);
    },
  };
}
