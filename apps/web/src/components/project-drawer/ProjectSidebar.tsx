import { useCallback, useEffect, useState } from 'react';
import type { ProjectRecord, WorkspaceAdapter } from '@opendraft/workspace';
import type { ManuscriptListEntry } from '../../project/manuscript-list';
import { loadManuscriptList } from '../../project/manuscript-list';
import { createManuscriptFromTitle } from '../../project/create-manuscript';
import { projectRegistry } from '../../hooks/useProjects';
import { DeleteManuscriptDialog } from './DeleteManuscriptDialog';
import { ManuscriptList } from './ManuscriptList';
import { ManuscriptRowMenu } from './ManuscriptRowMenu';
import { ScopedFileTree } from './ScopedFileTree';
import { SidebarTabs } from './SidebarTabs';
import { NewManuscriptDialog } from './NewManuscriptDialog';
import { useProjectDrawer } from './ProjectDrawer';
import type { ManuscriptRegistry } from './use-manuscript-actions';
import { useManuscriptActions } from './use-manuscript-actions';

/** Window event announcing a workspace mutation so the shell re-lists files. */
const FILES_CHANGED_EVENT = 'opendraft:files-changed';

/** Props for {@link ProjectSidebar}. */
export interface ProjectSidebarProps {
  /** Every repo-relative file path in the project workspace. */
  paths: string[];
  /** Workspace holding the project's files. */
  workspace: WorkspaceAdapter;
  /** Path of the active file or directory, or null. */
  activePath: string | null;
  /** Active project record, supplying the manuscript display names. */
  active: ProjectRecord | null;
  /** Open a path: files open the editor, folders open the manuscript view. */
  onOpen: (path: string) => void | Promise<void>;
  /** Registry used for display-name bookkeeping; defaults to the app registry. */
  registry?: ManuscriptRegistry;
}

/**
 * Derive the active manuscript id from a repo-relative path.
 *
 * A path under `manuscripts/<id>/...` or exactly `manuscripts/<id>` names a
 * manuscript; any other path yields null.
 *
 * @param activePath - Path of the active file or directory, or null.
 * @returns The manuscript id, or null when the path is not a manuscript.
 */
function manuscriptIdFromPath(activePath: string | null): string | null {
  if (activePath === null) return null;
  const segments = activePath.split('/');
  if (segments[0] !== 'manuscripts' || !segments[1]) return null;
  return segments[1];
}

/**
 * Notify the shell that the workspace changed so it re-lists every path.
 */
function announceFilesChanged(): void {
  window.dispatchEvent(new CustomEvent(FILES_CHANGED_EVENT));
}

/**
 * Load the manuscript entries for the drawer and expose the create action
 * plus a refresh that re-reads the listing after a workspace mutation.
 *
 * @param workspace - Workspace holding the project files.
 * @param active - Active project record, supplying display names.
 * @param paths - Every repo-relative path; a change re-reads the listing.
 * @param selectManuscript - Opens a manuscript overview and closes the drawer.
 * @returns The list entries, the create action and the refresh callback.
 */
function useSidebarManuscripts(
  workspace: WorkspaceAdapter,
  active: ProjectRecord | null,
  paths: string[],
  selectManuscript: (id: string) => void,
) {
  const [entries, setEntries] = useState<ManuscriptListEntry[]>([]);
  const [version, setVersion] = useState(0);
  const names = active?.manuscriptNames;

  useEffect(() => {
    let cancelled = false;
    loadManuscriptList(workspace, names ?? {}).then(
      (list) => { if (!cancelled) setEntries(list.entries); },
      (err: unknown) => console.error('manuscript list failed:', err),
    );
    return () => { cancelled = true; };
  }, [workspace, paths, names, version]);

  const refresh = useCallback(() => {
    announceFilesChanged();
    setVersion((prev) => prev + 1);
  }, []);

  const create = useCallback(
    async (title: string): Promise<void> => {
      if (!active) return;
      const id = await createManuscriptFromTitle(
        { workspace, registry: projectRegistry, projectId: active.id },
        title,
      );
      refresh();
      await selectManuscript(id);
    },
    [active, workspace, refresh, selectManuscript],
  );

  return { entries, create, refresh };
}

/** Options accepted by {@link useProjectSidebar}. */
interface SidebarStateOptions {
  /** Workspace holding the project files. */
  workspace: WorkspaceAdapter;
  /** Active project record, supplying display names. */
  active: ProjectRecord | null;
  /** Path of the active file or directory, or null. */
  activePath: string | null;
  /** Every repo-relative path; a change re-reads the listing. */
  paths: string[];
  /** Opens a path in the shell. */
  onOpen: (path: string) => void | Promise<void>;
  /** Registry used for rename bookkeeping. */
  registry: ManuscriptRegistry;
}

