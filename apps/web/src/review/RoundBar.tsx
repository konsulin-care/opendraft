/**
 * Review round bar shown above the thread list.
 *
 * Hosts the request-review dialog and stages its request in the review draft.
 * Outside a ReviewProvider the bar renders nothing, so the thread panel keeps
 * working in contexts that carry no review state.
 */

import { useState } from 'react';
import type { ReactNode } from 'react';

import { roundReadiness } from '@opendraft/review';
import type { ReviewRequest, ReviewRound, Thread } from '@opendraft/review';

import { listTags } from '../reader/github-tags';
import { parseReaderRoute } from '../reader/route';
import type { ReaderRoute } from '../reader/route';
import { ApproveMergeDialog } from './ApproveMergeDialog';
import { BulkActions } from './BulkActions';
import { useOptionalReviewContext } from './review-context';
import { ReadinessPanel } from './ReadinessPanel';
import { RequestReviewDialog } from './RequestReviewDialog';
import { TranscribeControl } from './TranscribeControl';
import type { UseReviewResult } from './use-review';
import { useHandoff } from './use-handoff';
import type { HandoffBuilder } from './use-handoff';

const BAR = 'flex flex-col gap-2';
const BUTTON =
  'rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100';
const PRIMARY_BUTTON =
  'rounded-md bg-black px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-900';

/** Props for {@link RequestAction}. */
interface RequestActionProps {
  /** Stages the parsed request in the review draft. */
  onSubmit: (request: ReviewRequest) => void;
  /** Builds the copy-able message shown after a valid submit. */
  handoff?: HandoffBuilder;
}

/**
 * Request-review button and the dialog it opens.
 *
 * @param props - Submit handler and optional handoff builder.
 * @returns The action row and, once opened, the request dialog.
 */
function RequestAction({ onSubmit, handoff }: RequestActionProps): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="flex items-center justify-end gap-2">
        <button type="button" className={BUTTON} onClick={() => setOpen(true)}>
          Request review
        </button>
      </div>
      {open && (
        <RequestReviewDialog
          onSubmit={onSubmit}
          onClose={() => setOpen(false)}
          {...(handoff === undefined ? {} : { handoff })}
        />
      )}
    </>
  );
}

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
  /** Latest round shown by the bar. */
  round: ReviewRound;
  /** Current reader route, or null outside the browser. */
  route: ReaderRoute | null;
  /** Round before the latest, used as the revision base. */
  previous: ReviewRound | undefined;
}

/**
 * Readiness, bulk and transcription panels above the actions.
 *
 * @param props - Review state, latest round and route context.
 * @returns The stacked panels.
 */
function RoundSections({ review, round, route, previous }: RoundSectionsProps): ReactNode {
  return (
    <>
      <ReadinessPanel
        round={round}
        threads={review.threads}
        verdict={review.sessionMeta.verdict}
        onVerdict={(verdict) => review.setSessionMeta({ verdict })}
        route={route}
        previousBase={previous?.base}
      />
      <BulkActions
        threads={review.threads}
        rounds={review.rounds}
        onDecide={review.stageDecision}
      />
      <TranscribeControl
        from={review.sessionMeta.from}
        unsavedCount={review.unsavedCount}
        onStage={(from) => review.setSessionMeta({ from })}
      />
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
 * Bar above the review thread list with the request-review and approve actions.
 *
 * @returns The bar, or null when no ReviewProvider is mounted.
 */
export function RoundBar(): ReactNode {
  const review = useOptionalReviewContext();
  const round = review?.rounds[review.rounds.length - 1];
  const route = currentRoute();
  const handoff = useHandoff({
    route,
    ...(round === undefined ? {} : { round }),
    threads: review?.threads ?? [],
  });

  if (review === null) return null;

  const previous = review.rounds[review.rounds.length - 2];
  const approve = approveTarget(route, round, review.threads);

  return (
    <div data-testid="round-bar" className={BAR}>
      {round !== undefined && (
        <RoundSections review={review} round={round} route={route} previous={previous} />
      )}
      {approve !== null && <ApproveAction {...approve} />}
      <RequestAction
        onSubmit={(request) => review.setSessionMeta({ request })}
        {...(handoff === undefined ? {} : { handoff })}
      />
    </div>
  );
}
