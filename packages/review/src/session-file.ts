import { formatUtcTimestamp } from './timestamp';

/** Number of random base36 characters appended to an item id. */
const ITEM_ID_SUFFIX_LENGTH = 4;

/** Matches `_review/<YYYYMMDD-HHmmss>-<login>.yml` file names. */
const SESSION_FILE_PATTERN = /^(\d{8}-\d{6})-(.+)\.yml$/;

/** Parsed parts of a review session file name. */
export interface SessionFileName {
  /** Compact UTC timestamp, `YYYYMMDD-HHmmss`. */
  timestamp: string;
  /** GitHub login of the session author. */
  login: string;
}

/**
 * Build the repository path of a review session file.
 *
 * @param manuscriptDir - Manuscript directory, with or without a trailing slash.
 * @param date - Session creation instant.
 * @param login - GitHub login of the session author.
 * @returns Path `<manuscriptDir>/_review/<timestamp>-<login>.yml`.
 */
export function sessionFilePath(
  manuscriptDir: string,
  date: Date,
  login: string,
): string {
  const trimmed = manuscriptDir.replace(/\/+$/, '');
  return `${trimmed}/_review/${formatUtcTimestamp(date)}-${login}.yml`;
}

/**
 * Parse a review session file path or name.
 *
 * @param path - File path or bare file name.
 * @returns Timestamp and login, or `null` when the name is not a session file.
 */
export function parseSessionFileName(path: string): SessionFileName | null {
  const base = path.split('/').pop() ?? '';
  const match = SESSION_FILE_PATTERN.exec(base);
  if (match === null) {
    return null;
  }
  return { timestamp: match[1], login: match[2] };
}

/**
 * Create a unique review item id of the form `<login>-<4 base36 chars>`.
 *
 * @param login - GitHub login of the item author.
 * @param random - Random source returning values in `[0, 1)`.
 * @param taken - Ids already used in the manuscript; the result avoids them.
 * @returns A fresh item id.
 */
export function newItemId(
  login: string,
  random: () => number = Math.random,
  taken: ReadonlySet<string> = new Set(),
): string {
  for (;;) {
    let suffix = '';
    for (let index = 0; index < ITEM_ID_SUFFIX_LENGTH; index += 1) {
      suffix += Math.floor(random() * 36).toString(36);
    }
    const candidate = `${login}-${suffix}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
}
