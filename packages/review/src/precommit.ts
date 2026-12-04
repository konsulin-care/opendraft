import { checkAppendOnly } from './append-only';
import { checkSession } from './session-check';
import { parseSession } from './session-io';
import type { ReviewSession, SessionParseError } from './session-io';
import { parseSessionFileName } from './session-file';

/** Matches repository paths inside a `_review/` directory. */
const REVIEW_PATH_PATTERN = /(?:^|\/)_review\/[^/]+\.yml$/;

/** One file change proposed for a commit. */
export interface PreCommitChange {
  /** Repository-relative path of the changed file. */
  path: string;
  /** Content that was previously committed, or `null` for a new file. */
  previous: string | null;
  /** Content that is about to be committed. */
  next: string;
}

/** Result of validating a set of changes before commit. */
export interface PreCommitResult {
  /** `true` when every reviewed session file is committable. */
  success: boolean;
  /** One message per problem; empty when `success` is `true`. */
  errors: string[];
}

/**
 * Decide whether a repository path is a review session file path.
 *
 * Only files directly inside a `_review/` directory with a `.yml` extension
 * are validated; everything else is left untouched.
 *
 * @param path - Repository-relative path.
 * @returns `true` when the path looks like a review session file.
 */
function isReviewPath(path: string): boolean {
  return REVIEW_PATH_PATTERN.test(path);
}

/**
 * Render parse errors for one file, each prefixed with its path.
 *
 * @param path - Repository-relative path being parsed.
 * @param errors - Field-level parse errors.
 * @returns Messages ready to report.
 */
function parseMessages(
  path: string,
  errors: readonly SessionParseError[],
): string[] {
  return errors.map((error) => `${path}: ${error.path}: ${error.message}`);
}

/**
 * Parse one side of a change, reporting failures as path-prefixed messages.
 *
 * @param path - Repository-relative path being parsed.
 * @param text - YAML content to parse.
 * @param errors - Accumulator for error messages.
 * @returns The parsed session, or `null` when parsing failed.
 */
function parseSide(
  path: string,
  text: string,
  errors: string[],
): ReviewSession | null {
  const parsed = parseSession(text);
  if (!parsed.ok) {
    errors.push(...parseMessages(path, parsed.errors));
    return null;
  }
  return parsed.session;
}

/**
 * Validate a single review session change.
 *
 * Runs schema parsing on both sides, the session conventions, the committer
 * ownership rule, and the append-only rule for files that were already sent.
 *
 * @param change - File change to validate.
 * @param committerLogin - GitHub login of the person committing.
 * @param errors - Accumulator for error messages.
 */
function checkChange(
  change: PreCommitChange,
  committerLogin: string,
  errors: string[],
): void {
  const { path } = change;
  const next = parseSide(path, change.next, errors);
  if (next === null) {
    return;
  }
  errors.push(...checkSession(path, next));

  const fileName = parseSessionFileName(path);
  const fileLogin = fileName?.login;
  if (fileLogin !== undefined && fileLogin !== committerLogin) {
    if (fileLogin.toLowerCase() !== committerLogin.toLowerCase()) {
      errors.push(
        `${path}: session belongs to "${fileLogin}" but committer is "${committerLogin}"`,
      );
    }
  }

  if (change.previous === null) {
    return;
  }
  const previous = parseSide(path, change.previous, errors);
  if (previous === null) {
    return;
  }
  errors.push(
    ...checkAppendOnly(previous, next).map((error) => `${path}: ${error}`),
  );
}

/**
 * Validate every review session file in a set of changes before commit.
 *
 * Pure: callers read the files and pass their previous and next contents. Only
 * paths matching `/_review/*.yml` are checked; other changes are ignored.
 *
 * @param changes - File changes proposed for the commit.
 * @param committerLogin - GitHub login of the person committing.
 * @returns `success` plus one message per problem found.
 */
export function preCommitReview(
  changes: readonly PreCommitChange[],
  committerLogin: string,
): PreCommitResult {
  const errors: string[] = [];
  for (const change of changes) {
    if (!isReviewPath(change.path)) {
      continue;
    }
    checkChange(change, committerLogin, errors);
  }
  return { success: errors.length === 0, errors };
}
