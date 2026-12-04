import { useMemo, useState } from 'react';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { FileTree } from './FileTree';

/** Props for {@link ScopedFileTree}. */
export interface ScopedFileTreeProps {
  /** Every repo-relative file path in the project workspace. */
  paths: string[];
  /** Workspace used to classify file content (binary detection). */
  workspace: WorkspaceAdapter;
  /** Path of the active file or directory; highlighted in the tree. */
  activePath: string | null;
  /** Open a path: files open the editor, folders open the manuscript view. */
  onOpen: (path: string) => void;
  /** Active manuscript id, or null when no manuscript is active. */
  manuscriptId: string | null;
}

/** Toggle label that reveals the whole repository tree. */
const SHOW_ALL_LABEL = 'Show all files';

/** Toggle label that returns the tree to the active manuscript folder. */
const HIDE_OTHER_LABEL = 'Hide other files';

/**
 * File tree scoped to the active manuscript folder, with an underlined text
 * toggle that reveals the whole repository tree and relabels itself to offer
 * the way back. Node paths stay repo-relative. Without an active manuscript
 * the full tree renders and no toggle appears. Showing the repository tree
 * reveals the active path, so its folder chain is already open.
 *
 * @param props - See {@link ScopedFileTreeProps}.
 */
export function ScopedFileTree({
  paths,
  workspace,
  activePath,
  onOpen,
  manuscriptId,
}: ScopedFileTreeProps) {
  const [showAll, setShowAll] = useState(false);
  const rootPath = manuscriptId ? `manuscripts/${manuscriptId}` : undefined;
  const scopedPaths = useMemo(
    () => (rootPath ? paths.filter((path) => path.startsWith(`${rootPath}/`)) : paths),
    [paths, rootPath],
  );
  const scoped = Boolean(rootPath) && !showAll;

  return (
    <div className="flex flex-col">
      {rootPath && (
        <button
          type="button"
          aria-pressed={showAll}
          onClick={() => setShowAll((prev) => !prev)}
          className="mb-1 text-left text-xs text-muted underline underline-offset-2 hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500"
        >
          {showAll ? HIDE_OTHER_LABEL : SHOW_ALL_LABEL}
        </button>
      )}
      <FileTree
        paths={scoped ? scopedPaths : paths}
        workspace={workspace}
        activePath={activePath}
        onOpen={onOpen}
        rootPath={scoped ? rootPath : undefined}
        revealPath={showAll ? activePath : null}
      />
    </div>
  );
}
