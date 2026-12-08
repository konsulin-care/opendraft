/**
 * Mention autocomplete for review comments.
 *
 * Typing `@` starts a partial GitHub login. {@link mentionQuery} reads that
 * partial login from the text and caret position, and {@link completeMention}
 * narrows a participant list to the logins matching it. The composer uses both
 * to suggest colleagues while a comment is written.
 */

import type { ReviewRound, Thread } from '@opendraft/review';

/** Characters allowed in a partial login, matching the GitHub login pattern. */
const LOGIN_CHAR = /[A-Za-z0-9-]/;

/** Characters that may not directly precede the `@` of a mention. */
const MENTION_BREAK = /[\w@]/;

/**
 * Read the partial login of the mention at the caret.
 *
 * The caret is the number of characters before the cursor. A mention starts at
 * an `@` that is not part of an email or a longer word; the partial login is
 * the run of login characters between that `@` and the caret. An `@` directly
 * before the caret therefore yields an empty query.
 *
 * @param text - Comment text being edited.
 * @param caret - Caret position, counted in characters before the cursor.
 * @returns The partial login, possibly empty, or null outside a mention.
 */
export function mentionQuery(text: string, caret: number): string | null {
  if (caret < 0 || caret > text.length) return null;
  let start = caret;
  while (start > 0) {
    const previous = text[start - 1] ?? '';
    if (!LOGIN_CHAR.test(previous)) break;
    start -= 1;
  }
  if (start === 0 || text[start - 1] !== '@') return null;
  if (start >= 2) {
    const before = text[start - 2] ?? '';
    if (MENTION_BREAK.test(before)) return null;
  }
  return text.slice(start, caret);
}

/**
 * List the participants a mention query completes to.
 *
 * Matching is case-insensitive prefix matching on the login. The viewer is
 * never suggested, duplicates are dropped case-insensitively and the first
 * spelling of a login wins. An empty query lists every participant.
 *
 * @param participants - Logins that may be mentioned, in display order.
 * @param query - Partial login after the `@`.
 * @param me - Login of the viewer, excluded from the result.
 * @returns Suggested logins in participant order.
 */
export function completeMention(
  participants: readonly string[],
  query: string,
  me: string,
): string[] {
  const wanted = query.toLowerCase();
  const viewer = me.toLowerCase();
  const seen = new Set<string>();
  const result: string[] = [];
  for (const participant of participants) {
    const key = participant.toLowerCase();
    if (key === viewer || seen.has(key)) continue;
    seen.add(key);
    if (key.startsWith(wanted)) result.push(participant);
  }
  return result;
}

/**
 * Insert a picked login in place of the mention being completed.
 *
 * The `@` and the partial login before the caret are replaced by `@login ` and
 * the caret is placed after the inserted space.
 *
 * @param text - Comment text being edited.
 * @param caret - Caret position, counted in characters before the cursor.
 * @param login - Login that was picked.
 * @param queryLength - Length of the partial login being completed.
 * @returns The new text and caret position.
 */
export function insertMention(
  text: string,
  caret: number,
  login: string,
  queryLength: number,
): { text: string; caret: number } {
  const start = Math.max(0, caret - queryLength - 1);
  const inserted = `@${login} `;
  return {
    text: `${text.slice(0, start)}${inserted}${text.slice(caret)}`,
    caret: start + inserted.length,
  };
}

/**
 * Collect the logins a comment may suggest mentioning.
 *
 * Thread and reply authors come first, then the reviewers named by the latest
 * round start. Reviewers are either `@login` entries, whose leading `@` is
 * stripped, or plain display names, which are skipped because they are not
 * mentionable. Duplicates are dropped case-insensitively, keeping the first
 * spelling.
 *
 * @param threads - Folded threads of the manuscript.
 * @param rounds - Rounds of the manuscript in ascending start order.
 * @returns Participant logins in suggestion order.
 */
export function mentionParticipants(
  threads: readonly Thread[],
  rounds: readonly ReviewRound[],
): string[] {
  const logins = new Map<string, string>();
  const add = (login: string): void => {
    const key = login.toLowerCase();
    if (!logins.has(key)) logins.set(key, login);
  };
  for (const thread of threads) {
    add(thread.author);
    for (const reply of thread.replies) add(reply.author);
  }
  const latest = rounds[rounds.length - 1];
  for (const reviewer of latest?.reviewers ?? []) {
    if (reviewer.startsWith('@')) add(reviewer.slice(1));
  }
  return [...logins.values()];
}
