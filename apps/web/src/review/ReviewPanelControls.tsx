/**
 * Filter chips and search box of the review panel.
 *
 * Kept apart from the windowed list so `ReviewPanel.tsx` stays within its line
 * budget and the controls can be reused by other review surfaces.
 */

import type { ThreadFilter } from './thread-view';

/** Props of {@link ReviewPanelControls}. */
export interface ReviewPanelControlsProps {
  /** Active filter chip. */
  filter: ThreadFilter;
  /** Called with the newly pressed filter. */
  onFilterChange: (filter: ThreadFilter) => void;
  /** Current free-text query. */
  query: string;
  /** Called with every query edit. */
  onQueryChange: (query: string) => void;
}

const FILTERS: readonly ThreadFilter[] = [
  'open',
  'suggestions',
  'comments',
  'mine',
  'mentions',
  'outdated',
  'resolved',
];
const CHIP =
  'rounded-full border border-gray-300 bg-white px-2 py-0.5 text-xs font-medium text-gray-700 hover:bg-gray-100';
const CHIP_ACTIVE = 'rounded-full border border-black bg-black px-2 py-0.5 text-xs font-medium text-white';
const SEARCH =
  'w-full rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-black placeholder:text-gray-400 focus:border-black focus:outline-none';

/**
 * Render the filter chips of the review list.
 *
 * @param props - Active filter and its change handler.
 * @returns One button per filter.
 */
export function FilterChips({
  filter,
  onChange,
}: {
  filter: ThreadFilter;
  onChange: (filter: ThreadFilter) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {FILTERS.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={filter === value}
          className={filter === value ? CHIP_ACTIVE : CHIP}
          onClick={() => onChange(value)}
        >
          {value.charAt(0).toUpperCase() + value.slice(1)}
        </button>
      ))}
    </div>
  );
}

/**
 * Render the filter chips plus the free-text search box.
 *
 * @param props - See {@link ReviewPanelControlsProps}.
 * @returns The review controls.
 */
export function ReviewPanelControls({
  filter,
  onFilterChange,
  query,
  onQueryChange,
}: ReviewPanelControlsProps) {
  return (
    <div className="flex flex-col gap-2">
      <FilterChips filter={filter} onChange={onFilterChange} />
      <input
        type="search"
        aria-label="Search comments and suggestions"
        className={SEARCH}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
      />
    </div>
  );
}
