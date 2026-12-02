import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { InlineEditField } from '../InlineEditField';
import { useOutsideClose } from '../header/use-outside-close';
import type { ManuscriptListEntry } from '../../project/manuscript-list';

/** Props for {@link ManuscriptRowMenu}. */
export interface ManuscriptRowMenuProps {
  /** The manuscript row this menu acts on. */
  entry: ManuscriptListEntry;
  /** Rename the manuscript; resolves when the rename completed. */
  onRename: (id: string, name: string) => Promise<void>;
  /** Delete the manuscript. */
  onDelete: (id: string) => void;
}

const TRIGGER =
  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500';

const MENU_PANEL =
  'absolute right-0 top-full z-30 mt-1 w-40 rounded-md border border-outline bg-white py-1 shadow-lg';

const MENU_ITEM =
  'flex w-full items-center px-3 py-2 text-left text-sm text-black hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-500';

const MENU_ITEM_DISABLED =
  'flex w-full cursor-not-allowed items-center px-3 py-2 text-left text-sm text-muted';

/**
 * Close an open menu when Escape is pressed.
 *
 * @param open - Whether the menu is currently open.
 * @param onClose - Called when Escape is pressed while open.
 */
function useEscapeClose(open: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);
}

/** Props for {@link RowMenuPanel}. */
interface RowMenuPanelProps {
  /** Whether the manuscript is published; published rows cannot be deleted. */
  published: boolean;
  /** Start renaming the row. */
  onRename: () => void;
  /** Delete the row when it is not published. */
  onDelete: () => void;
}

/**
 * The open menu panel with the Rename and Delete entries.
 *
 * @param props - See {@link RowMenuPanelProps}.
 */
function RowMenuPanel({ published, onRename, onDelete }: RowMenuPanelProps) {
  return (
    <div role="menu" className={MENU_PANEL}>
      <button type="button" role="menuitem" className={MENU_ITEM} onClick={onRename}>
        Rename
      </button>
      <button
        type="button"
        role="menuitem"
        aria-disabled={published ? true : undefined}
        title={published ? 'Published manuscripts cannot be deleted' : undefined}
        className={published ? MENU_ITEM_DISABLED : MENU_ITEM}
        onClick={() => {
          if (published) return;
          onDelete();
        }}
      >
        Delete
      </button>
    </div>
  );
}

/** Props for {@link MenuTrigger}. */
interface MenuTriggerProps {
  /** Title of the manuscript, used in the accessible name. */
  title: string;
  /** Whether the menu is currently open. */
  open: boolean;
  /** Toggle the menu. */
  onToggle: () => void;
}

/**
 * The kebab button that opens the row menu.
 *
 * @param props - See {@link MenuTriggerProps}.
 */
function MenuTrigger({ title, open, onToggle }: MenuTriggerProps) {
  return (
    <button
      type="button"
      aria-label={`Manuscript actions for ${title}`}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={onToggle}
      className={TRIGGER}
    >
      <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

/**
 * Kebab menu for one manuscript row: opens a `role="menu"` with Rename and
 * Delete entries, closes on Escape or an outside click, and swaps into an
 * {@link InlineEditField} for renaming. Delete is disabled for published
 * manuscripts, which cannot be deleted.
 *
 * @param props - See {@link ManuscriptRowMenuProps}.
 */
export function ManuscriptRowMenu({ entry, onRename, onDelete }: ManuscriptRowMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const closeMenu = useRef(() => setMenuOpen(false)).current;
  useOutsideClose(menuOpen, containerRef, closeMenu);
  useEscapeClose(menuOpen, closeMenu);

  /** Commit the rename and leave edit mode; rejections stay visible inline. */
  const saveRename = async (value: string): Promise<void> => {
    await onRename(entry.id, value);
    setRenaming(false);
  };

  if (renaming) {
    return (
      <div className="min-w-0 flex-1 px-3 py-2">
        <InlineEditField
          value={entry.title}
          label="Manuscript name"
          textClassName="text-sm font-medium leading-tight"
          onSave={saveRename}
        />
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative shrink-0">
      <MenuTrigger
        title={entry.title}
        open={menuOpen}
        onToggle={() => setMenuOpen((open) => !open)}
      />
      {menuOpen && (
        <RowMenuPanel
          published={entry.published}
          onRename={() => {
            setMenuOpen(false);
            setRenaming(true);
          }}
          onDelete={() => {
            setMenuOpen(false);
            onDelete(entry.id);
          }}
        />
      )}
    </div>
  );
}
