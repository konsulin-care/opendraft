/**
 * Review round bar shown above the thread list.
 *
 * Hosts the readiness summary, bulk actions, transcription control and the
 * approve-and-merge action. Outside a ReviewProvider the bar renders nothing,
 * so the thread panel keeps working in contexts that carry no review state.
 */

import { useState } from 'react';
import type { ReactNode } from 'react';

import { roundReadiness } from '@opendraft/review';
import type { ReviewRound, Thread } from '@opendraft/review';

import { listTags } from '../reader/github-tags';
import { parseReaderRoute } from '../reader/route';
import type { ReaderRoute } from '../reader/route';
import { ApproveMergeDialog } from './ApproveMergeDialog';
import { BulkActions } from './BulkActions';
import { useOptionalReviewContext } from './review-context';
import { ReadinessPanel } from './ReadinessPanel';
import { describeSaveFailure } from './ReviewSaveBar';
import { openTranscribeDialog } from './TranscribeHost';
import { useEditorMode } from './editor-mode';
import type { UseReviewResult } from './use-review';

const BAR = 'flex flex-col gap-2';
const PRIMARY_BUTTON =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900';
const STRIP = 'flex flex-wrap items-center gap-2 rounded-md border border-gray-200 bg-gray-50 p-3';
const STRIP_TEXT = 'text-sm font-medium text-gray-700';
const STRIP_BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';
const STRIP_ERROR = 'text-xs font-medium text-red-700';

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
 * @returns The action row and, once opened, the approve-and-merge dialog.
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
      <div className="flex items-center justify-end gap-2">
        <button type="button" className={PRIMARY_BUTTON} onClick={openDialog}>
          Approve &amp; merge
        </button>
      </div>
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

/** Props for {@link RoundSections}. */
interface RoundSectionsProps {
  /** Shared review state and actions. */
  review: UseReviewResult;
  /** Latest round shown by the bar, absent when no round exists yet. */
  round: ReviewRound | undefined;
  /** Current reader route, or null outside the browser. */
  route: ReaderRoute | null;
  /** Round before the latest, used as the revision base. */
  previous: ReviewRound | undefined;
}

/**
 * Readiness, bulk and transcription panels above the actions.
 *
 * The readiness panel needs a round; bulk actions and transcription remain
 * available without one.
 *
 * @param props - Review state, latest round and route context.
 * @returns The stacked panels.
 */
function RoundSections({ review, round, route, previous }: RoundSectionsProps): ReactNode {
  return (
    <>
      {round !== undefined && (
        <ReadinessPanel
          round={round}
          threads={review.threads}
          verdict={review.sessionMeta.verdict}
          onVerdict={(verdict) => review.setSessionMeta({ verdict })}
          route={route}
          previousBase={previous?.base}
        />
      )}
      <BulkActions
        threads={review.threads}
        rounds={review.rounds}
        onDecide={review.stageDecision}
      />
      <TranscribeStrip review={review} />
    </>
  );
}

/** Resolve the reader route from the current URL, when in the browser. */
function currentRoute(): ReaderRoute | null {
  if (typeof window === 'undefined') return null;
  return parseReaderRoute(window.location.pathname, window.location.search);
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
 * Attribution strip of the transcribing mode.
 *
 * Shows who the feedback is attributed to, reopens the source dialog through
 * the review host and stops transcribing after committing staged work, so the
 * attribution never drops unsaved threads.
 *
 * @param props - Review state carrying the staged source and its actions.
 * @returns The strip, or null while the review is not transcribing.
 */
function TranscribeStrip({ review }: { review: UseReviewResult }): ReactNode {
  const { setMode } = useEditorMode();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const from = review.sessionMeta.from;

  if (from === undefined) return null;

  const stop = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      if (review.unsavedCount > 0) {
        const result = await review.save();
        if (!result.ok) {
          setError(describeSaveFailure(result).join(' '));
          return;
        }
      }
      review.setSessionMeta({ from: undefined });
      setMode('editing');
    } catch {
      setError('Review save failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="transcribe-strip" className={STRIP}>
      <span className={STRIP_TEXT}>Feedback from {from}</span>
      <button
        type="button"
        className={STRIP_BUTTON}
        onClick={() => openTranscribeDialog()}
      >
        Change
      </button>
      <button type="button" className={STRIP_BUTTON} disabled={busy} onClick={() => void stop()}>
        Stop
      </button>
      {error !== null && (
        <p role="alert" className={STRIP_ERROR}>
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Bar above the review thread list with the bulk, transcription and approve
 * actions.
 *
 * @returns The bar, or null when no ReviewProvider is mounted.
 */
export function RoundBar(): ReactNode {
  const review = useOptionalReviewContext();
  const round = review?.rounds[review.rounds.length - 1];
  const route = currentRoute();

  if (review === null) return null;

  const previous = review.rounds[review.rounds.length - 2];
  const approve = approveTarget(route, round, review.threads);

  return (
    <div data-testid="round-bar" className={BAR}>
      <RoundSections review={review} round={round} route={route} previous={previous} />
      {approve !== null && <ApproveAction {...approve} />}
    </div>
  );
}
