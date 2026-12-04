import { useMemo } from 'react';
import { discoverProject, registerManuscript, removeManuscript } from '@opendraft/manuscript';
import type { ProjectRecord, ProjectRegistry, WorkspaceAdapter } from '@opendraft/workspace';
import { renameManuscript } from '../../project/rename-manuscript';

/** Window event announcing a workspace mutation so the shell re-lists files. */
const FILES_CHANGED_EVENT = 'opendraft:files-changed';

/** Registry slice the manuscript actions need for display-name bookkeeping. */
export type ManuscriptRegistry = Pick<
  ProjectRegistry,
  'moveManuscriptKey' | 'setManuscriptDisplayName'
>;

/** Dependencies accepted by {@link createManuscriptActions}. */
export interface ManuscriptActionOptions {
  /** Workspace holding the project's files. */
  workspace: WorkspaceAdapter;
  /** Registry holding the project record and manuscript display names. */
  registry: ManuscriptRegistry;
  /** Active project record, or null when no project is open. */
  record: ProjectRecord | null;
  /** Path of the active file or directory, or null. */
  activePath: string | null;
  /** Opens a repo-relative path in the shell. */
  openFile: (path: string) => void | Promise<void>;
  /** Refreshes the app view after a workspace mutation. */
  refresh: () => void | Promise<void>;
}

/** Actions the manuscript list uses to rename, remove and register entries. */
export interface ManuscriptActions {
  /** Rename a manuscript and reopen the active file when it moved. */
  rename: (id: string, name: string) => Promise<void>;
  /** Remove a manuscript and fall back when the active file was inside it. */
  remove: (id: string) => Promise<void>;
  /** Register an unlisted folder in `opendraft.yml`. */
  register: (id: string) => Promise<void>;
}

/**
 * Whether a repo-relative path lives inside `manuscripts/<id>/` (or is the
 * manuscript folder itself).
 *
 * @param activePath - Path of the active file or directory, or null.
 * @param id - Manuscript directory name.
 * @returns True when the path belongs to that manuscript.
 */
function isInsideManuscript(activePath: string | null, id: string): boolean {
  if (activePath === null) return false;
  const dir = `manuscripts/${id}`;
  return activePath === dir || activePath.startsWith(`${dir}/`);
}

/**
 * Rewrite an active path from one manuscript folder to another.
 *
 * @param activePath - Path of the active file or directory, or null.
 * @param from - Current manuscript directory name.
 * @param to - New manuscript directory name.
 * @returns The remapped path, or null when the path was outside the folder.
 */
function remapPath(activePath: string | null, from: string, to: string): string | null {
  const prefix = `manuscripts/${from}/`;
  if (activePath === null || !activePath.startsWith(prefix)) return null;
  return `manuscripts/${to}/${activePath.slice(prefix.length)}`;
}

/**
 * Announce a workspace mutation so the shell re-lists every path.
 */
function announceFilesChanged(): void {
  window.dispatchEvent(new CustomEvent(FILES_CHANGED_EVENT));
}

/**
 * Build the rename, remove and register handlers for the manuscript list.
 *
 * Every action announces `opendraft:files-changed` and refreshes the view.
 * Rename reopens the active file under its new folder; remove falls back to
 * the first remaining manuscript (or the `manuscripts` folder) when the
 * active path lived inside the removed folder.
 *
 * @param options - Workspace, registry, project record and shell wiring.
 * @returns The three manuscript actions.
 */
export function createManuscriptActions(
  options: ManuscriptActionOptions,
): ManuscriptActions {
  const { workspace, registry, record, activePath, openFile, refresh } = options;

  const rename = async (id: string, name: string): Promise<void> => {
    if (!record) return;
    const result = await renameManuscript(
      { workspace, registry: registry as ProjectRegistry, record },
      id,
      name,
    );
    if (!result.ok) throw new Error(result.error);
    const moved = remapPath(activePath, id, result.dirName);
    if (moved !== null) await openFile(moved);
    announceFilesChanged();
    await refresh();
  };

  const remove = async (id: string): Promise<void> => {
    await removeManuscript(workspace, id);
    const wasActive = isInsideManuscript(activePath, id);
    const fallback = wasActive ? await firstRemainingManuscript(workspace) : null;
    announceFilesChanged();
    if (wasActive) {
      await openFile(fallback === null ? 'manuscripts' : `manuscripts/${fallback}`);
    }
    await refresh();
  };

  const register = async (id: string): Promise<void> => {
    await registerManuscript(workspace, id);
    announceFilesChanged();
    await refresh();
  };

  return { rename, remove, register };
}

/**
 * Read the first remaining manuscript id after a removal.
 *
 * @param workspace - Workspace holding `opendraft.yml`.
 * @returns The first listed manuscript id, or null when none remain.
 */
async function firstRemainingManuscript(
  workspace: WorkspaceAdapter,
): Promise<string | null> {
  const discovery = await discoverProject(workspace);
  return discovery.listed[0] ?? null;
}

/**
 * React hook wrapping {@link createManuscriptActions}, memoised on its inputs.
 *
 * @param options - Workspace, registry, project record and shell wiring.
 * @returns The three manuscript actions.
 */
export function useManuscriptActions(
  options: ManuscriptActionOptions,
): ManuscriptActions {
  const { workspace, registry, record, activePath, openFile, refresh } = options;
  return useMemo(
    () => createManuscriptActions({
      workspace, registry, record, activePath, openFile, refresh,
    }),
    [workspace, registry, record, activePath, openFile, refresh],
  );
}
