import type { ReviewItem, ReviewSession, ThreadItem } from './session-io';
import { parseSessionFileName } from './session-file';

/** A session paired with the repository path it was read from. */
export interface SessionFileEntry {
  /** Repository-relative path of the session file. */
  path: string;
  /** Parsed session content. */
  session: ReviewSession;
}

/**
 * Narrow a review item to a thread definition.
 *
 * Responses carry `re` and may also carry an `id`, so the discriminator is the
 * absence of `re` rather than the presence of `id`.
 *
 * @param item - Thread or response item.
 * @returns `true` when the item defines a thread.
 */
function isThreadItem(item: ReviewItem): item is ThreadItem {
  return typeof (item as { re?: unknown }).re !== 'string';
}

/**
 * Read the optional id of a thread or identified response.
 *
 * @param item - Thread or response item.
 * @returns The id, or `undefined` when the item has none.
 */
function itemId(item: ReviewItem): string | undefined {
  const id = (item as { id?: unknown }).id;
  return typeof id === 'string' ? id : undefined;
}

/**
 * Count the Unicode code points of a string.
 *
 * @param text - Text to measure.
 * @returns Number of code points.
 */
function codePointLength(text: string): number {
  return Array.from(text).length;
}

/**
 * Validate one session file against the manuscript conventions.
 *
 * Checks that the file name parses, that thread and reply ids carry the
 * author's login prefix, that offsets are ordered and that an explicit quote
 * matches the offsets it claims to cover.
 *
 * @param path - Repository-relative path of the session file.
 * @param session - Parsed session to validate.
 * @returns Empty when valid, otherwise one message per problem.
 */
export function checkSession(path: string, session: ReviewSession): string[] {
  const errors: string[] = [];
  const fileName = parseSessionFileName(path);
  if (fileName === null) {
    errors.push(`${path}: file name is not a review session name`);
  }
  const login = fileName?.login;
  session.items.forEach((item, index) => {
    const id = itemId(item);
    if (id === undefined) {
      return;
    }
    const label = `${path}: item ${index} (${id})`;
    const kind = isThreadItem(item) ? 'thread' : 'reply';
    if (login !== undefined && !id.startsWith(`${login}-`)) {
      errors.push(`${label}: ${kind} id must start with "${login}-"`);
    }
    if (!isThreadItem(item)) {
      return;
    }
    if (item.start !== undefined && item.end !== undefined) {
      if (item.start > item.end) {
        errors.push(
          `${label}: start (${item.start}) must not be greater than end (${item.end})`,
        );
      } else if (
        item.exact !== undefined &&
        codePointLength(item.exact) !== item.end - item.start
      ) {
        errors.push(
          `${label}: exact has ${codePointLength(item.exact)} code points but end - start is ${item.end - item.start}`,
        );
      }
    }
  });
  return errors;
}

/**
 * Detect thread and reply ids defined more than once across a manuscript's
 * sessions. Thread roots and identified replies share one id space.
 *
 * @param sessions - Session files of one manuscript.
 * @returns Empty when ids are unique, otherwise one message per repeat.
 */
export function checkManuscriptIds(
  sessions: readonly SessionFileEntry[],
): string[] {
  const errors: string[] = [];
  const seen = new Map<string, string>();
  for (const entry of sessions) {
    for (const item of entry.session.items) {
      const id = itemId(item);
      if (id === undefined) {
        continue;
      }
      const previous = seen.get(id);
      if (previous === undefined) {
        seen.set(id, entry.path);
      } else {
        errors.push(`id ${id} defined in both ${previous} and ${entry.path}`);
      }
    }
  }
  return errors;
}
