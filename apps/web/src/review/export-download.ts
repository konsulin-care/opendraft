/**
 * Response-to-reviewers export: last-export memory, response rendering and the
 * browser download.
 *
 * The export is download-only: no repository write and no GitHub call. The
 * markdown text is wrapped in a Blob, handed to an object URL and clicked
 * through a temporary anchor, so large documents never hit a URL length limit.
 */

import {
  applySelection,
  parseSessionFileName,
  renderResponse,
} from '@opendraft/review';
import type { ReviewSession, Thread } from '@opendraft/review';

/** Minimal synchronous storage used for the last export time. */
export interface ExportStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** One session offered in the export dialog. */
export interface ExportSessionEntry {
  /** Repository-relative path of the session file. */
  path: string;
  /** Compact UTC session timestamp, `YYYYMMDD-HHmmss`. */
  timestamp: string;
  /** Parsed session content. */
  session: ReviewSession;
}

/** Matches a compact UTC `YYYYMMDD-HHmmss` timestamp. */
const TIMESTAMP_PATTERN = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/;

/**
 * Storage key of the last export of one repository and manuscript.
 *
 * @param repo - Repository full name.
 * @param manuscript - Manuscript id.
 * @returns `od-review-export:<repo>:<manuscript>`.
 */
export function exportStorageKey(repo: string, manuscript: string): string {
  return `od-review-export:${repo}:${manuscript}`;
}

/**
 * Read the last export time from storage.
 *
 * @param storage - Storage holding the key.
 * @param key - Key returned by {@link exportStorageKey}.
 * @returns The parsed instant, or `null` when absent or invalid.
 */
export function readLastExport(storage: ExportStorage, key: string): Date | null {
  try {
    const raw = storage.getItem(key);
    if (raw === null) return null;
    const at = new Date(raw);
    return Number.isFinite(at.getTime()) ? at : null;
  } catch {
    return null;
  }
}

/**
 * Remember the export time of a repository and manuscript.
 *
 * @param storage - Storage holding the key.
 * @param key - Key returned by {@link exportStorageKey}.
 * @param at - Export instant, stored as an ISO timestamp.
 * @returns Nothing.
 */
export function writeLastExport(
  storage: ExportStorage,
  key: string,
  at: Date,
): void {
  try {
    storage.setItem(key, at.toISOString().replace(/\.\d{3}Z$/, 'Z'));
  } catch {
    // A blocked storage must not break the download.
  }
}

/**
 * Format a session timestamp for display.
 *
 * @param timestamp - `YYYYMMDD-HHmmss` or any date string.
 * @returns `YYYY-MM-DD HH:mm UTC`, or the input when it is not a compact stamp.
 */
export function formatSessionDate(timestamp: string): string {
  const match = TIMESTAMP_PATTERN.exec(timestamp);
  if (match === null) return timestamp;
  const [, year, month, day, hour, minute] = match;
  return `${year}-${month}-${day} ${hour}:${minute} UTC`;
}

/**
 * Browser localStorage, or an in-memory stand-in when it is unavailable.
 *
 * @returns A storage suitable for the last export time.
 */
export function browserStorage(): ExportStorage {
  try {
    return globalThis.localStorage;
  } catch {
    const memory = new Map<string, string>();
    return {
      getItem: (key) => memory.get(key) ?? null,
      setItem: (key, value) => {
        memory.set(key, value);
      },
    };
  }
}

/**
 * Login of the reviewer who wrote a session file.
 *
 * @param path - Repository path of the session file.
 * @returns The login, or `unknown` when the name is not a session file.
 */
export function sessionLogin(path: string): string {
  return parseSessionFileName(path)?.login ?? 'unknown';
}

/** Options for {@link buildResponseText}. */
export interface ResponseTextInput {
  /** Sessions of the manuscript. */
  sessions: readonly ExportSessionEntry[];
  /** Paths of the selected sessions. */
  selected: readonly string[];
  /** Folded threads of the manuscript. */
  threads: readonly Thread[];
  /** Manuscript block paths in reading order. */
  blockOrder: readonly string[];
  /** Optional document title. */
  title?: string;
}

/**
 * Render the response markdown of the selected sessions.
 *
 * @param input - Sessions, selection, threads, block order and title.
 * @returns Response markdown for the selected sessions.
 */
export function buildResponseText(input: ResponseTextInput): string {
  const chosenPaths = new Set(
    applySelection(input.sessions, input.selected).map((entry) => entry.path),
  );
  const sessions = input.sessions.filter((entry) => chosenPaths.has(entry.path));
  return renderResponse({
    threads: input.threads,
    sessions: sessions.map(({ path, session }) => ({ path, session })),
    blockOrder: input.blockOrder,
    ...(input.title === undefined ? {} : { title: input.title }),
  });
}

/**
 * Format a date as the compact UTC `YYYYMMDD` stamp used in export names.
 *
 * @param at - Instant to format.
 * @returns Eight-digit UTC date, e.g. `20260103`.
 */
export function utcDateStamp(at: Date): string {
  const year = String(at.getUTCFullYear()).padStart(4, '0');
  const month = String(at.getUTCMonth() + 1).padStart(2, '0');
  const day = String(at.getUTCDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

/** Audience segment of a response export file name. */
const REVIEWERS = 'reviewers';

/**
 * Build the file name of a response export.
 *
 * @param manuscript - Manuscript id, used verbatim in the name.
 * @param at - Export instant, formatted as UTC `YYYYMMDD`.
 * @returns `response-to-reviewers-<manuscript>-<YYYYMMDD>.md`.
 */
export function responseFileName(manuscript: string, at: Date): string {
  return `response-to-${REVIEWERS}-${manuscript}-${utcDateStamp(at)}.md`;
}

/**
 * Trigger a browser download of markdown text.
 *
 * Creates a `text/markdown` Blob, points a temporary anchor at its object URL,
 * clicks it and releases the URL again.
 *
 * @param name - File name offered to the browser.
 * @param text - Markdown content to download.
 * @returns Nothing; the download starts asynchronously in the browser.
 */
export function downloadMarkdown(name: string, text: string): void {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
