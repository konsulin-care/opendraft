import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/** Prefix of the localStorage key persisting a sidebar section's collapsed state. */
export const SIDEBAR_SECTION_STORAGE_PREFIX = 'opendraft:sidebar-section:';

/** Persisted state of a sidebar section. */
type SidebarSectionState = 'collapsed' | 'expanded';

/** Props for {@link SidebarSection}. */
export interface SidebarSectionProps {
  /** Stable identifier used for DOM ids and the localStorage key. */
  id: string;
  /** Section title shown in the heading button. */
  title: string;
  /**
   * State to mount with when nothing is persisted. Defaults to expanded; a
   * stored state always wins over this value.
   */
  defaultExpanded?: boolean;
  /** Section content rendered only while expanded. */
  children: ReactNode;
}

/** Styling of the heading button. */
const HEADING_CLASS =
  'flex w-full items-center gap-1 px-3 pb-1 pt-3 text-xs font-medium uppercase tracking-wide text-muted hover:text-black focus-visible:outline-2 focus-visible:outline-gray-500';

/** Styling of the chevron icon. */
const CHEVRON_CLASS = 'h-3.5 w-3.5';

/** Styling of the section body. */
const BODY_CLASS = 'px-2 pb-2';

/**
 * Read the persisted state of a section.
 *
 * @param id - Section identifier.
 * @param fallback - State to use when nothing valid is stored.
 * @returns The stored state, or the fallback when nothing valid is stored.
 */
function readStoredState(id: string, fallback: SidebarSectionState): SidebarSectionState {
  const stored = localStorage.getItem(`${SIDEBAR_SECTION_STORAGE_PREFIX}${id}`);
  if (stored === 'collapsed' || stored === 'expanded') return stored;
  return fallback;
}

/**
 * Persist the state of a section so it survives a reload.
 *
 * @param id - Section identifier.
 * @param state - State that was just selected.
 */
function storeState(id: string, state: SidebarSectionState): void {
  localStorage.setItem(`${SIDEBAR_SECTION_STORAGE_PREFIX}${id}`, state);
}

/**
 * Collapsible sidebar section with a full-width heading button, expanded by
 * default (or per `defaultExpanded`) and persisting its collapsed state in
 * localStorage; a stored state wins over the default.
 *
 * @param props - Section identifier, title, default state and content.
 * @returns The section element with its heading and optional body.
 */
export function SidebarSection({ id, title, defaultExpanded = true, children }: SidebarSectionProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  useEffect(() => {
    setExpanded(readStoredState(id, defaultExpanded ? 'expanded' : 'collapsed') === 'expanded');
  }, [id, defaultExpanded]);

  /**
   * Toggle the section and persist the new state.
   */
  const toggle = (): void => {
    const next = expanded ? 'collapsed' : 'expanded';
    setExpanded(next === 'expanded');
    storeState(id, next);
  };

  const headingId = `sidebar-section-${id}-heading`;
  const bodyId = `sidebar-section-${id}`;

  return (
    <section aria-labelledby={headingId}>
      <button
        type="button"
        id={headingId}
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={toggle}
        className={HEADING_CLASS}
      >
        <ChevronDown
          aria-hidden="true"
          className={`${CHEVRON_CLASS}${expanded ? '' : ' -rotate-90'}`}
        />
        {title}
      </button>
      {expanded && (
        <div id={bodyId} className={BODY_CLASS}>
          {children}
        </div>
      )}
    </section>
  );
}
