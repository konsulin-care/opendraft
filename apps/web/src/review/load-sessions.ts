/**
 * Load and validate the review session files of one manuscript.
 *
 * Sessions live under `<manuscriptDir>/_review/` as
 * `<YYYYMMDD-HHmmss>-<login>.yml`. Invalid files are skipped and reported so a
 * single bad file never breaks the review reader.
 */

import type { WorkspaceAdapter } from '@opendraft/workspace';
import {
  checkManuscriptIds,
  checkSession,
  parseSession,
  parseSessionFileName,
} from '@opendraft/review';
import type {
  ParseSessionResult,
  ReviewSession,
  SessionFileEntry,
} from '@opendraft/review';

/** Maximum number of parsed session texts kept in the memo cache. */
export const PARSE_CACHE_LIMIT = 500;

/** A valid session file with the metadata parsed from its name. */
export interface LoadedReviewSession {
  /** Repository-relative path of the session file. */
  path: string;
  /** GitHub login of the session author. */
  login: string;
  /** Compact UTC timestamp, `YYYYMMDD-HHmmss`. */
  timestamp: string;
  /** Parsed and validated session content. */
  session: ReviewSession;
}

/** One skipped or invalid session file with its validation messages. */
export interface ReviewSessionError {
  /** Path the messages belong to, or the `_review` directory for cross-file problems. */
  path: string;
  /** Human-readable validation messages. */
  messages: string[];
}

/** Result of loading a manuscript's review sessions. */
export interface LoadedReviewSessions {
  /** Valid sessions, ordered by file name (chronological). */
  sessions: LoadedReviewSession[];
  /** Files that were skipped or carry manuscript-level problems. */
  errors: ReviewSessionError[];
}

/** Memoized `parseSession` results keyed by raw file content. */
const parseCache = new Map<string, ParseSessionResult>();

/**
 * Parse session text through a bounded, content-keyed memo cache.
 *
 * Identical file content (for example the same session present on several
 * branches) is parsed only once. The cache evicts the oldest entry past
 * {@link PARSE_CACHE_LIMIT}.
 *
 * @param text - Raw YAML file content.
 * @returns The cached or freshly computed parse result.
 */
function parseCached(text: string): ParseSessionResult {
  const cached = parseCache.get(text);
  if (cached !== undefined) {
    parseCache.delete(text);
    parseCache.set(text, cached);
    return cached;
  }
  const result = parseSession(text);
  if (parseCache.size >= PARSE_CACHE_LIMIT) {
    const oldest = parseCache.keys().next().value;
    if (oldest !== undefined) {
      parseCache.delete(oldest);
    }
  }
  parseCache.set(text, result);
  return result;
}

/**
 * Turn field-level parse errors into readable validation messages.
 *
 * @param errors - Parse errors from `parseSession`.
 * @returns One message per field.
 */
function describeParseErrors(
  errors: readonly { path: string; message: string }[],
): string[] {
  return errors.map((error) => `${error.path}: ${error.message}`);
}

/**
 * Normalize a manuscript directory to a path without trailing slashes.
 *
 * @param manuscriptDir - Manuscript directory, with or without a trailing slash.
 * @returns The directory path without a trailing slash.
 */
function normalizeDir(manuscriptDir: string): string {
  return manuscriptDir.replace(/\/+$/, '');
}

/**
 * Check whether a file name is a YAML session file.
 *
 * @param name - Bare file name listed from the `_review` directory.
 * @returns `true` for `.yml` and `.yaml` files.
 */
function isYamlFile(name: string): boolean {
  return name.endsWith('.yml') || name.endsWith('.yaml');
}

/**
 * Load every review session file of a manuscript.
 *
 * Lists `<manuscriptDir>/_review`, reads each YAML file, validates it with
 * `parseSession`, `checkSession` and `checkManuscriptIds`, and returns the
 * valid sessions alongside the reported problems. Invalid files are skipped.
 *
 * @param workspace - Workspace adapter to read from.
 * @param manuscriptDir - Manuscript directory containing `_review`.
 * @returns Valid sessions with login and timestamp, plus per-path errors.
 */
export async function loadReviewSessions(
  workspace: WorkspaceAdapter,
  manuscriptDir: string,
): Promise<LoadedReviewSessions> {
  const reviewDir = `${normalizeDir(manuscriptDir)}/_review`;
  const names = (await workspace.listFiles(reviewDir)).filter(isYamlFile).sort();
  const sessions: LoadedReviewSession[] = [];
  const errors: ReviewSessionError[] = [];
  const entries: SessionFileEntry[] = [];

  for (const name of names) {
    const path = `${reviewDir}/${name}`;
    const text = await workspace.readFile(path);
    if (text === null) {
      continue;
    }
    const parsed = parseCached(text);
    if (!parsed.ok) {
      errors.push({ path, messages: describeParseErrors(parsed.errors) });
      continue;
    }
    const messages = checkSession(path, parsed.session);
    const fileName = parseSessionFileName(path);
    if (messages.length > 0 || fileName === null) {
      errors.push({
        path,
        messages:
          messages.length > 0
            ? messages
            : [`${path}: file name is not a review session name`],
      });
      continue;
    }
    entries.push({ path, session: parsed.session });
    sessions.push({
      path,
      login: fileName.login,
      timestamp: fileName.timestamp,
      session: parsed.session,
    });
  }

  const crossFileErrors = checkManuscriptIds(entries);
  if (crossFileErrors.length > 0) {
    errors.push({ path: reviewDir, messages: crossFileErrors });
  }

  return { sessions, errors };
}
