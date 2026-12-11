/**
 * Review round bar shown above the thread list.
 *
 * Hosts the transcription strip. Outside a ReviewProvider the bar renders
 * nothing, so the thread panel keeps working in contexts that carry no review
 * state.
 */

import type { ReactNode } from 'react';

import { useOptionalReviewContext } from './review-context';
import { openTranscribeDialog } from './TranscribeHost';
import type { UseReviewResult } from './use-review';

const BAR = 'flex flex-col gap-2';
const STRIP =
  'w-full rounded-md bg-amber-100 px-3 py-1.5 text-left text-xs font-medium text-amber-800 hover:bg-amber-500/20';

/** Props for {@link RoundSections}. */
interface RoundSectionsProps {
  /** Shared review state and actions. */
  review: UseReviewResult;
}

/**
 * Transcription panel above the actions.
 *
 * Remains available without a review round.
 *
 * @param props - Review state.
 * @returns The transcription strip.
 */
function RoundSections({ review }: RoundSectionsProps): ReactNode {
  return <TranscribeStrip review={review} />;
}

/**
 * Attribution strip of the transcribing mode.
 *
 * Shows who the feedback is attributed to and reopens the source dialog, where
 * renaming and stopping live, so the strip stays a single clickable line.
 *
 * @param props - Review state carrying the staged source.
 * @returns The strip, or null while the review is not transcribing.
 */
function TranscribeStrip({ review }: { review: UseReviewResult }): ReactNode {
  const from = review.sessionMeta.from;

  if (from === undefined) return null;

  return (
    <button
      type="button"
      data-testid="transcribe-strip"
      className={STRIP}
      onClick={() => openTranscribeDialog()}
    >
      Transcribing feedback from {from} ›
    </button>
  );
}

/**
 * Bar above the review thread list with the transcription control.
 *
 * Hosts only the transcribe strip, so the bar renders nothing and adds no gap
 * while no transcription source is staged.
 *
 * @returns The bar, or null when no source is staged or no ReviewProvider is mounted.
 */
export function RoundBar(): ReactNode {
  const review = useOptionalReviewContext();

  if (review === null || review.sessionMeta.from === undefined) return null;

  return (
    <div data-testid="round-bar" className={BAR}>
      <RoundSections review={review} />
    </div>
  );
}
