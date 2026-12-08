/**
 * Review round bar shown above the thread list.
 *
 * Hosts the request-review dialog and stages its request in the review draft.
 * Outside a ReviewProvider the bar renders nothing, so the thread panel keeps
 * working in contexts that carry no review state.
 */

import { useState } from 'react';
import type { ReactNode } from 'react';

import type { ReviewRequest } from '@opendraft/review';

import { parseReaderRoute } from '../reader/route';
import type { ReaderRoute } from '../reader/route';
import { BulkActions } from './BulkActions';
import { useOptionalReviewContext } from './review-context';
import { ReadinessPanel } from './ReadinessPanel';
import { RequestReviewDialog } from './RequestReviewDialog';
import { TranscribeControl } from './TranscribeControl';

const BAR = 'flex flex-col gap-2';
const BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';

/**
 * Bar above the review thread list with the request-review action.
 *
 * @returns The bar, or null when no ReviewProvider is mounted.
 */
export function RoundBar(): ReactNode {
  const review = useOptionalReviewContext();
  const [open, setOpen] = useState(false);

  if (review === null) return null;

  const submit = (request: ReviewRequest): void => {
    review.setSessionMeta({ request });
  };
  const round = review.rounds[review.rounds.length - 1];
  const previous = review.rounds[review.rounds.length - 2];
  const route: ReaderRoute | null =
    typeof window === 'undefined'
      ? null
      : parseReaderRoute(window.location.pathname, window.location.search);

  return (
    <div data-testid="round-bar" className={BAR}>
      {round !== undefined && (
        <ReadinessPanel
          round={round}
          threads={review.threads}
          verdict={review.sessionMeta.verdict}
          onVerdict={(verdict) => review.setSessionMeta({ verdict })}
          route={route}
          previousBase={previous?.base}
        />
      )}
      <BulkActions
        threads={review.threads}
        rounds={review.rounds}
        onDecide={review.stageDecision}
      />
      <TranscribeControl
        from={review.sessionMeta.from}
        unsavedCount={review.unsavedCount}
        onStage={(from) => review.setSessionMeta({ from })}
      />
      <div className="flex items-center justify-end gap-2">
        <button type="button" className={BUTTON} onClick={() => setOpen(true)}>
          Request review
        </button>
      </div>
      {open && (
        <RequestReviewDialog onSubmit={submit} onClose={() => setOpen(false)} />
      )}
    </div>
  );
}
