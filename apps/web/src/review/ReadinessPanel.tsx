/**
 * Readiness summary of the latest review round.
 *
 * Shows who opened the round, which named reviewers are still awaiting a
 * verdict, how many points remain open and whether the round needs revision or
 * is overdue. The viewer's own verdict picker stages a session verdict for the
 * next save.
 */

import type { ReactNode } from 'react';

import { roundReadiness } from '@opendraft/review';
import type { ReviewRound, ReviewVerdict, Thread } from '@opendraft/review';

import { readerCompareHref } from '../reader/route-refs';
import type { ReaderRoute } from '../reader/route';

/** Props for {@link ReadinessPanel}. */
export interface ReadinessPanelProps {
  /** Latest review round to summarize. */
  round: ReviewRound;
  /** Threads folded from the manuscript's review sessions. */
  threads: readonly Thread[];
  /** Verdict currently staged by the viewer, if any. */
  verdict?: ReviewVerdict;
  /** Called with the verdict the viewer chooses. */
  onVerdict: (verdict: ReviewVerdict) => void;
  /** Current reader route, or null outside the reader. */
  route?: ReaderRoute | null;
  /** Base commit of the previous round, absent for the first round. */
  previousBase?: string;
}

/** Verdict picker options in display order. */
const OPTIONS: readonly { verdict: ReviewVerdict; label: string }[] = [
  { verdict: 'approve', label: 'Approve' },
  { verdict: 'changes-requested', label: 'Changes requested' },
  { verdict: 'comment', label: 'Comment' },
];

const PANEL = 'flex flex-col gap-1 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm';
const TITLE = 'font-semibold text-gray-900';
const FACT = 'text-xs text-gray-600';
const BADGES = 'flex items-center gap-2';
const BADGE = 'rounded-full px-2 py-0.5 text-xs font-medium';
const REVISION_BADGE = `${BADGE} bg-amber-100 text-amber-800`;
const OVERDUE_BADGE = `${BADGE} bg-red-50 text-red-800`;
const PICKER = 'flex items-center gap-2 pt-1';
const BUTTON =
  'rounded-md border border-gray-300 bg-white px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100';
const ACTIVE_BUTTON = `${BUTTON} border-gray-900 bg-gray-900 text-white`;
const LINK = 'text-xs font-medium text-blue-700 underline hover:text-blue-900';

/**
 * Format the awaiting reviewers for display.
 *
 * @param awaiting - Named reviewers without a decisive verdict.
 * @returns The awaiting line text.
 */
function awaitingLabel(awaiting: readonly string[]): string {
  return awaiting.length === 0
    ? 'No reviewers awaiting'
    : `Awaiting: ${awaiting.join(', ')}`;
}

/**
 * Format the open-point count with correct pluralization.
 *
 * @param count - Open, non-retracted threads in the round.
 * @returns The open-point text.
 */
function openPointsLabel(count: number): string {
  return `${count} open ${count === 1 ? 'point' : 'points'}`;
}

/**
 * Render the readiness summary of one review round.
 *
 * @param props - Round, folded threads and the verdict handler.
 * @returns The readiness panel.
 */
export function ReadinessPanel({
  round,
  threads,
  verdict,
  onVerdict,
  route,
  previousBase,
}: ReadinessPanelProps): ReactNode {
  const readiness = roundReadiness(round, threads);
  const sinceHref =
    route !== null && route !== undefined && previousBase !== undefined
      ? readerCompareHref(route, previousBase, route.compare?.head ?? route.ref ?? 'HEAD')
      : null;
  return (
    <section data-testid="readiness-panel" className={PANEL}>
      <p className={TITLE}>Round {round.index}</p>
      <p className={FACT}>Requested by {round.author}</p>
      <p className={FACT}>{awaitingLabel(round.awaiting)}</p>
      <p className={FACT}>{openPointsLabel(readiness.openPoints)}</p>
      {sinceHref !== null && (
        <a className={LINK} href={sinceHref}>
          Changes since last round
        </a>
      )}
      <div className={BADGES}>
        {readiness.revisionNeeded && (
          <span className={REVISION_BADGE}>Revision needed</span>
        )}
        {round.overdue && <span className={OVERDUE_BADGE}>Overdue</span>}
      </div>
      <div className={PICKER} role="group" aria-label="Your verdict">
        {OPTIONS.map((option) => (
          <button
            key={option.verdict}
            type="button"
            className={verdict === option.verdict ? ACTIVE_BUTTON : BUTTON}
            aria-pressed={verdict === option.verdict}
            onClick={() => onVerdict(option.verdict)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </section>
  );
}
