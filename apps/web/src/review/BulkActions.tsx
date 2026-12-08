/**
 * Bulk review decisions for the current round.
 *
 * Narrows the open threads by reviewer, manuscript block and review round,
 * then stages one decision on every eligible target. Accepting suggestions
 * skips the ones that overlap an already selected suggestion, and the bar
 * reports how many were skipped.
 */

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { bulkTargets, canDecide } from '@opendraft/review';
import type {
  BulkDecider,
  ReviewDecision,
  ReviewRound,
  Thread,
} from '@opendraft/review';

/** Props for {@link BulkActions}. */
export interface BulkActionsProps {
  /** Threads folded from the manuscript's review sessions. */
  threads: readonly Thread[];
  /** Rounds offered by the round filter. */
  rounds?: readonly ReviewRound[];
  /** Called with the thread id and the decision to stage. */
  onDecide: (threadId: string, decision: ReviewDecision) => void | Promise<void>;
  /** GitHub login of the viewer, used by the decision policy. */
  viewer?: string;
  /** Whether the viewer has push access; defaults to true. */
  canPush?: boolean;
  /** Override the decision policy, mostly useful in tests. */
  decide?: BulkDecider;
}

/** Current values of the reviewer, block and round filters. */
interface BulkFilterValues {
  reviewer: string;
  block: string;
  roundIndex: string;
}
/** Options rendered by one filter select. */
interface SelectOption { value: string; label: string }

/** Props for {@link SelectField}. */
interface SelectFieldProps {
  label: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
}
/** Props for {@link BulkFilters}. */
interface BulkFiltersProps {
  reviewers: readonly string[];
  blocks: readonly string[];
  rounds: readonly ReviewRound[];
  values: BulkFilterValues;
  onChange: (patch: Partial<BulkFilterValues>) => void;
}

/** Arguments shared by the bulk run helper. */
interface BulkRunArgs {
  threads: readonly Thread[];
  rounds: readonly ReviewRound[];
  filters: BulkFilterValues;
  decision: ReviewDecision;
  decider: BulkDecider;
  onDecide: (threadId: string, decision: ReviewDecision) => void | Promise<void>;
}
/** Decisions offered by the bulk bar, in display order. */
const DECISIONS: readonly { decision: ReviewDecision; label: string }[] = [
  { decision: 'accepted', label: 'Accept all' },
  { decision: 'rejected', label: 'Reject all' },
  { decision: 'resolved', label: 'Resolve all' },
];

const BAR =
  'flex flex-wrap items-end gap-2 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm';
const FIELD = 'flex flex-col gap-1 text-xs font-medium text-gray-700';
const SELECT = 'rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900';
const BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';
const SKIPPED = 'text-xs font-medium text-amber-800';

/**
 * Collect the distinct non-empty values of one thread field.
 *
 * @param threads - Threads being filtered.
 * @param pick - Field to collect, such as the author or file.
 * @returns Sorted distinct values.
 */
function distinct(threads: readonly Thread[], pick: (thread: Thread) => string | undefined): string[] {
  const values = new Set<string>();
  for (const thread of threads) {
    const value = pick(thread);
    if (value !== undefined && value !== '') values.add(value);
  }
  return [...values].sort();
}

/**
 * Render one labelled select used by the filter row.
 *
 * @param props - Label, current value, options and change callback.
 * @returns The labelled select element.
 */
