/**
 * Free-text search over review threads.
 *
 * The review panel narrows its list with a single query that matches the
 * comment, every reply, the suggested replacement and the quoted exact text.
 * Matching is a case-insensitive substring test; a blank query keeps every
 * thread.
 */

import type { Thread } from '@opendraft/review';

import { ANONYMOUS_LABEL } from './author-avatar';
import { LOCAL_HANDLE } from './review-identity';
import { headerLabel } from './review-panel-rows';

/**
 * Collect the searchable text of a thread.
 *
 * @param thread - Thread whose comment, replies and suggestion are searched.
 * @returns Lower-cased haystacks of the thread, in no particular order.
 */
function haystacks(thread: Thread): string[] {
  const values: string[] = [thread.author];
  if (thread.author === LOCAL_HANDLE) values.push(ANONYMOUS_LABEL);
  if (thread.from !== undefined) values.push(thread.from);
  if (thread.comment !== undefined) values.push(thread.comment);
  if (thread.replace !== undefined) values.push(thread.replace);
  if (thread.exact !== undefined) values.push(thread.exact);
  if (thread.file !== undefined) values.push(headerLabel(thread.file));
  for (const reply of thread.replies) {
    values.push(reply.author);
    if (reply.comment !== undefined) values.push(reply.comment);
  }
  return values.map((value) => value.toLowerCase());
}

/**
 * Test a thread against the panel's free-text query.
 *
 * @param thread - Thread being tested.
 * @param query - Raw search text; blank matches every thread.
 * @returns True when the query occurs case-insensitively in the thread text.
 */
export function matchesThreadQuery(thread: Thread, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  return haystacks(thread).some((value) => value.includes(needle));
}
