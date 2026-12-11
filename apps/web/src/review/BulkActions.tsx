/**
 * Bulk review decisions for the currently shown threads.
 *
 * A thin row reports how many threads are shown and offers one decision per
 * row: accept, reject or resolve. Clicking a decision first shows an inline
 * confirm that names how many threads are eligible. Confirming stages the
 * decision on every target; accepting suggestions also reports how many were
 * skipped because they overlap an already selected suggestion.
 */

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { bulkTargets, canDecide } from '@opendraft/review';
import type { BulkDecider, ReviewDecision, ReviewRound, Thread } from '@opendraft/review';

/** Props for {@link BulkActions}. */
export interface BulkActionsProps {
  /** The threads currently shown after filtering and search. */
  threads: readonly Thread[];
  /**
   * Deprecated and ignored; kept so callers that still pass rounds typecheck.
   * Round narrowing moved to the sidebar filter model.
   */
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

/** One decision offered by the bulk row. */
interface DecisionEntry {
  decision: ReviewDecision;
  label: string;
}

/** A decision waiting for the inline confirm. */
interface PendingDecision extends DecisionEntry {
  ids: string[];
  skipped: string[];
}

/** Decisions offered by the bulk bar, in display order. */
const DECISIONS: readonly DecisionEntry[] = [
  { decision: 'accepted', label: 'Accept all' },
  { decision: 'rejected', label: 'Reject all' },
  { decision: 'resolved', label: 'Resolve all' },
];

const BAR = 'flex flex-wrap items-center gap-2 text-xs text-gray-600';
const BUTTON =
  'rounded px-1.5 py-0.5 text-xs font-medium text-gray-700 hover:bg-gray-100';
const CONFIRM = 'flex flex-wrap items-center gap-2 text-xs font-medium text-gray-800';
const SKIPPED = 'text-xs font-medium text-amber-800';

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

/** Props for {@link DecisionButtons}. */
interface DecisionButtonsProps {
  onRun: (entry: DecisionEntry) => void;
}

/**
 * Render one small text button per bulk decision.
 *
 * @param props - Callback asked to start a decision.
 * @returns The three decision buttons.
 */
function DecisionButtons({ onRun }: DecisionButtonsProps): ReactNode {
  return (
    <>
      {DECISIONS.map((entry) => (
        <button
          key={entry.decision}
          type="button"
          className={BUTTON}
          onClick={() => onRun(entry)}
        >
          {entry.label}
        </button>
      ))}
    </>
  );
}

/** Props for {@link ConfirmRow}. */
interface ConfirmRowProps {
  pending: PendingDecision;
  total: number;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Render the inline confirm naming the eligible count.
 *
 * @param props - Pending decision, shown total and confirm/cancel callbacks.
 * @returns The confirm prompt.
 */
function ConfirmRow({ pending, total, onConfirm, onCancel }: ConfirmRowProps): ReactNode {
  return (
    <span className={CONFIRM}>
      {pending.label} {pending.ids.length} of {total}?
      <button type="button" className={BUTTON} onClick={onConfirm}>
        Confirm
      </button>
      <button type="button" className={BUTTON} onClick={onCancel}>
        Cancel
      </button>
    </span>
  );
}

/**
 * Render the overlap-skipped note after a bulk accept.
 *
 * @param props - Number of skipped suggestions, or null before any run.
 * @returns The status note, or null when nothing was skipped.
 */
function SkippedStatus({ skipped }: { skipped: number | null }): ReactNode {
  if (skipped === null || skipped <= 0) return null;
  return (
    <p role="status" className={SKIPPED}>
      Skipped {skipped} overlapping {skipped === 1 ? 'suggestion' : 'suggestions'}
    </p>
  );
}

/**
 * Render the bulk decision row with an inline confirm step.
 *
 * @param props - Shown threads, the decision callback and policy.
 * @returns The thin bulk row.
 */
export function BulkActions({
  threads,
  onDecide,
  viewer = '',
  canPush = true,
  decide,
}: BulkActionsProps): ReactNode {
  const [pending, setPending] = useState<PendingDecision | null>(null);
  const [skipped, setSkipped] = useState<number | null>(null);
  const decider = useMemo(
    () => makeDecider(decide, viewer, canPush),
    [decide, viewer, canPush],
  );

  const ask = (entry: DecisionEntry): void => {
    const result = bulkTargets(threads, {}, entry.decision, decider);
    setPending({ ...entry, ids: result.ids, skipped: result.skipped });
    setSkipped(null);
  };

  const confirm = async (): Promise<void> => {
    if (pending === null) return;
    for (const threadId of pending.ids) await onDecide(threadId, pending.decision);
    setSkipped(pending.decision === 'accepted' ? pending.skipped.length : 0);
    setPending(null);
  };

  return (
    <section data-testid="bulk-actions" className={BAR}>
      <span>{threads.length} shown</span>
      {pending === null ? (
        <DecisionButtons onRun={ask} />
      ) : (
        <ConfirmRow
          pending={pending}
          total={threads.length}
          onConfirm={() => void confirm()}
          onCancel={() => setPending(null)}
        />
      )}
      <SkippedStatus skipped={skipped} />
    </section>
  );
}

export default BulkActions;
