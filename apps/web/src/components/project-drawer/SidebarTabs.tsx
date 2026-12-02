import { useEffect, useState, type ReactNode } from 'react';

/** localStorage key persisting the selected sidebar tab. */
export const SIDEBAR_TAB_STORAGE_KEY = 'opendraft:sidebar-tab';

/** Ids of the tabs offered by {@link SidebarTabs}. */
type SidebarTab = 'manuscripts' | 'files';

/** Props for {@link SidebarTabs}. */
export interface SidebarTabsProps {
  /** Content of the Manuscripts tab. */
  manuscripts: ReactNode;
  /** Content of the Files tab. */
  files: ReactNode;
}

/** Track of the segmented control. */
const TRACK_CLASS = 'flex w-full rounded-md bg-surface-low p-0.5';

/** Base styling shared by both tab buttons. */
const TAB_BASE_CLASS = 'flex-1 rounded text-sm';

/** Styling of the selected tab button. */
const TAB_ACTIVE_CLASS = 'bg-white text-black shadow-sm';

/** Styling of an unselected tab button. */
const TAB_INACTIVE_CLASS = 'text-muted hover:text-black';

/** DOM id of the tabpanel. */
const PANEL_ID = 'sidebar-tab-panel';

/**
 * Read the persisted tab, ignoring unknown or missing values.
 *
 * @returns The stored tab, defaulting to `manuscripts`.
 */
function readStoredTab(): SidebarTab {
  const stored = localStorage.getItem(SIDEBAR_TAB_STORAGE_KEY);
  return stored === 'files' ? 'files' : 'manuscripts';
}

/**
 * Persist the selected tab so it survives a reload.
 *
 * @param tab - Tab that was just selected.
 */
function storeTab(tab: SidebarTab): void {
  localStorage.setItem(SIDEBAR_TAB_STORAGE_KEY, tab);
}

/**
 * Two-segment sidebar control switching between the manuscripts list and the
 * file tree, persisting the choice in localStorage.
 *
 * @param props - Content rendered for each tab.
 * @returns The segmented control and the selected panel.
 */
export function SidebarTabs({ manuscripts, files }: SidebarTabsProps) {
  const [tab, setTab] = useState<SidebarTab>('manuscripts');

  useEffect(() => {
    setTab(readStoredTab());
  }, []);

  /**
   * Select a tab and persist the choice.
   *
   * @param next - Tab to activate.
   */
  const select = (next: SidebarTab): void => {
    setTab(next);
    storeTab(next);
  };

  return (
    <div>
      <div role="tablist" aria-label="Sidebar view" className={TRACK_CLASS}>
        <button
          type="button"
          role="tab"
          id="sidebar-tab-manuscripts"
          aria-selected={tab === 'manuscripts'}
          aria-controls={PANEL_ID}
          onClick={() => select('manuscripts')}
          className={`${TAB_BASE_CLASS} ${tab === 'manuscripts' ? TAB_ACTIVE_CLASS : TAB_INACTIVE_CLASS}`}
        >
          Manuscripts
        </button>
        <button
          type="button"
          role="tab"
          id="sidebar-tab-files"
          aria-selected={tab === 'files'}
          aria-controls={PANEL_ID}
          onClick={() => select('files')}
          className={`${TAB_BASE_CLASS} ${tab === 'files' ? TAB_ACTIVE_CLASS : TAB_INACTIVE_CLASS}`}
        >
          Files
        </button>
      </div>
      <div role="tabpanel" id={PANEL_ID} aria-labelledby={`sidebar-tab-${tab}`}>
        {tab === 'manuscripts' ? manuscripts : files}
      </div>
    </div>
  );
}