/**
 * Wire the sidebar state: the active manuscript, list entries, the create,
 * register and select actions, and the new-manuscript dialog flag.
 *
 * @param options - The workspace, project, active path, paths and opener.
 * @returns The sidebar state and actions.
 */
function useProjectSidebar({
  workspace,
  active,
  activePath,
  paths,
  onOpen,
  registry,
}: SidebarStateOptions) {
  const { onFileSelected } = useProjectDrawer();
  const [creating, setCreating] = useState(false);
  const activeId = manuscriptIdFromPath(activePath);
  const selectManuscript = useCallback(
    (id: string) => {
      void onOpen(`manuscripts/${id}`);
      onFileSelected();
    },
    [onOpen, onFileSelected],
  );
  const { entries, create, refresh } = useSidebarManuscripts(
    workspace, active, paths, selectManuscript,
  );
  const { rename, remove, register } = useManuscriptActions({
    workspace,
    registry,
    record: active,
    activePath,
    openFile: onOpen,
    refresh,
  });
  return {
    entries, create, rename, remove, register,
    selectManuscript, activeId, creating, setCreating,
  };
}

/**
 * Render the kebab menu for a manuscript row.
 *
 * @param entry - The manuscript list entry the menu belongs to.
 * @param rename - Renames a manuscript in place.
 * @param onDelete - Opens the delete confirmation for the entry.
 * @returns The row menu element.
 */
function renderRowMenu(
  entry: ManuscriptListEntry,
  rename: (id: string, name: string) => Promise<void>,
  onDelete: (entry: ManuscriptListEntry) => void,
) {
  return (
    <ManuscriptRowMenu
      entry={entry}
      onRename={rename}
      onDelete={() => onDelete(entry)}
    />
  );
}

/** Props for {@link SidebarOverlays}. */
interface SidebarOverlaysProps {
  /** Whether the new-manuscript dialog is open. */
  creating: boolean;
  /** Creates a manuscript from a title. */
  create: (title: string) => Promise<void>;
  /** Closes the new-manuscript dialog. */
  closeCreate: () => void;
  /** Manuscript awaiting delete confirmation, or null. */
  deleting: ManuscriptListEntry | null;
  /** Removes a manuscript by id. */
  remove: (id: string) => Promise<void>;
  /** Closes the delete dialog. */
  closeDelete: () => void;
}

/**
 * The new-manuscript and delete-confirmation dialogs, rendered when open.
 *
 * @param props - See {@link SidebarOverlaysProps}.
 */
function SidebarOverlays({
  creating,
  create,
  closeCreate,
  deleting,
  remove,
  closeDelete,
}: SidebarOverlaysProps) {
  return (
    <>
      {creating && (
        <NewManuscriptDialog onCreate={create} onClose={closeCreate} />
      )}
      {deleting && (
        <DeleteManuscriptDialog
          manuscript={{ id: deleting.id, title: deleting.title }}
          onConfirm={async (id) => {
            await remove(id);
            closeDelete();
          }}
          onCancel={closeDelete}
        />
      )}
    </>
  );
}

/**
 * Project drawer body: a segmented control switching between the manuscript
 * list and the file tree.
 *
 * The manuscript list is read from `opendraft.yml` and re-read whenever the
 * workspace paths change; the active manuscript derives from `activePath`.
 * Selecting a manuscript opens its overview, and the Files tab scopes the
 * tree to the active manuscript with a toggle for the whole repository. The
 * "New manuscript" flow creates the folder and config entry, refreshes the
 * listing and opens the new manuscript.
 *
 * @param props - See {@link ProjectSidebarProps}.
 */
export function ProjectSidebar({
  paths,
  workspace,
  activePath,
  active,
  onOpen,
  registry = projectRegistry,
}: ProjectSidebarProps) {
  const {
    entries, create, rename, remove, register,
    selectManuscript, activeId, creating, setCreating,
  } = useProjectSidebar({ workspace, active, activePath, paths, onOpen, registry });
  const [deleting, setDeleting] = useState<ManuscriptListEntry | null>(null);

  return (
    <>
      <SidebarTabs
        manuscripts={
          <ManuscriptList
            entries={entries}
            activeId={activeId}
            onSelect={selectManuscript}
            onNew={() => setCreating(true)}
            onRegister={(id) => void register(id)}
            rowMenu={(entry) => renderRowMenu(entry, rename, setDeleting)}
          />
        }
        files={
          <ScopedFileTree
            paths={paths}
            workspace={workspace}
            activePath={activePath}
            onOpen={onOpen}
            manuscriptId={activeId}
          />
        }
      />
      <SidebarOverlays
        creating={creating}
        create={create}
        closeCreate={() => setCreating(false)}
        deleting={deleting}
        remove={remove}
        closeDelete={() => setDeleting(null)}
      />
    </>
  );
}
