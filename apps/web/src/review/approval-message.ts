/**
 * Annotated tag message for an approved review round.
 *
 * The message records which round and pull request were approved and lists the
 * latest verdict of every reviewer. A verdict key that came from a session
 * `from` name is marked as transcribed by the session author so the tag keeps
 * the attribution of the original reviewer.
 */

import type { ReviewVerdict } from '@opendraft/review';

/** Inputs of {@link approvalTagMessage}. */
export interface ApprovalTagMessageInput {
  /** Version tag the message annotates, e.g. `v1.2.0`. */
  version: string;
  /** One-based round number that was approved. */
  roundIndex: number;
  /** Pull request number the round was merged through. */
  pull: number;
  /** Latest verdict per reviewer login or transcribed `from` name. */
  verdicts: Readonly<Record<string, ReviewVerdict>>;
  /** Login of the person who transcribed each `from` name, when transcribed. */
  transcribers?: Readonly<Record<string, string>>;
}

/**
 * Build the annotated tag message of an approved round.
 *
 * The first line names the round and pull request. Each verdict follows on its
 * own line as `<name>: <verdict>`, with ` (transcribed by <login>)` appended
 * for entries that came from a transcribed session.
 *
 * @param input - Version, round, pull request and verdict attribution.
 * @returns The multi-line tag message.
 */
export function approvalTagMessage(input: ApprovalTagMessageInput): string {
  const { version, roundIndex, pull, verdicts, transcribers } = input;
  const lines = [`Round ${roundIndex} approved via PR #${pull}`, '', version, ''];
  for (const [name, verdict] of Object.entries(verdicts)) {
    const transcriber = transcribers?.[name];
    const suffix = transcriber === undefined ? '' : ` (transcribed by ${transcriber})`;
    lines.push(`${name}: ${verdict}${suffix}`);
  }
  return lines.join('\n');
}
