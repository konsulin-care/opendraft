/**
 * Footer of the review sidebar hosting the approve-and-merge action.
 *
 * The action only appears when the latest round can be approved: a pull route,
 * a latest round and no outstanding changes-requested verdict. Outside a
 * ReviewProvider, or when approval is not offered, the footer renders nothing.
 */

import { useState } from 'react';
import type { ReactNode } from 'react';

import { roundReadiness } from '@opendraft/review';
import type { ReviewRound, Thread } from '@opendraft/review';

import { appPathname } from '../demo/base-path';
import { listTags } from '../reader/github-tags';
import { parseReaderRoute } from '../reader/route';
import type { ReaderRoute } from '../reader/route';
import { ApproveMergeDialog } from './ApproveMergeDialog';
import { useOptionalReviewContext } from './review-context';

const FOOTER = 'border-t border-gray-200 pt-3 flex justify-end';
const PRIMARY_BUTTON =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900';

/** Props for {@link ApproveAction}. */
interface ApproveActionProps {
  /** Repository owner login. */
  owner: string;
  /** Repository name. */
  repo: string;
  /** Pull request number of the round. */
  pull: number;
  /** One-based round number that is approvable. */
  round: number;
}

/**
 * Approve-and-merge button and the dialog it opens.
 *
 * Existing tags are loaded when the dialog opens so the version choice starts
 * from the latest released tag.
 *
 * @param props - Repository, pull request and round of the approval.
 * @returns The button and, once opened, the approve-and-merge dialog.
 */
function ApproveAction({ owner, repo, pull, round }: ApproveActionProps): ReactNode {
  const [open, setOpen] = useState(false);
  const [tags, setTags] = useState<readonly string[]>([]);

  const openDialog = (): void => {
    setTags([]);
    setOpen(true);
    void listTags(owner, repo)
      .then((names) => setTags(names))
      .catch(() => setTags([]));
  };

  return (
    <>
      <button type="button" data-testid="approve-merge-open" className={PRIMARY_BUTTON} onClick={openDialog}>
        Approve &amp; merge
      </button>
      {open && (
        <ApproveMergeDialog
          owner={owner}
          repo={repo}
          pull={pull}
          round={round}
          tags={tags}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** Resolve the reader route from the current URL, when in the browser. */
function currentRoute(): ReaderRoute | null {
  if (typeof window === 'undefined') return null;
  return parseReaderRoute(appPathname(window), window.location.search);
}

/** Props of the approvable target, or null when the round cannot be approved. */
interface ApproveTarget {
  /** Repository owner login. */
  owner: string;
  /** Repository name. */
  repo: string;
  /** Pull request number of the round. */
  pull: number;
  /** One-based round number. */
  round: number;
}

/**
 * Decide whether the latest round can be approved and merged.
 *
 * @param route - Current reader route.
 * @param round - Latest round, or undefined without rounds.
 * @param threads - Threads carrying the reviewer verdicts.
 * @returns The approve target, or null when approval is not offered.
 */
function approveTarget(
  route: ReaderRoute | null,
  round: ReviewRound | undefined,
  threads: readonly Thread[],
): ApproveTarget | null {
  if (route === null || route.pull === undefined || round === undefined) return null;
  if (!roundReadiness(round, threads).ready) return null;
  return { owner: route.owner, repo: route.repo, pull: route.pull, round: round.index };
}

/**
 * Bottom-of-sidebar footer with the approve-and-merge action.
 *
 * @returns The footer, or null when approval is not offered.
 */
export function ReviewFooter(): ReactNode {
  const review = useOptionalReviewContext();
  const round = review?.rounds[review.rounds.length - 1];
  const route = currentRoute();

  if (review === null) return null;

  const approve = approveTarget(route, round, review.threads);

  if (approve === null) return null;

  return (
    <footer data-testid="review-footer" className={FOOTER}>
      <ApproveAction {...approve} />
    </footer>
  );
}
