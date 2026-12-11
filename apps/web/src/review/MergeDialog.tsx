/**
 * Merge dialog of a review proposal.
 *
 * The dialog names the proposal, warns about the threads that are still open
 * on it, and merges with a merge commit guarded by the head sha the user
 * viewed. A moved head or a repository that blocks merge commits keeps the
 * dialog open with an explanation instead of merging.
 */

import { useState } from 'react';

import { openThreadCount, pendingDecisionCount, threadsForProposal } from '@opendraft/review';
import type { Thread } from '@opendraft/review';

import { mergePull } from '../github/bff-review';
import type { Proposal } from '../github/bff-review';

/** Message shown when the proposal head moved under the user. */
export const HEAD_MOVED_MESSAGE = 'New changes arrived, review them first';

/** Message shown when the project refuses merge commits. */
export const NOT_MERGEABLE_MESSAGE =
  "This project's settings block merging. Ask the owner to allow merge commits.";

/** Props for {@link MergeDialog}. */
export interface MergeDialogProps {
  /** Repository owner login. */
  owner: string;
  /** Repository name. */
  repo: string;
  /** Proposal being merged. */
  proposal: Proposal;
  /** Commit SHAs that make up the proposal. */
  commitShas: readonly string[];
  /** Threads folded from the manuscript's review sessions. */
  threads: readonly Thread[];
  /** Close the dialog after a successful merge or on Cancel. */
  onClose: () => void;
  /** Called with the merge commit SHA after a successful merge. */
  onMerged?: (sha: string) => void;
  /** Fetch implementation; injectable for tests. */
  fetchFn?: typeof fetch;
}

const BACKDROP = 'fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4';
const PANEL = 'flex w-full max-w-md flex-col gap-4 rounded-lg bg-white p-5 shadow-xl';
const TITLE = 'text-base font-medium text-black';
const WARNING =
  'rounded-md border border-amber-500 bg-amber-100 px-3 py-2 text-sm font-medium text-amber-800';
const ERROR = 'rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800';
const ACTIONS = 'flex items-center justify-end gap-2';
const PRIMARY_BUTTON =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900 disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY_BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';

/**
 * Count the open threads that belong to the proposal.
 *
 * @param threads - Threads folded from the manuscript's review sessions.
 * @param commitShas - Commit SHAs that make up the proposal.
 * @returns Number of open threads whose effective base is a proposal commit.
 */
export function proposalOpenThreads(
  threads: readonly Thread[],
  commitShas: readonly string[],
): number {
  return openThreadCount(threadsForProposal(threads, new Set(commitShas)));
}

/**
 * Count the pending decisions that belong to the proposal.
 *
 * @param threads - Threads folded from the manuscript's review sessions.
 * @param commitShas - Commit SHAs that make up the proposal.
 * @returns Number of pending replies on threads whose base is a proposal commit.
 */
export function proposalPendingDecisions(
  threads: readonly Thread[],
  commitShas: readonly string[],
): number {
  return pendingDecisionCount(threadsForProposal(threads, new Set(commitShas)));
}

/** Props for {@link MergeDialogContent}. */
interface MergeDialogContentProps {
  /** Proposal being merged. */
  proposal: Proposal;
  /** Number of open threads on the proposal. */
  openThreads: number;
  /** Number of pending decisions that take effect on merge. */
  pendingDecisions: number;
  /** Error text shown instead of merging. */
  error: string | null;
}

/**
 * Render the title and the message lines of the dialog.
 *
 * @param props - Proposal, open thread count, pending decision count and current error.
 * @returns The header element of the dialog.
 */
