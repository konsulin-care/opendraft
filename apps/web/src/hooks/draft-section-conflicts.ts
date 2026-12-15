/** Conflict-resolution plumbing exposed by the draft section. */
import type { Decisions, Resolution } from '@opendraft/manuscript';
import type { ConflictSession } from '../conflicts/session-store';
import type { UseDraftResult } from './use-draft';

/** Pending merge state and actions exposed by the draft section. */
export interface DraftSectionConflicts {
  /** Pending merge session, or null when no merge waits for decisions. */
  session: ConflictSession | null;
  /** Decisions made so far, keyed by conflict hunk id. */
  decisions: Decisions;
  /** Record the resolution of one hunk. */
  resolveHunk: (id: string, resolution: Resolution) => Promise<void>;
  /** Finish the merge once every hunk is decided. */
  finishMerge: () => Promise<void>;
  /** Abort the merge and restore the pre-merge branch. */
  abortMerge: () => Promise<void>;
}

/** No-op conflicts used when no draft section is active. */
export const NOOP_CONFLICTS: DraftSectionConflicts = {
  session: null,
  decisions: {},
  resolveHunk: async () => undefined,
  finishMerge: async () => undefined,
  abortMerge: async () => undefined,
};

/**
 * Pick the conflict fields of a draft result.
 *
 * @param draft - Draft result returned by the draft workflow hook.
 * @returns Session, decisions and merge actions of the draft.
 */
export function conflictsOf(draft: UseDraftResult): DraftSectionConflicts {
  return {
    session: draft.session,
    decisions: draft.decisions,
    resolveHunk: draft.resolveHunk,
    finishMerge: draft.finishMerge,
    abortMerge: draft.abortMerge,
  };
}
