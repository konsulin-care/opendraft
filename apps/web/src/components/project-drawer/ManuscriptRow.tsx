import { useState } from 'react';
import { FileText, SquarePen, Trash2 } from 'lucide-react';
import { ManuscriptRenameField } from './ManuscriptRenameField';
import type { ManuscriptListEntry } from '../../project/manuscript-list';

/** Props for {@link ManuscriptRow}. */
export interface ManuscriptRowProps {
  /** The registered manuscript this row represents. */
  entry: ManuscriptListEntry;
  /** Whether this row is the active manuscript. */
  active: boolean;
  /** Open the manuscript with the given id. */
  onSelect: (id: string) => void;
  /** Rename the manuscript; resolves when the rename completed and rejects on failure. */
  onRename: (id: string, name: string) => Promise<void>;
  /** Request deletion of the manuscript. */
  onDelete: (entry: ManuscriptListEntry) => void;
}

const ACTION_BUTTON =
  'inline-flex h-6 w-6 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500';

const ACTION_BUTTON_DISABLED =
  'inline-flex h-6 w-6 cursor-not-allowed items-center justify-center rounded-md text-muted';

const ACTIONS =
  'flex shrink-0 items-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100';

/**
 * Title and id stack for a manuscript row.
 *
 * The id subtitle only renders when it differs from the title.
 *
 * @param props - The manuscript entry to label.
 */
export function RowLabel({ entry }: { entry: ManuscriptListEntry }) {
  return (
    <>
      <FileText className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{entry.title}</span>
        {entry.id !== entry.title ? (
          <span className="block truncate text-xs text-muted">{entry.id}</span>
        ) : null}
      </span>
    </>
  );
}

/** Props for {@link RowActions}. */
interface RowActionsProps {
  /** The manuscript the actions act on. */
  entry: ManuscriptListEntry;
  /** Start inline renaming. */
  onStartRename: () => void;
  /** Request deletion of the manuscript. */
  onDelete: (entry: ManuscriptListEntry) => void;
}

/**
 * Trailing rename and delete buttons, revealed on hover or focus.
 *
 * Delete is disabled with an explanatory tooltip for published manuscripts.
 *
 * @param props - See {@link RowActionsProps}.
 */
function RowActions({ entry, onStartRename, onDelete }: RowActionsProps) {
  return (
    <div className={ACTIONS}>
      <button
        type="button"
        aria-label={`Rename ${entry.title}`}
        onClick={onStartRename}
        className={ACTION_BUTTON}
      >
        <SquarePen className="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={`Delete ${entry.title}`}
        aria-disabled={entry.published ? true : undefined}
        title={entry.published ? 'Published manuscripts cannot be deleted' : undefined}
        onClick={() => {
          if (entry.published) return;
          onDelete(entry);
        }}
        className={entry.published ? ACTION_BUTTON_DISABLED : ACTION_BUTTON}
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Registered manuscript row for the project drawer.
 *
 * Shows a title button that opens the manuscript and two trailing icon
 * buttons for rename and delete. Rename mode replaces the whole row with an
 * inline {@link ManuscriptRenameField}.
 *
 * @param props - See {@link ManuscriptRowProps}.
 */
export function ManuscriptRow({
  entry,
  active,
  onSelect,
  onRename,
  onDelete,
}: ManuscriptRowProps) {
  const [renaming, setRenaming] = useState(false);

  if (renaming) {
    return (
      <div className="px-1 py-1">
        <ManuscriptRenameField
          value={entry.title}
          onRename={(name) => onRename(entry.id, name)}
          onDone={() => setRenaming(false)}
        />
      </div>
    );
  }

  return (
    <div
      className={`group flex items-center gap-1 rounded-md pr-1 ${
        active ? 'bg-secondary font-medium' : 'hover:bg-hover'
      }`}
    >
      <button
        type="button"
        aria-label={entry.title}
        aria-current={active ? 'page' : undefined}
        onClick={() => onSelect(entry.id)}
        onDoubleClick={() => setRenaming(true)}
        className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm"
      >
        <RowLabel entry={entry} />
      </button>
      <RowActions entry={entry} onStartRename={() => setRenaming(true)} onDelete={onDelete} />
    </div>
  );
}
