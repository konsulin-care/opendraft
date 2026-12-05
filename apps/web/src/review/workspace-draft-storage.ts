/**
 * Draft storage backed by a workspace file.
 *
 * Local projects keep the mutable review draft in
 * `<manuscriptDir>/_review/.draft.json`. The file is never committed: the
 * suggestion scope excludes it. The key of the storage API is ignored because
 * the location already identifies the manuscript.
 */

import type { WorkspaceAdapter } from '@opendraft/workspace';

import type { DraftStorage } from './draft-store';

/** Review directory inside a manuscript. */
const REVIEW_DIR = '_review';

/** File name of the local draft JSON. */
const DRAFT_FILE = '.draft.json';

/**
 * Build the workspace-relative path of a manuscript's draft file.
 *
 * @param manuscriptDir - Manuscript directory, with or without trailing slashes.
 * @returns Path to the local draft JSON.
 */
function draftPath(manuscriptDir: string): string {
  const base = manuscriptDir.replace(/\/+$/, '');
  return `${base}/${REVIEW_DIR}/${DRAFT_FILE}`;
}

/**
 * Create a {@link DraftStorage} that persists one manuscript's draft in the
 * workspace at `<manuscriptDir>/_review/.draft.json`.
 *
 * @param workspace - Workspace adapter used for file I/O.
 * @param manuscriptDir - Manuscript directory that owns the draft.
 * @returns Storage whose key argument is ignored.
 */
export function createWorkspaceDraftStorage(
  workspace: WorkspaceAdapter,
  manuscriptDir: string,
): DraftStorage {
  const path = draftPath(manuscriptDir);

  return {
    async get(): Promise<string | null> {
      return workspace.readFile(path);
    },
    async set(_key: string, value: string): Promise<void> {
      await workspace.writeFile(path, value);
    },
    async delete(_key: string): Promise<void> {
      await workspace.deleteFile(path);
    },
  };
}
