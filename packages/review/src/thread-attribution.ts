import type { ReviewSession, ThreadItem } from './session-io';
import type { Thread } from './threads';

/**
 * Resolve the person a session's feedback is attributed to.
 *
 * A session-level `from` marks transcribed feedback, so the session's threads
 * belong to that person rather than to the GitHub login in the file name.
 *
 * @param session - Session that defined the thread.
 * @returns The transcribed source name, or `undefined` when the session author
 * is the original source.
 */
export function threadAttribution(
  session: Pick<ReviewSession, 'from'>,
): string | undefined {
  return session.from;
}

/** Session data needed to create the thread a review item defines. */
export interface ThreadSource {
  /** GitHub login of the session author. */
  author: string;
  /** Person whose transcribed feedback the session records, when not the author. */
  from?: string;
  /** Default base commit SHA for items in the session. */
  base: string;
}

/**
 * Copy the anchor fields of a thread item onto a thread.
 *
 * @param thread - Thread receiving the anchor.
 * @param item - Item declaring the anchor fields.
 * @returns Nothing.
 */
function copyAnchor(thread: Thread, item: ThreadItem): void {
  if (item.file !== undefined) thread.file = item.file;
  if (item.start !== undefined) thread.start = item.start;
  if (item.end !== undefined) thread.end = item.end;
  if (item.exact !== undefined) thread.exact = item.exact;
  if (item.prefix !== undefined) thread.prefix = item.prefix;
  if (item.suffix !== undefined) thread.suffix = item.suffix;
  if (item.comment !== undefined) thread.comment = item.comment;
  if (item.replace !== undefined) thread.replace = item.replace;
}

/**
 * Build the thread a session item defines, including its attribution.
 *
 * @param item - Thread item from a review session.
 * @param source - Session data such as author, transcribed source and base.
 * @returns A freshly folded thread in its initial open state.
 */
export function toThread(item: ThreadItem, source: ThreadSource): Thread {
  const thread: Thread = {
    id: item.id,
    author: source.author,
    kind: item.replace !== undefined ? 'suggestion' : 'comment',
    base: item.base ?? source.base,
    at: item.at,
    state: 'open',
    revisions: [],
    replies: [],
  };
  if (source.from !== undefined) thread.from = source.from;
  copyAnchor(thread, item);
  return thread;
}
