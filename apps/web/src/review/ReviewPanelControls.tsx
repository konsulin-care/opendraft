/**
 * Search box, filter button and active-filter chips of the review panel.
 *
 * Kept apart from the windowed list so `ReviewPanel.tsx` stays within its line
 * budget and the controls can be reused by other review surfaces.
 */

import type { ThreadKind } from '@opendraft/review';

import { FilterPopover } from './FilterPopover';
import type { FilterOptions } from './filter-options';
import { DEFAULT_FILTER, activeFilterCount } from './thread-filter';
import type { StatusOption, ThreadFilterSet } from './thread-filter';

/** Props of {@link ReviewPanelControls}. */
export interface ReviewPanelControlsProps {
  /** Active filter set. */
  filter: ThreadFilterSet;
  /** Called with the next filter set on every edit. */
  onFilterChange: (filter: ThreadFilterSet) => void;
  /** Current free-text query. */
  query: string;
  /** Called with every query edit. */
  onQueryChange: (query: string) => void;
  /** Options offered by the filter popover. */
  options: FilterOptions;
}

/** Labels of the status options. */
const STATUS_LABELS: Record<StatusOption, string> = {
  open: 'Open',
  accepted: 'Accepted',
  rejected: 'Rejected',
  resolved: 'Resolved',
  outdated: 'Outdated',
};

/** Labels of the kind options. */
const KIND_LABELS: Record<ThreadKind, string> = {
  suggestion: 'Suggestions',
  comment: 'Comments',
};

/** One removable chip of the active filter. */
interface ActiveChip {
  /** Stable chip key. */
  key: string;
  /** Visible chip label. */
  label: string;
  /** Filter without the option of this chip. */
  remove: (filter: ThreadFilterSet) => ThreadFilterSet;
}

/** Find the visible label of a stored option value. */
function labelOf(
  options: readonly { value: string; label: string }[],
  value: string,
): string {
  return options.find((option) => option.value === value)?.label ?? value;
}

/** Chips of the selected status options. */
function statusChips(statuses: ThreadFilterSet['status']): ActiveChip[] {
  return statuses.map((status) => ({
    key: `status:${status}`,
    label: STATUS_LABELS[status],
    remove: (current) => ({
      ...current,
      status: current.status.filter((entry) => entry !== status),
    }),
  }));
}

/** Chips of the selected kind options. */
function kindChips(kinds: ThreadFilterSet['kinds']): ActiveChip[] {
  return kinds.map((kind) => ({
    key: `kind:${kind}`,
    label: KIND_LABELS[kind],
    remove: (current) => ({
      ...current,
      kinds: current.kinds.filter((entry) => entry !== kind),
    }),
  }));
}

/** Chips of the mine and mentions flags. */
function peopleChips(people: ThreadFilterSet['people']): ActiveChip[] {
  const chips: ActiveChip[] = [];
  if (people.mine) {
    chips.push({
      key: 'people:mine',
      label: 'Mine',
      remove: (current) => ({ ...current, people: { ...current.people, mine: false } }),
    });
  }
  if (people.mentions) {
    chips.push({
      key: 'people:mentions',
      label: 'Mentions me',
      remove: (current) => ({ ...current, people: { ...current.people, mentions: false } }),
    });
  }
  return chips;
}

/** Chips of the selected reviewers, labelled from the popover options. */
function reviewerChips(
  reviewers: readonly string[],
  options: FilterOptions,
): ActiveChip[] {
  return reviewers.map((reviewer) => ({
    key: `reviewer:${reviewer}`,
    label: labelOf(options.reviewers, reviewer),
    remove: (current) => ({
      ...current,
      people: {
        ...current.people,
        reviewers: current.people.reviewers.filter((entry) => entry !== reviewer),
      },
    }),
  }));
}

/** Chips of the selected sections, labelled from the popover options. */
function sectionChips(
  sections: readonly string[],
  options: FilterOptions,
): ActiveChip[] {
  return sections.map((section) => ({
    key: `section:${section}`,
    label: labelOf(options.sections, section),
    remove: (current) => ({
      ...current,
      sections: current.sections.filter((entry) => entry !== section),
    }),
  }));
}

/** Chip of the selected round, labelled from the popover options. */
function roundChips(round: number | null, options: FilterOptions): ActiveChip[] {
  if (round === null) return [];
  return [{
    key: `round:${round}`,
    label: labelOf(
      options.rounds.map((entry) => ({ value: String(entry.value), label: entry.label })),
      String(round),
    ),
    remove: (current) => ({ ...current, round: null }),
  }];
}

/**
 * Enumerate the selected options of a filter as chips.
 *
 * @param filter - Active filter set.
 * @param options - Labels of the reviewer, section and round options.
 * @returns One chip per selected option, in group order.
 */
function activeChips(filter: ThreadFilterSet, options: FilterOptions): ActiveChip[] {
  return [
    ...statusChips(filter.status),
    ...kindChips(filter.kinds),
    ...peopleChips(filter.people),
    ...reviewerChips(filter.people.reviewers, options),
    ...sectionChips(filter.sections, options),
    ...roundChips(filter.round, options),
  ];
}

const ROW = 'flex items-center gap-2';
const SEARCH =
  'min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-black placeholder:text-gray-400 focus:border-black focus:outline-none';
const CHIPS = 'flex flex-wrap items-center gap-1';
const CHIP =
  'flex items-center gap-1 rounded-full border border-gray-300 bg-white px-2 py-0.5 text-xs font-medium text-gray-700';
const CHIP_REMOVE = 'text-gray-500 hover:text-black';
const CLEAR = 'text-xs font-medium text-gray-600 underline hover:text-black';

/**
 * Render the search box, filter button and removable filter chips.
 *
 * @param props - See {@link ReviewPanelControlsProps}.
 * @returns The review controls.
 */
export function ReviewPanelControls({
  filter,
  onFilterChange,
  query,
  onQueryChange,
  options,
}: ReviewPanelControlsProps) {
  const chips = activeChips(filter, options);
  return (
    <div className="flex flex-col gap-2">
      <div className={ROW}>
        <input
          type="search"
          aria-label="Search comments and suggestions"
          placeholder="Search"
          className={SEARCH}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
        <FilterPopover value={filter} onChange={onFilterChange} options={options} />
      </div>
      {activeFilterCount(filter) > 0 ? (
        <div className={CHIPS}>
          {chips.map((chip) => (
            <span key={chip.key} data-testid="active-filter-chip" className={CHIP}>
              {chip.label}
              <button
                type="button"
                aria-label={`Remove ${chip.label}`}
                className={CHIP_REMOVE}
                onClick={() => onFilterChange(chip.remove(filter))}
              >
                ×
              </button>
            </span>
          ))}
          <button
            type="button"
            className={CLEAR}
            onClick={() => onFilterChange(DEFAULT_FILTER)}
          >
            Clear
          </button>
        </div>
      ) : null}
    </div>
  );
}
