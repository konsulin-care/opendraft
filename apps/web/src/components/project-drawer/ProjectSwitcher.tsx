import { useState } from 'react';
import type { ProjectRecord } from '@opendraft/workspace';
import { NewProjectDialog } from './NewProjectDialog';
import { useProjectDrawer } from './ProjectDrawer';
import { SwitcherDropdown } from './project-switcher-panels';
import { DeleteProjectDialog } from './DeleteProjectDialog';
import { ProjectRow } from './ProjectRow';

/** Props for {@link ProjectSwitcher}. */
export interface ProjectSwitcherProps {
  /** Projects to offer; re-sorted by most recently opened before display. */
  projects: ProjectRecord[];
  /** The active project, whose name labels the switcher button. */
  active: ProjectRecord | null;
  /** Make the given project active. */
  switchTo: (id: string) => void;
  /** Register and scaffold a new project. */
  create: (name: string, manuscriptId: string) => void;
  /** Rename the active project; falls back to the drawer context when omitted. */
  onRenameProject?: (name: string) => void | Promise<void>;
  /** Remove the project with the given id. */
  onDeleteProject?: (id: string) => void;
}

/** Sort projects by most recently opened, first. */
function byRecentFirst(projects: ProjectRecord[]): ProjectRecord[] {
  return [...projects].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
}

/** State and handlers behind {@link ProjectSwitcher}. */
interface SwitcherState {
  /** Whether the dropdown is open. */
  open: boolean;
  /** Whether the new-project dialog is open. */
  creating: boolean;
  /** Whether the delete-project dialog is open. */
  deleting: boolean;
  /** Toggle the dropdown. */
  toggle: () => void;
  /** Choose a project from the dropdown and close it. */
  choose: (id: string) => void;
  /** Open or close the new-project dialog. */
  setCreating: (creating: boolean) => void;
  /** Close the dropdown and open the delete-project dialog. */
  startDeleting: () => void;
  /** Close the delete-project dialog. */
  setDeleting: (deleting: boolean) => void;
}

/**
 * Dropdown and dialog state for the project switcher, wiring the
 * callbacks to the registry actions passed in. Deletion lives in the
 * switcher rather than the dropdown so its dialog survives the dropdown
 * closing.
 *
 * @param active - The active project, or null when none.
 * @param switchTo - Make the given project active.
 * @returns See {@link SwitcherState}.
 */
function useSwitcherState(
  active: ProjectRecord | null,
  switchTo: (id: string) => void,
): SwitcherState {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);

  /** Choose a project from the dropdown and close it. */
  const choose = (id: string) => {
    switchTo(id);
    setOpen(false);
  };

  /** Close the dropdown and open the delete-project dialog. */
  const startDeleting = () => {
    setOpen(false);
    setDeleting(true);
  };

  return {
    open,
    creating,
    deleting,
    toggle: () => setOpen((o) => !o),
    choose,
    setCreating,
    startDeleting,
    setDeleting,
  };
}

/**
 * Project switcher for the drawer header: a dropdown of recently opened
 * projects with a full-width "New project" action opening
 * {@link NewProjectDialog}.
 *
 * @param props - See {@link ProjectSwitcherProps}.
 */
export function ProjectSwitcher({
  projects,
  active,
  switchTo,
  create,
  onRenameProject,
  onDeleteProject,
}: ProjectSwitcherProps) {
  const state = useSwitcherState(active, switchTo);
  const drawer = useProjectDrawer();
  const rename = onRenameProject ?? drawer.onRenameProject;

  return (
    <div className="relative min-w-0 flex-1">
      <ProjectRow
        name={active?.name ?? 'Project'}
        open={state.open}
        onToggle={state.toggle}
        onRename={(name) => rename?.(name)}
      />
      {state.open && (
        <SwitcherDropdown
          projects={byRecentFirst(projects)}
          active={active}
          onSelect={state.choose}
          onNew={() => state.setCreating(true)}
          onRenameProject={rename}
          onDeleteProject={onDeleteProject ? state.startDeleting : undefined}
        />
      )}
      {state.creating && (
        <NewProjectDialog onCreate={create} onClose={() => state.setCreating(false)} />
      )}
      {state.deleting && active && (
        <DeleteProjectDialog
          project={{ id: active.id, name: active.name }}
          onConfirm={(id) => {
            onDeleteProject?.(id);
            state.setDeleting(false);
          }}
          onCancel={() => state.setDeleting(false)}
        />
      )}
    </div>
  );
}