function MergeDialogContent({
  proposal,
  openThreads,
  pendingDecisions,
  error,
}: MergeDialogContentProps) {
  return (
    <>
      <h2 data-testid="merge-dialog-title" className={TITLE}>
        {proposal.title}
      </h2>
      {openThreads > 0 ? (
        <p data-testid="merge-dialog-open-threads" className={WARNING}>
          {`${openThreads} open threads on this proposal`}
        </p>
      ) : null}
      {pendingDecisions > 0 ? (
        <p data-testid="merge-dialog-pending-decisions" className={WARNING}>
          {`${pendingDecisions} decisions take effect on merge`}
        </p>
      ) : null}
      {error !== null ? (
        <p data-testid="merge-dialog-error" role="alert" className={ERROR}>
          {error}
        </p>
      ) : null}
    </>
  );
}

/** Props for {@link MergeDialogActions}. */
interface MergeDialogActionsProps {
  /** Close the dialog without merging. */
  onCancel: () => void;
  /** Start the merge. */
  onMerge: () => void;
  /** Whether a merge request is in flight. */
  merging: boolean;
}

/**
 * Render the Cancel and Merge buttons of the dialog.
 *
 * @param props - Button callbacks and the in-flight flag.
 * @returns The actions row of the dialog.
 */
function MergeDialogActions({ onCancel, onMerge, merging }: MergeDialogActionsProps) {
  return (
    <div className={ACTIONS}>
      <button
        type="button"
        data-testid="merge-dialog-cancel"
        className={SECONDARY_BUTTON}
        onClick={onCancel}
        disabled={merging}
      >
        Cancel
      </button>
      <button
        type="button"
        data-testid="merge-dialog-merge"
        className={PRIMARY_BUTTON}
        onClick={onMerge}
        disabled={merging}
      >
        Merge
      </button>
    </div>
  );
}

/**
 * Merge the proposal with the head sha the user viewed.
 *
 * @param owner - Repository owner login.
 * @param repo - Repository name.
 * @param proposal - Proposal being merged.
 * @param fetchFn - Fetch implementation; injectable for tests.
 * @returns The in-flight flag, the error text and the merge callback.
 */
function useMerge(
  owner: string,
  repo: string,
  proposal: Proposal,
  fetchFn?: typeof fetch,
): { merging: boolean; error: string | null; merge: () => Promise<string | null> } {
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const merge = async (): Promise<string | null> => {
    setMerging(true);
    setError(null);
    try {
      const result = await mergePull(
        owner,
        repo,
        proposal.number,
        proposal.headSha,
        fetchFn ?? fetch,
      );
      if (result.kind === 'merged') {
        return result.sha;
      }
      setError(result.kind === 'head-moved' ? HEAD_MOVED_MESSAGE : NOT_MERGEABLE_MESSAGE);
      return null;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Merge failed');
      return null;
    } finally {
      setMerging(false);
    }
  };

  return { merging, error, merge };
}

/**
 * Render the merge dialog of a proposal.
 *
 * @param props - Dialog inputs and callbacks.
 * @returns The dialog element.
 */
export function MergeDialog({
  owner,
  repo,
  proposal,
  commitShas,
  threads,
  onClose,
  onMerged,
  fetchFn,
}: MergeDialogProps) {
  const { merging, error, merge } = useMerge(owner, repo, proposal, fetchFn);
  const openThreads = proposalOpenThreads(threads, commitShas);
  const pendingDecisions = proposalPendingDecisions(threads, commitShas);

  /** Merge the proposal, then close the dialog when it lands. */
  const handleMerge = async () => {
    const sha = await merge();
    if (sha === null) {
      return;
    }
    onMerged?.(sha);
    onClose();
  };

  return (
    <div className={BACKDROP} role="dialog" aria-modal="true" aria-label="Merge proposal">
      <div className={PANEL}>
        <MergeDialogContent
          proposal={proposal}
          openThreads={openThreads}
          pendingDecisions={pendingDecisions}
          error={error}
        />
        <MergeDialogActions
          onCancel={onClose}
          onMerge={() => void handleMerge()}
          merging={merging}
        />
      </div>
    </div>
  );
}
