/**
 * Route-driven repository loading.
 *
 * A plain route loads one snapshot. A compare route loads the head ref and the
 * diff base at the compare merge base. A pull route opens the proposal head
 * over the default-branch threads and diffs against the proposal merge base.
 */

import type { DefaultBranchSessions } from '../review/main-sessions';
import type { ProposalContext } from '../review/proposal-review';
import { proposalDiffBase } from '../review/proposal-review';
import { overlaySessions } from '../review/session-overlay';
import type { CompareResult } from './github-compare';
import { compareRefs } from './github-compare';
import type { LoadedRepo, OnLoadPhase } from './load-repo';
import type { ReaderRoute } from './route';
import type { CompareSpec } from './route-refs';

/** Dependencies one route load needs from the page. */
export interface RouteRepoDeps {
  /** Load a route while reporting phases, optionally bypassing the cache pointer. */
  loadRepo: (
    route: ReaderRoute,
    onPhase: OnLoadPhase,
    options: { fresh?: boolean },
  ) => Promise<LoadedRepo>;
  /** Load the head and commit shas of a review proposal. */
  loadProposalContext: (
    owner: string,
    repo: string,
    number: number,
  ) => Promise<ProposalContext>;
  /** Load the review session files that live on the default branch. */
  loadDefaultBranchSessions: (
    owner: string,
    repo: string,
  ) => Promise<DefaultBranchSessions>;
  /** Compare two refs through the public GitHub API; defaults to {@link compareRefs}. */
  compareRefs?: (
    owner: string,
    repo: string,
    base: string,
    head: string,
  ) => Promise<CompareResult>;
}

/** State of one requested load: whether it is fresh plus a reload counter. */
export interface LoadRequest {
  /** Whether the loader should ignore the latest-SHA cache pointer. */
  fresh: boolean;
  /** Increments on every refresh to rerun the load effect. */
  nonce: number;
}

/** A loaded repository plus the review base its session should use. */
export interface PreparedRepo {
  repo: LoadedRepo;
  reviewBase: string;
  /** Base block texts for the diff, or null without one. */
  diffBase: Map<string, string> | null;
  /**
   * Default-branch session files trusted for a pull route, or `null` when a
   * plain or compare route trusts every session it loads.
   */
  trusted: ReadonlyMap<string, string> | null;
}

/** Everything one route load needs: route, dependencies, request and phase sink. */
interface RouteLoad {
  route: ReaderRoute;
  deps: RouteRepoDeps;
  request: LoadRequest;
  onPhase: OnLoadPhase;
}

/** Load a plain route without any diff base. */
async function loadPlainRepo(load: RouteLoad): Promise<PreparedRepo> {
  const { route, deps, request, onPhase } = load;
  const repo = await deps.loadRepo(route, onPhase, { fresh: request.fresh });
  return { repo, reviewBase: '', diffBase: null, trusted: null };
}

/** Load a compare route: head ref over the default branch's diff base. */
async function loadCompareRepo(
  load: RouteLoad,
  spec: CompareSpec,
): Promise<PreparedRepo> {
  const { route, deps, request, onPhase } = load;
  const compare = deps.compareRefs ?? compareRefs;
  const head = spec.head;
  const [meta, headRepo] = await Promise.all([
    compare(route.owner, route.repo, spec.base, head ?? 'HEAD'),
    deps.loadRepo(head === undefined ? route : { ...route, ref: head }, onPhase, {
      fresh: request.fresh,
    }),
  ]);
  const baseRepo = await deps.loadRepo({ ...route, ref: meta.mergeBaseSha }, onPhase, {
    fresh: request.fresh,
  });
  return {
    repo: headRepo,
    reviewBase: '',
    diffBase: await proposalDiffBase(baseRepo, route.manuscript),
    trusted: null,
  };
}

/** Load a pull route: proposal head over default-branch sessions. */
async function loadPullRepo(load: RouteLoad, pull: number): Promise<PreparedRepo> {
  const { route, deps, request, onPhase } = load;
  const context = await deps.loadProposalContext(route.owner, route.repo, pull);
  const [repo, sessions, baseRepo] = await Promise.all([
    deps.loadRepo({ ...route, ref: context.headSha }, onPhase, { fresh: request.fresh }),
    deps.loadDefaultBranchSessions(route.owner, route.repo),
    deps.loadRepo({ ...route, ref: context.baseSha }, onPhase, { fresh: request.fresh }),
  ]);
  return {
    repo: { ...repo, workspace: overlaySessions(repo.workspace, sessions) },
    reviewBase: context.headSha,
    diffBase: await proposalDiffBase(baseRepo, route.manuscript),
    trusted: sessions.files,
  };
}

/**
 * Load a route's repository plus the diff base and trusted sessions it needs.
 *
 * A compare route loads the head ref (the default branch when the spec has no
 * head) and diffs against a snapshot at the compare merge base. A pull route
 * resolves the proposal head, overlays the default-branch sessions and diffs
 * against the proposal merge base. A plain route loads normally.
 *
 * @param route - Reader route with an optional compare spec or pull number.
 * @param deps - Injected compare, proposal, session and repository dependencies.
 * @param request - Whether the load is fresh.
 * @param onPhase - Callback receiving each loading phase.
 * @returns The repository, review base sha, diff base and trusted sessions
 *   (empty/null/empty-map for a plain route).
 */
export async function loadRouteRepo(
  route: ReaderRoute,
  deps: RouteRepoDeps,
  request: LoadRequest,
  onPhase: OnLoadPhase,
): Promise<PreparedRepo> {
  const load: RouteLoad = { route, deps, request, onPhase };
  if (route.pull !== undefined) return loadPullRepo(load, route.pull);
  if (route.compare !== undefined) return loadCompareRepo(load, route.compare);
  return loadPlainRepo(load);
}