function SelectField({ label, value, options, onChange }: SelectFieldProps): ReactNode {
  return (
    <label className={FIELD}>
      {label}
      <select
        className={SELECT}
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Render the reviewer, block and round filter selects.
 *
 * @param props - Selectable values, current filters and change callback.
 * @returns The three filter selects.
 */
function BulkFilters({
  reviewers,
  blocks,
  rounds,
  values,
  onChange,
}: BulkFiltersProps): ReactNode {
  const roundOptions: SelectOption[] = [
    { value: '', label: 'All rounds' },
    ...rounds.map((round, index) => ({
      value: String(index),
      label: `Round ${round.index}`,
    })),
  ];
  return (
    <>
      <SelectField
        label="Reviewer"
        value={values.reviewer}
        options={[
          { value: '', label: 'All reviewers' },
          ...reviewers.map((login) => ({ value: login, label: login })),
        ]}
        onChange={(reviewer) => onChange({ reviewer })}
      />
      <SelectField
        label="Block"
        value={values.block}
        options={[
          { value: '', label: 'All blocks' },
          ...blocks.map((file) => ({ value: file, label: file })),
        ]}
        onChange={(block) => onChange({ block })}
      />
      <SelectField
        label="Round"
        value={values.roundIndex}
        options={roundOptions}
        onChange={(roundIndex) => onChange({ roundIndex })}
      />
    </>
  );
}

/**
 * Build the decision policy, defaulting to the push-gated canDecide check.
 *
 * @param decide - Optional policy override.
 * @param viewer - GitHub login of the viewer.
 * @param canPush - Whether the viewer has push access.
 * @returns The predicate applied to every bulk target.
 */
function makeDecider(
  decide: BulkDecider | undefined,
  viewer: string,
  canPush: boolean,
): BulkDecider {
  return (
    decide ??
    ((thread, decision) => canDecide({ login: viewer, canPush }, thread, decision))
  );
}

/** Props for {@link BulkButton}. */
interface BulkButtonProps {
  entry: { decision: ReviewDecision; label: string };
  onRun: (decision: ReviewDecision) => void | Promise<void>;
}

/**
 * Render one bulk decision button.
 *
 * @param props - Decision entry and the callback staging it.
 * @returns The decision button.
 */
function BulkButton({ entry, onRun }: BulkButtonProps): ReactNode {
  return (
    <button
      type="button"
      className={BUTTON}
      onClick={() => void onRun(entry.decision)}
    >
      {entry.label}
    </button>
  );
}

/**
 * Stage one decision on every target selected by the current filters.
 *
 * @param args - Threads, rounds, filters, decision, policy and callback.
 * @returns The number of suggestions skipped by an overlapping accept.
 */
async function runBulk(args: BulkRunArgs): Promise<number> {
  const round =
    args.filters.roundIndex === ''
      ? undefined
      : args.rounds[Number(args.filters.roundIndex)];
  const result = bulkTargets(
    args.threads,
    {
      ...(args.filters.reviewer === '' ? {} : { reviewer: args.filters.reviewer }),
      ...(args.filters.block === '' ? {} : { file: args.filters.block }),
      ...(round === undefined ? {} : { round }),
    },
    args.decision,
    args.decider,
  );
  for (const threadId of result.ids) await args.onDecide(threadId, args.decision);
  return args.decision === 'accepted' ? result.skipped.length : 0;
}

/**
 * Render the bulk decision bar.
 *
 * @param props - Threads, optional rounds, the decision callback and policy.
 * @returns The filter row with one button per bulk decision.
 */
export function BulkActions({
  threads,
  rounds = [],
  onDecide,
  viewer = '',
  canPush = true,
  decide,
}: BulkActionsProps): ReactNode {
  const [filters, setFilters] = useState<BulkFilterValues>({
    reviewer: '',
    block: '',
    roundIndex: '',
  });
  const [skipped, setSkipped] = useState<number | null>(null);
  const reviewers = useMemo(() => distinct(threads, (thread) => thread.author), [threads]);
  const blocks = useMemo(() => distinct(threads, (thread) => thread.file), [threads]);
  const decider = useMemo(
    () => makeDecider(decide, viewer, canPush),
    [decide, viewer, canPush],
  );
  const patch = (part: Partial<BulkFilterValues>): void =>
    setFilters((previous) => ({ ...previous, ...part }));
  const run = async (decision: ReviewDecision): Promise<void> => {
    setSkipped(await runBulk({ threads, rounds, filters, decision, decider, onDecide }));
  };

  return (
    <section data-testid="bulk-actions" className={BAR}>
      <BulkFilters
        reviewers={reviewers}
        blocks={blocks}
        rounds={rounds}
        values={filters}
        onChange={patch}
      />
      {DECISIONS.map((entry) => (
        <BulkButton key={entry.decision} entry={entry} onRun={run} />
      ))}
      {skipped !== null && skipped > 0 && (
        <p role="status" className={SKIPPED}>
          Skipped {skipped} overlapping {skipped === 1 ? 'suggestion' : 'suggestions'}
        </p>
      )}
    </section>
  );
}

export default BulkActions;
