/**
 * Upstream freshness banner of a GitHub-backed draft.
 *
 * The banner only appears while the upstream default branch has new commits the
 * draft is missing. Its Update button applies those commits to the draft; when
 * upstream and the draft changed the same blocks the banner turns into a
 * resolve-conflicts prompt that opens the existing conflict UI.
 */

import { useCallback, useState } from 'react';
import type { Freshness } from '../../suggest/freshness';
import type { UpdateDraftResult } from '../../suggest/update-draft';

/** Props for {@link FreshnessBanner}. */
export interface FreshnessBannerProps {
  /** Latest freshness result, or null before the first check. */
  freshness: Freshness | null;
  /** Upstream default branch named in the notice. */
  defaultBranch: string;
  /** Applies upstream commits to the draft. */
  onUpdate: () => Promise<UpdateDraftResult>;
  /** Opens the conflict UI after a conflicted update. */
  onOpenConflicts?: () => void;
}

const BANNER =
  'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500 bg-amber-100 px-3 py-2 shadow-sm';
const LABEL = 'text-sm font-medium text-amber-800';
const ACTIONS = 'flex items-center gap-2';
const UPDATE_BUTTON =
  'min-h-9 rounded-md bg-black px-3 text-sm font-medium text-white hover:bg-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-700 disabled:cursor-not-allowed disabled:opacity-50';
const RESOLVE_BUTTON =
  'min-h-9 rounded-md bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-700';

/**
 * Pick the approved styling for a banner button.
 *
 * @param tone - Update for the plain button, resolve for the conflict prompt.
 * @returns Tailwind class string of the button.
 */
function buttonClass(tone: 'update' | 'resolve'): string {
  return tone === 'resolve' ? RESOLVE_BUTTON : UPDATE_BUTTON;
}

/**
 * Build the behind notice, using the singular form for a single commit.
 *
 * @param defaultBranch - Upstream default branch name.
 * @param behindBy - Number of commits the draft is missing.
 * @returns Notice text such as `main has 2 new changes`.
 */
function behindNotice(defaultBranch: string, behindBy: number): string {
  const noun = behindBy === 1 ? 'change' : 'changes';
  return `${defaultBranch} has ${behindBy} new ${noun}`;
}

/**
 * Build the conflict prompt shown after a conflicted update.
 *
 * @param defaultBranch - Upstream default branch name.
 * @param count - Number of conflicting files or blocks.
 * @returns Prompt text such as `main changed the same blocks — resolve 1 conflict to continue`.
 */
function conflictNotice(defaultBranch: string, count: number): string {
  const noun = count === 1 ? 'conflict' : 'conflicts';
  return `${defaultBranch} changed the same blocks — resolve ${count} ${noun} to continue`;
}

/**
 * Track the running update request and any conflict count it reports.
 *
 * @param onUpdate - Applies upstream commits to the draft.
 * @returns Busy flag, conflict count and click handler.
 */
function useUpdateState(onUpdate: () => Promise<UpdateDraftResult>): {
  busy: boolean;
  conflicts: number | null;
  handleUpdate: () => void;
} {
  const [busy, setBusy] = useState(false);
  const [conflicts, setConflicts] = useState<number | null>(null);

  const handleUpdate = useCallback((): void => {
    setBusy(true);
    void onUpdate()
      .then((result) => {
        if (result.kind === 'conflicted') setConflicts(result.count);
      })
      .catch(() => undefined)
      .finally(() => setBusy(false));
  }, [onUpdate]);

  return { busy, conflicts, handleUpdate };
}

/**
 * Render the upstream freshness notice of a draft.
 *
 * Nothing renders for fresh, unknown, rate-limited or not-yet-checked drafts.
 * The Update button stays disabled while the update runs; a conflicted result
 * replaces the notice with a resolve prompt.
 *
 * @param props - Freshness state, branch name and update handlers.
 * @returns The banner, or null when there is nothing to report.
 */
export function FreshnessBanner({
  freshness,
  defaultBranch,
  onUpdate,
  onOpenConflicts,
}: FreshnessBannerProps) {
  const { busy, conflicts, handleUpdate } = useUpdateState(onUpdate);

  if (freshness?.state !== 'behind') return null;

  if (conflicts !== null) {
    return (
      <div data-testid="freshness-banner" role="status" className={BANNER}>
        <div className={LABEL}>{conflictNotice(defaultBranch, conflicts)}</div>
        <div className={ACTIONS}>
          <button
            type="button"
            data-testid="freshness-resolve"
            onClick={onOpenConflicts}
            className={buttonClass('resolve')}
          >
            Resolve
          </button>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="freshness-banner" role="status" className={BANNER}>
      <div className={LABEL}>{behindNotice(defaultBranch, freshness.behindBy)}</div>
      <div className={ACTIONS}>
        <button
          type="button"
          data-testid="freshness-update"
          onClick={handleUpdate}
          disabled={busy}
          className={buttonClass('update')}
        >
          Update
        </button>
      </div>
    </div>
  );
}

export default FreshnessBanner;
