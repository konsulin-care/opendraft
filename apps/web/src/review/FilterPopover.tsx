/**
 * Filter button and popover of the review sidebar.
 *
 * The button shows how many filter options are active; the popover holds the
 * multi-select groups (status, kind, people, section, round). Groups combine
 * with AND, options inside a group with OR.
 */

import { Funnel } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { ThreadKind } from '@opendraft/review';

import type { FilterOptions } from './filter-options';
import { DEFAULT_FILTER, activeFilterCount } from './thread-filter';
import type { StatusOption, ThreadFilterSet } from './thread-filter';

/** Props of {@link FilterPopover}. */
export interface FilterPopoverProps {
  /** Active filter set. */
  value: ThreadFilterSet;
  /** Called with the next filter set on every edit. */
  onChange: (next: ThreadFilterSet) => void;
  /** Options shown by the reviewer, section and round groups. */
  options: FilterOptions;
}

/** Status options in display order. */
const STATUS_OPTIONS: readonly { value: StatusOption; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'outdated', label: 'Outdated' },
];

/** Kind options in display order. */
const KIND_OPTIONS: readonly { value: ThreadKind; label: string }[] = [
  { value: 'suggestion', label: 'Suggestions' },
  { value: 'comment', label: 'Comments' },
];

const BUTTON =
  'flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-1.5 py-1 text-sm font-medium text-gray-700 hover:bg-gray-100';
const BADGE =
  'rounded-full bg-black px-1.5 py-0.5 text-xs font-medium leading-none text-white';
const PANEL =
  'absolute right-0 z-20 mt-1 flex w-64 flex-col gap-3 rounded-lg border border-gray-300 bg-white p-3 shadow-lg';
const GROUP = 'flex flex-col gap-1 text-xs text-gray-900';
const LEGEND = 'text-xs font-medium uppercase tracking-wide text-gray-500';
const ROW = 'flex items-center gap-2';
const SELECT =
  'w-full rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-black focus:border-black focus:outline-none';
const RESET =
  'self-start rounded-md border border-gray-300 bg-white px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100';

/** Add or remove an entry from a list. */
function toggled<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item];
}

interface CheckboxGroupProps<T extends string> {
  /** Group heading. */
  legend: string;
  /** Selectable options. */
  options: readonly { value: T; label: string }[];
  /** Selected values of the group. */
  selected: readonly T[];
  /** Called with the toggled value. */
  onToggle: (value: T) => void;
  /** Builds the data-testid of an option. */
  testId: (value: T) => string;
}

/** Render one checkbox group with a fieldset legend. */
function CheckboxGroup<T extends string>({
  legend,
  options,
  selected,
  onToggle,
  testId,
}: CheckboxGroupProps<T>) {
  return (
    <fieldset className={GROUP}>
      <legend className={LEGEND}>{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className={ROW}>
          <input
            type="checkbox"
            data-testid={testId(option.value)}
            checked={selected.includes(option.value)}
            onChange={() => onToggle(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** Render one boolean people option. */
function BooleanOption({
  label,
  testId,
  checked,
  onChange,
}: {
  label: string;
  testId: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={ROW}>
      <input
        type="checkbox"
        data-testid={testId}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

/** Render the people group: own, mentions and one reviewer per option. */
function PeopleGroup({
  value,
  onChange,
  options,
}: Pick<FilterPopoverProps, 'value' | 'onChange' | 'options'>) {
  const setPeople = (patch: Partial<ThreadFilterSet['people']>): void =>
    onChange({ ...value, people: { ...value.people, ...patch } });

  return (
    <fieldset className={GROUP}>
      <legend className={LEGEND}>People</legend>
      <BooleanOption
        label="Mine"
        testId="filter-people-mine"
        checked={value.people.mine}
        onChange={(mine) => setPeople({ mine })}
      />
      <BooleanOption
        label="Mentions me"
        testId="filter-people-mentions"
        checked={value.people.mentions}
        onChange={(mentions) => setPeople({ mentions })}
      />
      {options.reviewers.map((reviewer) => (
        <BooleanOption
          key={reviewer.value}
          label={reviewer.label}
          testId={`filter-reviewer-${reviewer.value}`}
          checked={value.people.reviewers.includes(reviewer.value)}
          onChange={() =>
            setPeople({ reviewers: toggled(value.people.reviewers, reviewer.value) })
          }
        />
      ))}
    </fieldset>
  );
}

/** Render the round select, or nothing when fewer than two rounds exist. */
function RoundGroup({
  value,
  onChange,
  options,
}: Pick<FilterPopoverProps, 'value' | 'onChange' | 'options'>) {
  if (options.rounds.length === 0) return null;
  return (
    <fieldset className={GROUP}>
      <legend className={LEGEND}>Round</legend>
      <select
        aria-label="Round"
        data-testid="filter-round"
        className={SELECT}
        value={value.round === null ? '' : String(value.round)}
        onChange={(event) =>
          onChange({
            ...value,
            round: event.target.value === '' ? null : Number(event.target.value),
          })
        }
      >
        <option value="">All rounds</option>
        {options.rounds.map((round) => (
          <option key={round.value} value={String(round.value)}>
            {round.label}
          </option>
        ))}
      </select>
    </fieldset>
  );
}

/** Render the popover panel with every filter group and the reset button. */
function FilterPanel({ value, onChange, options }: FilterPopoverProps) {
  return (
    <div role="dialog" aria-label="Filter threads" className={PANEL}>
      <CheckboxGroup
        legend="Status"
        options={STATUS_OPTIONS}
        selected={value.status}
        onToggle={(status) => onChange({ ...value, status: toggled(value.status, status) })}
        testId={(status) => `filter-status-${status}`}
      />
      <CheckboxGroup
        legend="Type"
        options={KIND_OPTIONS}
        selected={value.kinds}
        onToggle={(kind) => onChange({ ...value, kinds: toggled(value.kinds, kind) })}
        testId={(kind) => `filter-kind-${kind}`}
      />
      <PeopleGroup value={value} onChange={onChange} options={options} />
      <CheckboxGroup
        legend="Section"
        options={options.sections}
        selected={value.sections}
        onToggle={(section) => onChange({ ...value, sections: toggled(value.sections, section) })}
        testId={(section) => `filter-section-${section}`}
      />
      <RoundGroup value={value} onChange={onChange} options={options} />
      <button
        type="button"
        data-testid="filter-reset"
        className={RESET}
        onClick={() => onChange(DEFAULT_FILTER)}
      >
        Reset
      </button>
    </div>
  );
}

/**
 * Render the multi-select filter button and its popover.
 *
 * @param props - See {@link FilterPopoverProps}.
 * @returns The filter control of the review sidebar.
 */
export function FilterPopover({ value, onChange, options }: FilterPopoverProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  const count = activeFilterCount(value);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent): void => {
      if (root.current !== null && !root.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        data-testid="filter-button"
        aria-label="Filter threads"
        title="Filter threads"
        aria-expanded={open}
        className={BUTTON}
        onClick={() => setOpen((current) => !current)}
      >
        <Funnel className="h-4 w-4" aria-hidden="true" />
        {count > 0 ? (
          <span data-testid="filter-count" className={BADGE}>
            {count}
          </span>
        ) : null}
      </button>
      {open ? <FilterPanel value={value} onChange={onChange} options={options} /> : null}
    </div>
  );
}
