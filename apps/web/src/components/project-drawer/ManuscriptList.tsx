import type { ReactNode } from 'react';
import { FileText, Plus } from 'lucide-react';
import type { ManuscriptListEntry } from '../../project/manuscript-list';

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
  /** Optional per-row menu rendered inside registered rows. */
  rowMenu?: (entry: ManuscriptListEntry) => ReactNode;
}

/** Icon button that opens the new-manuscript flow from the section heading. */
const HEADING_BUTTON =
  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500';

/** Title and id stack shared by registered and unregistered rows. */
function RowLabel({ entry }: { entry: ManuscriptListEntry }) {
  return (
    <>
      <FileText className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{entry.title}</span>
        <span className="block truncate text-xs text-muted">{entry.id}</span>
      </span>
    </>
  );
}

/**
 * Row for a manuscript with an entry in `opendraft.yml`.
 *
 * @param props - The entry, whether it is active, and the row handlers.
 */
function RegisteredRow({
  entry,
  active,
  onSelect,
  rowMenu,
}: {
  entry: ManuscriptListEntry;
  active: boolean;
  onSelect: (id: string) => void;
  rowMenu?: (entry: ManuscriptListEntry) => ReactNode;
}) {
  return (
    <div className="flex items-center">
      <button
        type="button"
        aria-label={entry.title}
        aria-current={active ? 'page' : undefined}
        onClick={() => onSelect(entry.id)}
        className={`flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-sm hover:bg-hover ${
          active ? 'border-l border-black bg-secondary font-medium' : ''
        }`}
      >
        <RowLabel entry={entry} />
      </button>
      {rowMenu?.(entry)}
    </div>
  );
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
    <div className="flex items-center gap-1 px-3 py-2 hover:bg-hover">
      <button
        type="button"
        aria-label={entry.title}
        aria-current={active ? 'page' : undefined}
        onClick={() => onSelect(entry.id)}
        className={`flex min-w-0 flex-1 items-center gap-2 text-left text-sm ${
          active ? 'font-medium' : ''
        }`}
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
 * Section heading with a right-aligned new-manuscript icon button.
 *
 * @param props - The new-manuscript handler.
 */
function SectionHeading({ onNew }: { onNew: () => void }) {
  return (
    <div className="flex items-center justify-between px-3 pb-1 pt-3">
      <h2 className="text-xs font-medium uppercase tracking-wide text-muted">
        Manuscripts
      </h2>
      <button
        type="button"
        aria-label="New manuscript"
        onClick={onNew}
        className={HEADING_BUTTON}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Manuscript list for the project drawer: a heading with a new-manuscript
 * icon button, one row per entry (active row marked `aria-current="page"`),
 * a "Not registered" badge plus Register action for unregistered folders,
 * and a full-width dashed "New manuscript" button at the bottom.
 *
 * @param props - See {@link ManuscriptListProps}.
 */
export function ManuscriptList({
  entries,
  activeId,
  onSelect,
  onNew,
  onRegister,
  rowMenu,
}: ManuscriptListProps) {
  return (
    <div className="flex flex-col">
      <SectionHeading onNew={onNew} />
      <ul className="flex flex-col">
        {entries.map((entry) =>
          entry.registered ? (
            <li key={entry.id}>
              <RegisteredRow
                entry={entry}
                active={entry.id === activeId}
                onSelect={onSelect}
                rowMenu={rowMenu}
              />
            </li>
          ) : (
            <li key={entry.id}>
              <UnregisteredRow
                entry={entry}
                active={entry.id === activeId}
                onSelect={onSelect}
                onRegister={onRegister}
              />
            </li>
          ),
        )}
      </ul>
      <button
        type="button"
        onClick={onNew}
        className="mx-3 mb-3 mt-1 flex items-center justify-center gap-2 rounded-md border border-dashed border-outline px-3 py-2 text-sm text-muted hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        New manuscript
      </button>
    </div>
  );
}
