/**
 * Leave the transcribing review mode without dropping staged work.
 *
 * Stopping clears the staged source so later edits are attributed to the
 * writer again, but transcription may contain unsaved threads, so the review
 * is committed first. A failed save keeps the writer in transcribing with the
 * source intact.
 */

import { describeSaveFailure } from './ReviewSaveBar';
import type { EditorMode } from './editor-mode';
import type { UseReviewResult } from './use-review';

/** Review subset needed to stop transcribing. */
type StopReview = Pick<UseReviewResult, 'unsavedCount' | 'save' | 'setSessionMeta'>;

/**
 * Save staged review work, clear the transcription source and switch to editing.
 *
 * @param review - Review state providing the unsaved count, save and session meta.
 * @param setMode - Apply the shared review mode directly.
 * @returns Failure messages, or an empty array once the source is cleared.
 */
export async function stopTranscribing(
  review: StopReview,
  setMode: (mode: EditorMode) => void,
): Promise<string[]> {
  try {
    if (review.unsavedCount > 0) {
      const result = await review.save();
      if (!result.ok) return describeSaveFailure(result);
    }
  } catch {
    return ['Review save failed'];
  }
  review.setSessionMeta({ from: undefined });
  setMode('editing');
  return [];
}

export default stopTranscribing;
