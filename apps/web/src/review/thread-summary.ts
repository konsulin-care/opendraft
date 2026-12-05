/**
 * Compact one-line summaries of review threads for the sidebar list.
 *
 * A suggestion becomes `Insert "y"`, `Delete "x"` or `Replace "x" → "y"`,
 * with each quoted part truncated to {@link SUMMARY_LIMIT} code points plus an
 * ellipsis. A comment simply shows its comment text.
 */

import type { Thread } from '@opendraft/review';

/** Maximum number of code points kept per quoted part before truncation. */
export const SUMMARY_LIMIT = 40;

/** Character appended to a truncated quoted part. */
export const ELLIPSIS = '…';

/**
 * Truncate text to a number of code points, appending an ellipsis.
 *
 * @param text - Text to shorten.
 * @param limit - Maximum kept code points.
 * @returns The text unchanged when short enough, otherwise its prefix plus `…`.
 */
export function truncate(text: string, limit: number = SUMMARY_LIMIT): string {
  const codePoints = Array.from(text);
  if (codePoints.length <= limit) return text;
  return `${codePoints.slice(0, limit).join('')}${ELLIPSIS}`;
}

/** Thread fields the summary depends on. */
export type SummaryThread = Pick<Thread, 'kind' | 'exact' | 'replace' | 'comment'>;

/**
 * Build the compact summary line of a thread.
 *
 * Suggestions describe the change (insertion, deletion or replacement) and
 * comments return their comment text.
 *
 * @param thread - Thread to summarize.
 * @returns The one-line summary.
 */
export function summarizeThread(thread: SummaryThread): string {
  if (thread.kind !== 'suggestion') return thread.comment ?? '';
  const exact = thread.exact ?? '';
  const replace = thread.replace ?? '';
  if (exact === '') return `Insert "${truncate(replace)}"`;
  if (replace === '') return `Delete "${truncate(exact)}"`;
  return `Replace "${truncate(exact)}" → "${truncate(replace)}"`;
}
