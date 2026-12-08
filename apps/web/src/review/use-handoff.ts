/**
 * Handoff message builder of the review round bar.
 *
 * Reads the current reader route, the latest round and its point counts, then
 * returns a builder the request dialog uses to show a copy-able message. When
 * the route is not a pull request, the latest released tag becomes the compare
 * base so the link points at what changed since the last version.
 */

import { useEffect, useMemo, useState } from 'react';

import type { ReviewRequest, ReviewRound, Thread } from '@opendraft/review';

import { listTags } from '../reader/github-tags';
import type { ReaderRoute } from '../reader/route';
import { buildHandoffMessage, roundPointCounts } from './handoff';
import { latestVersion } from './version-tag';

/** Inputs describing the reader context of the handoff message. */
export interface UseHandoffOptions {
  /** Parsed reader route, or null outside a reader URL. */
  route: ReaderRoute | null;
  /** Latest review round, when one exists. */
  round?: ReviewRound;
  /** Threads folded from the manuscript's review sessions. */
  threads: readonly Thread[];
  /** Fetch implementation used to list tags; injectable for tests. */
  fetchFn?: typeof fetch;
}

/** Builds the copy-able message for a submitted review request. */
export type HandoffBuilder = (request: ReviewRequest) => string;

/**
 * Resolve the latest version tag used as compare base.
 *
 * Tags are only fetched when a route exists and the message does not already
 * point at a pull request. Failures are ignored so a rate limit never blocks
 * the request dialog.
 *
 * @param route - Parsed reader route, or null.
 * @param fetchFn - Fetch implementation used by the tags API.
 * @returns The latest version tag, or undefined when none is known.
 */
function useLatestBase(
  route: ReaderRoute | null,
  fetchFn?: typeof fetch,
): string | undefined {
  const [base, setBase] = useState<string | undefined>(undefined);
  const owner = route?.owner;
  const repo = route?.repo;
  const pull = route?.pull;

  useEffect(() => {
    setBase(undefined);
    if (owner === undefined || repo === undefined || pull !== undefined) {
      return;
    }
    let cancelled = false;
    void listTags(owner, repo, fetchFn)
      .then((tags) => {
        if (cancelled) return;
        setBase(latestVersion(tags) ?? undefined);
      })
      .catch(() => {
        if (!cancelled) setBase(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [owner, repo, pull, fetchFn]);

  return base;
}

/**
 * Current site origin, or the empty string when no location is available.
 *
 * @returns The origin used to make reader links absolute.
 */
function currentOrigin(): string {
  return typeof window === 'undefined' ? '' : window.location.origin;
}

/**
 * Hook returning the handoff builder of the round bar.
 *
 * The builder is undefined outside a reader route, so the dialog falls back to
 * closing after a submit. Inside a reader route it carries the route link, the
 * round index and point counts plus the request's reviewers, due date and
 * message.
 *
 * @param options - Reader route, latest round, threads and optional fetch.
 * @returns The message builder, or undefined without a reader route.
 */
export function useHandoff(options: UseHandoffOptions): HandoffBuilder | undefined {
  const { route, round, threads, fetchFn } = options;
  const latestBase = useLatestBase(route, fetchFn);

  return useMemo<HandoffBuilder | undefined>(() => {
    if (route === null) return undefined;
    const counts = round === undefined ? undefined : roundPointCounts(round, threads);
    const compareBase = route.compare?.base ?? latestBase;
    const compareHead = route.compare?.head ?? route.ref ?? round?.base;
    const includeCompare = compareBase !== undefined && compareHead !== undefined;
    return (request) =>
      buildHandoffMessage({
        origin: currentOrigin(),
        owner: route.owner,
        repo: route.repo,
        ...(route.manuscript === undefined ? {} : { manuscript: route.manuscript }),
        ...(route.pull === undefined ? {} : { pull: route.pull }),
        ...(includeCompare ? { base: compareBase, head: compareHead } : {}),
        roundIndex: round?.index ?? 1,
        reviewers: request.reviewers ?? [],
        ...(request.due === undefined ? {} : { due: request.due }),
        ...(request.message === undefined ? {} : { message: request.message }),
        ...(counts === undefined ? {} : { counts }),
      });
  }, [route, round, threads, latestBase]);
}
