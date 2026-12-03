import { Plus } from 'lucide-react';
import type { ManuscriptListEntry } from '../../project/manuscript-list';
import { ManuscriptRow, RowLabel } from './ManuscriptRow';

/** Props for {@link ManuscriptList}. */
export interface ManuscriptListProps {
  /** Entries to list: registered manuscripts first, then unregistered folders. */
  entries: ManuscriptListEntry[];
  /** Id of the active manuscript, highlighted with `aria-current="page"`. */
  activeId: string | null;
  /** Open the manuscript with the given id. */
  onSelect: (id: string) => void;
  /** Open the new-manuscript flow. */
  onNew: () => void;
  /** Register the folder with the given id in `opendraft.yml`. */
  onRegister: (id: string) => void;
  /** Rename the manuscript; resolves when the rename completed and rejects on failure. */
  onRename: (id: string, name: string) => Promise<void>;
  /** Request deletion of the manuscript. */
  onDelete: (entry: ManuscriptListEntry) => void;
}

/**
 * Row for a folder under `manuscripts/` that is missing from the config.
 *
 * @param props - The entry, the select handler and the register handler.
 */
function UnregisteredRow({
  entry,
  active,
  onSelect,
  onRegister,
}: {
  entry: ManuscriptListEntry;
  active: boolean;
  onSelect: (id: string) => void;
  onRegister: (id: string) => void;
}) {
  return (
    <div
      className={`flex items-center gap-1 rounded-md px-2 py-1.5 ${
        active ? 'bg-secondary font-medium' : 'hover:bg-hover'
      }`}
    >
      <button
        type="button"
        aria-label={entry.title}
        aria-current={active ? 'page' : undefined}
        onClick={() => onSelect(entry.id)}
        className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm"
      >
        <RowLabel entry={entry} />
      </button>
      <span className="shrink-0 rounded bg-amber-100 px-1.5 text-xs text-amber-800">
        Not registered
      </span>
      <button
        type="button"
        onClick={() => onRegister(entry.id)}
        className="min-h-6 shrink-0 rounded-md px-1.5 text-xs text-muted hover:bg-secondary hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500"
      >
        Register
      </button>
    </div>
  );
}

/**
 * Manuscript list for the project drawer: one row per entry (active row
 * marked `aria-current="page"`), a "Not registered" badge plus Register
 * action for unregistered folders, and a full-width dashed "New manuscript"
 * button at the bottom.
 *
 * @param props - See {@link ManuscriptListProps}.
 */
export function ManuscriptList({
  entries,
  activeId,
  onSelect,
  onNew,
  onRegister,
  onRename,
  onDelete,
}: ManuscriptListProps) {
  return (
    <div className="flex flex-col gap-0.5">
      <ul className="flex flex-col">
        {entries.map((entry) => (
          <li key={entry.id}>
            {entry.registered ? (
              <ManuscriptRow
                entry={entry}
                active={entry.id === activeId}
                onSelect={onSelect}
                onRename={onRename}
                onDelete={onDelete}
              />
            ) : (
              <UnregisteredRow
                entry={entry}
                active={entry.id === activeId}
                onSelect={onSelect}
                onRegister={onRegister}
              />
            )}
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onNew}
        className="mt-1 w-full flex items-center justify-center gap-2 rounded-md border border-dashed border-outline px-3 py-2 text-sm text-muted hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        New manuscript
      </button>
    </div>
  );
}
