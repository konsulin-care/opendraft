import type { ReviewRound } from './rounds';

/** A review session considered for the response export. */
export interface ExportSession {
  /** Repository path of the session file. */
  path: string;
  /**
   * Session instant, either a `Date` or the UTC `YYYYMMDD-HHmmss` file
   * timestamp written into the session file name.
   */
  timestamp: Date | string;
}

/** Matches a compact UTC `YYYYMMDD-HHmmss` timestamp. */
const TIMESTAMP_PATTERN = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/;

/**
 * Convert a session timestamp into epoch milliseconds.
 *
 * @param timestamp - `Date` or `YYYYMMDD-HHmmss` string.
 * @returns Epoch milliseconds, or `NaN` when the value cannot be parsed.
 */
function toEpochMs(timestamp: Date | string): number {
  if (timestamp instanceof Date) {
    return timestamp.getTime();
  }
  const match = TIMESTAMP_PATTERN.exec(timestamp);
  if (match === null) {
    return Date.parse(timestamp);
  }
  return Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6]),
  );
}

/**
 * Select the sessions exported by default: every session created after the
 * user's last export, or all sessions when there was no previous export.
 *
 * @param sessions - Candidate sessions, in any order.
 * @param lastExportAt - Instant of the previous export, or `null` for none.
 * @returns Paths of the sessions to export, in input order.
 */
export function defaultExportSelection(
  sessions: readonly ExportSession[],
  lastExportAt: Date | null,
): string[] {
  if (lastExportAt === null) {
    return sessions.map((session) => session.path);
  }
  const cutoff = lastExportAt.getTime();
  return sessions
    .filter((session) => {
      const at = toEpochMs(session.timestamp);
      return Number.isFinite(at) && at > cutoff;
    })
    .map((session) => session.path);
}

/**
 * Select the sessions belonging to one review round.
 *
 * @param sessions - Candidate sessions, in any order.
 * @param round - Round whose session paths are selected.
 * @returns Paths of the candidate sessions in the round, in input order.
 */
export function roundExportSelection(
  sessions: readonly ExportSession[],
  round: ReviewRound,
): string[] {
  const inRound = new Set(round.sessions);
  return sessions
    .filter((session) => inRound.has(session.path))
    .map((session) => session.path);
}

/**
 * Narrow sessions to the set the user explicitly selected.
 *
 * @param sessions - Candidate sessions, in any order.
 * @param selectedPaths - Paths chosen in the export dialog.
 * @returns The selected sessions, in input order.
 */
export function applySelection(
  sessions: readonly ExportSession[],
  selectedPaths: readonly string[],
): ExportSession[] {
  const selected = new Set(selectedPaths);
  return sessions.filter((session) => selected.has(session.path));
}
