/**
 * Readiness summary of the latest review round.
 *
 * Shows the round number, who opened it, how many points remain open and
 * whether the round needs revision or is overdue. The panel is read-only: no
 * verdict picker or awaiting-reviewers row is rendered.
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
  /** Former staged verdict; retained so existing callers still type-check. */
  verdict?: ReviewVerdict;
  /** Former verdict handler; retained so existing callers still type-check. */
  onVerdict?: (verdict: ReviewVerdict) => void;
  /** Current reader route, or null outside the reader. */
  route?: ReaderRoute | null;
  /** Base commit of the previous round, absent for the first round. */
  previousBase?: string;
}

const PANEL = 'flex flex-col gap-1 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm';
const TITLE = 'font-semibold text-gray-900';
const FACT = 'text-xs text-gray-600';
const BADGES = 'flex items-center gap-2';
const BADGE = 'rounded-full px-2 py-0.5 text-xs font-medium';
const REVISION_BADGE = `${BADGE} bg-amber-100 text-amber-800`;
const OVERDUE_BADGE = `${BADGE} bg-red-50 text-red-800`;
const LINK = 'text-xs font-medium text-blue-700 underline hover:text-blue-900';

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
 * @param props - Round, folded threads and reader context.
 * @returns The readiness panel.
 */
export function ReadinessPanel({
  round,
  threads,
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
      <p className={FACT}>Opened by {round.author}</p>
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
    </section>
  );
}
