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

import { useOptionalReviewContext } from './review-context';
import { RequestReviewDialog } from './RequestReviewDialog';

const BAR = 'flex items-center justify-end gap-2';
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

  return (
    <div data-testid="round-bar" className={BAR}>
      <button type="button" className={BUTTON} onClick={() => setOpen(true)}>
        Request review
      </button>
      {open && (
        <RequestReviewDialog onSubmit={submit} onClose={() => setOpen(false)} />
      )}
    </div>
  );
}
