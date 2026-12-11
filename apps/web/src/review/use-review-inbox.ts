/**
 * Load the viewer's review inbox across the manuscripts of a repository.
 *
 * Each manuscript's sessions are loaded from `_review`, folded into threads
 * and rounds, and reduced to the rounds that await the signed-in viewer.
 */

import { useEffect, useState } from 'react';

import {
  authorityDecider,
  foldRounds,
  foldThreads,
  reviewInbox,
} from '@opendraft/review';
import type { FoldSession, InboxEntry, ReviewRound, Thread } from '@opendraft/review';
import type { WorkspaceAdapter } from '@opendraft/workspace';

import type { ManuscriptEntry } from '../reader/load-repo';
import { loadReviewSessions } from './load-sessions';
import type { LoadedReviewSession } from './load-sessions';

/** Folded review facts of one manuscript, ready for the inbox reducer. */
interface FoldedManuscript {
  /** Manuscript identifier. */
  id: string;
  /** Rounds folded from the manuscript's sessions. */
  rounds: ReviewRound[];
  /** Threads folded from the manuscript's sessions. */
  threads: Thread[];
}

/** Options for {@link useReviewInbox} and {@link loadReviewInbox}. */
export interface UseReviewInboxOptions {
  /** Read-only workspace of the loaded repository. */
  workspace: WorkspaceAdapter;
  /** Manuscripts declared by the repository, in display order. */
  manuscripts: readonly ManuscriptEntry[];
  /** GitHub login of the signed-in viewer. Empty for an anonymous viewer. */
  login: string;
  /** Instant used for any time-dependent round decisions. */
  now?: () => Date;
}

/** Result of {@link useReviewInbox}. */
export interface UseReviewInboxResult {
  /** Rounds awaiting the viewer, sorted overdue first. */
  entries: InboxEntry[];
  /** Whether the sessions are still loading. */
  loading: boolean;
}

/**
 * Map loaded sessions to the review package's fold input shape.
 *
 * @param sessions - Sessions loaded from the repository.
 * @returns Fold sessions in load order.
 */
function toFoldSessions(sessions: readonly LoadedReviewSession[]): FoldSession[] {
  return sessions.map((entry) => ({
    path: entry.path,
    session: entry.session,
    origin: entry.origin,
  }));
}

/**
 * Load and fold one manuscript's sessions into inbox facts.
 *
 * A manuscript whose session files cannot be read contributes no entry instead
 * of breaking the whole inbox.
 *
 * @param workspace - Workspace adapter to read from.
 * @param manuscript - Declared manuscript to inspect.
 * @param login - GitHub login of the viewer.
 * @param at - Instant used for round decisions.
 * @returns Folded rounds and threads for the manuscript, or null on failure.
 */
async function foldManuscript(
  workspace: WorkspaceAdapter,
  manuscript: ManuscriptEntry,
  login: string,
  at: Date,
): Promise<FoldedManuscript | null> {
  try {
    const loaded = await loadReviewSessions(workspace, manuscript.path);
    const fold = toFoldSessions(loaded.sessions);
    const decider = authorityDecider({ login, canPush: false });
    return {
      id: manuscript.id,
      rounds: foldRounds(fold, at),
      threads: foldThreads(fold, decider).threads,
    };
  } catch {
    return null;
  }
}

/**
 * Load the rounds awaiting a viewer across manuscripts.
 *
 * @param options - Workspace, manuscripts, login and clock.
 * @returns Sorted inbox entries; empty for an anonymous viewer.
 */
export async function loadReviewInbox(
  options: UseReviewInboxOptions,
): Promise<InboxEntry[]> {
  if (options.login === '') {
    return [];
  }
  const at = options.now?.() ?? new Date();
  const folded = await Promise.all(
    options.manuscripts.map((manuscript) =>
      foldManuscript(options.workspace, manuscript, options.login, at),
    ),
  );
  const inboxManuscripts = folded.filter(
    (entry): entry is FoldedManuscript => entry !== null,
  );
  return reviewInbox(inboxManuscripts, options.login, at);
}

/**
 * React state for the viewer's review inbox.
 *
 * Reloads whenever the workspace, manuscript list or viewer changes. An
 * anonymous viewer yields an empty inbox without touching the repository.
 *
 * @param options - Workspace, manuscripts, login and optional clock.
 * @returns The inbox entries and loading flag.
 */
export function useReviewInbox(options: UseReviewInboxOptions): UseReviewInboxResult {
  const [entries, setEntries] = useState<InboxEntry[]>([]);
  const [loading, setLoading] = useState(options.login !== '');
  const { workspace, manuscripts, login, now } = options;

  useEffect(() => {
    let cancelled = false;
    if (login === '') {
      setEntries([]);
      setLoading(false);
      return () => {
        cancelled = true;
      };
    }
    setLoading(true);
    void loadReviewInbox({ workspace, manuscripts, login, ...(now !== undefined ? { now } : {}) })
      .then((next) => {
        if (cancelled) return;
        setEntries(next);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setEntries([]);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspace, manuscripts, login, now]);

  return { entries, loading };
}
