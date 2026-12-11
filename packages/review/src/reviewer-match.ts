/** A verdict key: a login, or a transcribed `from` name. */
export interface VerdictKey {
  /** Key under which the verdict is recorded. */
  key: string;
  /** `true` when the key is a session `from` name rather than a login. */
  from: boolean;
}

/**
 * Tell whether a reviewer entry matches a verdict key.
 *
 * A reviewer entry prefixed with `@` names a GitHub login and matches a login
 * key case-insensitively; it never matches a `from` key. A bare display name
 * matches a `from` key case-insensitively after trimming both sides.
 *
 * @param reviewer - Reviewer entry from a review request.
 * @param key - Verdict key and whether it came from a session `from` name.
 * @returns `true` when the entry and key name the same person.
 */
export function matchesReviewer(reviewer: string, key: VerdictKey): boolean {
  if (reviewer.startsWith('@')) {
    return !key.from && reviewer.slice(1).toLowerCase() === key.key.toLowerCase();
  }
  return (
    key.from && reviewer.trim().toLowerCase() === key.key.trim().toLowerCase()
  );
}
