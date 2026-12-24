/**
 * Flush a local review draft into a review session file in the workspace.
 *
 * Accepted suggestions are spliced into their manuscript files first, so the
 * text and the session file land in the same save commit. The draft is
 * validated with the review engine before anything is written, so an invalid
 * or outdated draft never produces a session file and is never cleared. A
 * valid draft becomes
 * `<manuscriptDir>/_review/<YYYYMMDD-HHmmss>-<login>.yml` and the draft
 * storage is emptied afterwards.
 */

import {
  anchorAcrossFiles,
  authorityDecider,
  checkSession,
  cpSlice,
  foldThreads,
  serializeSession,
  sessionFilePath,
} from '@opendraft/review';
import type { Thread } from '@opendraft/review';
import type { WorkspaceAdapter } from '@opendraft/workspace';

import { readManuscriptFiles } from './apply-accept';
import { createReviewDraftStore } from './draft-store';
import type { DraftStorage, ReviewDraftStore } from './draft-store';
import { loadReviewSessions } from './load-sessions';
import { planReviewSave } from './save-plan';
import type { CurrentAnchor } from './save-plan';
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
 * Fold the committed review sessions of the manuscript into their threads.
 *
 * Only committed sessions contribute, so a suggestion accepted by the draft
 * being flushed is still open here and reaches the save planner as accepted.
 *
 * @param options - Workspace, manuscript directory and author login.
 * @returns Folded threads of the committed sessions.
 */
async function committedThreads(
  options: FlushReviewDraftOptions,
): Promise<Thread[]> {
  const loaded = await loadReviewSessions(options.workspace, options.manuscriptDir);
  const sessions = loaded.sessions.map((entry) => ({
    path: entry.path,
    session: entry.session,
    origin: entry.origin,
  }));
  const decider = authorityDecider({ login: options.login, canPush: true });
  return foldThreads(sessions, decider).threads;
}

/**
 * Resolve suggestion anchors that are still in place or moved to a new spot.
 *
 * Outdated and orphaned anchors are left out, so the save planner falls back
 * to the stored range and refuses the splice as outdated instead of replacing
 * unrelated current text.
 *
 * @param threads - Committed threads of the manuscript.
 * @param files - Current manuscript text per relative file path.
 * @returns Current anchor per usable suggestion thread id.
 */
function usableAnchors(
  threads: readonly Thread[],
  files: Map<string, string>,
): Map<string, CurrentAnchor> {
  const anchors = new Map<string, CurrentAnchor>();
  for (const thread of threads) {
    if (thread.kind !== 'suggestion' || thread.start === undefined) continue;
    const result = anchorAcrossFiles(thread, files);
    if (result.status !== 'in-place' && result.status !== 'moved') continue;
    if (result.start === undefined || result.end === undefined) continue;
    const file = result.file ?? thread.file;
    const text = file === undefined ? undefined : files.get(file);
    const anchor: CurrentAnchor = { start: result.start, end: result.end };
    if (file !== undefined) anchor.file = file;
    if (text !== undefined) anchor.exact = cpSlice(text, result.start, result.end);
    anchors.set(thread.id, anchor);
  }
  return anchors;
}

/**
 * Splice the draft's accepted suggestions into their manuscript files.
 *
 * @param options - Workspace, manuscript and author of the draft.
 * @param store - Loaded draft store holding the decisions.
 * @param dir - Normalized manuscript directory without a trailing slash.
 * @param now - Save instant used to plan the session.
 * @returns Nothing; throws when the plan has conflicts or outdated items.
 */
async function applyAcceptedChanges(
  options: FlushReviewDraftOptions,
  store: ReviewDraftStore,
  dir: string,
  now: Date,
): Promise<void> {
  const threads = await committedThreads(options);
  const files = await readManuscriptFiles(options.workspace, dir);
  const plan = planReviewSave({
    draft: {
      items: store.items(),
      replies: store.replies(),
      decisions: store.decisions(),
      revisions: store.revisions(),
      retractions: store.retractions(),
    },
    threads,
    files,
    anchors: usableAnchors(threads, files),
    manuscriptDir: options.manuscriptDir,
    login: options.login,
    base: options.base,
    now,
    takenIds: new Set(threads.map((thread) => thread.id)),
  });
  if (!plan.ok) {
    const ids = [...plan.conflicts, ...(plan.outdated ?? [])];
    throw new Error(`Cannot apply accepted suggestions: ${ids.join(', ')}`);
  }
  if (plan.textChanges === null) return;
  for (const [file, text] of plan.textChanges) {
    await options.workspace.writeFile(`${dir}/${file}`, text);
  }
}

/**
 * Write the loaded draft as a review session file and clear the draft.
 *
 * Accepted suggestions are spliced into the manuscript files before the
 * session file is written. Nothing is written for an empty draft. A session
 * that fails `checkSession`, or a save plan with conflicts or outdated
 * suggestions, makes the flush throw before any write or clear happens.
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

  await applyAcceptedChanges(options, store, options.manuscriptDir.replace(/\/+$/, ''), now);
  await options.workspace.writeFile(path, serializeSession(session));
  await clearSessionMeta(options.storage, options.key);
  await store.clear();
  return path;
}
