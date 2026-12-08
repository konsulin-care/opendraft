/**
 * Flush a local review draft into a review session file in the workspace.
 *
 * The draft is validated with the review engine before anything is written, so
 * an invalid draft never produces a session file and is never cleared. A valid
 * draft becomes `<manuscriptDir>/_review/<YYYYMMDD-HHmmss>-<login>.yml` and the
 * draft storage is emptied afterwards.
 */

import {
  checkSession,
  serializeSession,
  sessionFilePath,
} from '@opendraft/review';
import type { WorkspaceAdapter } from '@opendraft/workspace';

import { createReviewDraftStore } from './draft-store';
import type { DraftStorage } from './draft-store';
import { clearSessionMeta, readSessionMeta, withSessionMeta } from './session-meta';

/** Inputs of {@link flushReviewDraft}. */
export interface FlushReviewDraftOptions {
  /** Workspace that receives the session file. */
  workspace: WorkspaceAdapter;
  /** Storage holding the persisted draft. */
  storage: DraftStorage;
  /** Storage key of the draft, usually from `reviewDraftStorageKey`. */
  key: string;
  /** Manuscript directory, e.g. `manuscripts/paper`. */
  manuscriptDir: string;
  /** GitHub login of the session author; prefixes item ids. */
  login: string;
  /** Default base commit SHA of the flushed session. */
  base: string;
  /** Save instant, either a date or a clock. Defaults to now. */
  now?: Date | (() => Date);
}

/**
 * Resolve the save instant from a date or clock.
 *
 * @param now - Fixed date, clock, or undefined for the current time.
 * @returns The instant used for the session file name and draft defaults.
 */
function resolveNow(now: Date | (() => Date) | undefined): Date {
  if (now === undefined) return new Date();
  return now instanceof Date ? now : now();
}

/**
 * Write the loaded draft as a review session file and clear the draft.
 *
 * Nothing is written for an empty draft. A session that fails `checkSession`
 * makes the flush throw before any write or clear happens.
 *
 * @param options - Workspace, draft storage, manuscript, author and instant.
 * @returns Repository-relative path of the written file, or null when empty.
 */
export async function flushReviewDraft(
  options: FlushReviewDraftOptions,
): Promise<string | null> {
  const now = resolveNow(options.now);
  const store = await createReviewDraftStore(options.storage, options.key, {
    login: options.login,
    base: options.base,
    now: () => now,
  }).load();

  const meta = await readSessionMeta(options.storage, options.key);
  const session = withSessionMeta(store.toSession(), meta);
  if (session.items.length === 0 && session.request === undefined) return null;

  const path = sessionFilePath(options.manuscriptDir, now, options.login);
  const errors = checkSession(path, session);
  if (errors.length > 0) {
    throw new Error(`Invalid review session: ${errors.join('; ')}`);
  }

  await options.workspace.writeFile(path, serializeSession(session));
  await clearSessionMeta(options.storage, options.key);
  await store.clear();
  return path;
}
