/**
 * Save wiring for the review reader: build the draft plan and route it through
 * the save pipeline. Kept apart from `use-review.ts` to stay within the file
 * size budget.
 */

import { useCallback, useRef, useState } from 'react';

import { parseSession, serializeSession, sessionFilePath } from '@opendraft/review';
import type { FoldSession, ResponseRevision, ReviewSession, Thread } from '@opendraft/review';
import type { WorkspaceAdapter } from '@opendraft/workspace';

import { anchorThreads, readManuscriptFiles } from './apply-accept';
import type { DraftStorage, ReviewDraftStore } from './draft-store';
import type { LoadedReviewSession } from './load-sessions';
import { planReviewSave } from './save-plan';
import type { PlanReviewSaveResult } from './save-plan';
import { saveReview } from './save-review';
import type { ReviewSaveDeps, SaveReviewResult } from './save-review';
import { decideReviewRoute } from './save-route';
import { clearSessionMeta, withSessionMeta, writeSessionMeta } from './session-meta';
import type { SessionMeta } from './session-meta';
import type { UseReviewOptions } from './use-review';

/**
 * Map loaded sessions to the fold input shape.
 *
 * @param sessions - Sessions loaded from the repository.
 * @returns Fold sessions in load order.
 */
export function toFoldSessions(sessions: readonly LoadedReviewSession[]): FoldSession[] {
  return sessions.map((entry) => ({
    path: entry.path,
    session: entry.session,
    origin: entry.origin,
  }));
}

/**
 * Build the fold session for the local draft, optionally with staged meta.
 *
 * @param session - Draft session, or null when no draft is loaded.
 * @param options - Hook options carrying the viewer and manuscript.
 * @param meta - Staged session meta to apply.
 * @param withMeta - Whether to merge the staged meta into the session.
 * @returns The draft fold session, or null without a draft.
 */
export function draftFold(
  session: ReviewSession | null,
  options: UseReviewOptions,
  meta: SessionMeta,
  withMeta: boolean,
): FoldSession | null {
  if (session === null) return null;
  const now = options.now?.() ?? new Date();
  const path = sessionFilePath(options.manuscriptDir, now, options.login);
  const next = withMeta ? withSessionMeta(session, meta) : session;
  return { path, session: next, origin: 'draft' };
}

/**
 * Whether staged meta carries a verdict or request worth delivering.
 *
 * @param meta - Staged session meta.
 * @returns `true` when at least one field is set.
 */
export function hasSessionMeta(meta: SessionMeta): boolean {
  return meta.verdict !== undefined || meta.request !== undefined;
}

/** Staged session meta plus the actions that persist and clear it. */
export interface StagedSessionMeta {
  /** Verdict and request staged for the next save. */
  meta: SessionMeta;
  /** Replace the staged meta and persist it under the draft key. */
  setSessionMeta(meta: SessionMeta): void;
  /** Restore meta read from storage without writing it back. */
  restoreMeta(meta: SessionMeta): void;
  /** Await the latest meta write. */
  flushMeta(): Promise<void>;
  /** Clear the staged meta after a successful save. */
  clearMeta(): Promise<void>;
}

/**
 * Keep session meta in React state and draft storage until the next save.
 *
 * @param storage - Storage holding the draft and its meta sibling key.
 * @param draftKey - Draft storage key; meta lives under `<draftKey>:meta`.
 * @param onChange - Called after every staged change so the view refreshes.
 * @returns The staged meta and its actions.
 */
export function useSessionMeta(
  storage: DraftStorage,
  draftKey: string,
  onChange: () => void,
): StagedSessionMeta {
  const [meta, setMeta] = useState<SessionMeta>({});
  const pending = useRef<Promise<void>>(Promise.resolve());
  const persist = useCallback(
    (next: SessionMeta) => {
      setMeta(next);
      onChange();
      pending.current = (hasSessionMeta(next)
        ? writeSessionMeta(storage, draftKey, next)
        : clearSessionMeta(storage, draftKey)
      ).catch(() => undefined);
    },
    [storage, draftKey, onChange],
  );
  const setSessionMeta = useCallback(
    (next: SessionMeta) => persist(hasSessionMeta(next) ? next : {}),
    [persist],
  );
  const restoreMeta = useCallback((next: SessionMeta) => setMeta(next), []);
  const flushMeta = useCallback(() => pending.current, []);
  const clearMeta = useCallback(async () => {
    await pending.current;
    setMeta({});
    await clearSessionMeta(storage, draftKey);
  }, [storage, draftKey]);
  return { meta, setSessionMeta, restoreMeta, flushMeta, clearMeta };
}

/** Revision and retraction actions of the review reader. */
export interface ReviewRevisionActions {
  revise(targetId: string, patch: ResponseRevision): void;
  retract(targetId: string): void;
}

/**
 * Build the store-backed revise and retract actions of the review hook.
 * @param storeRef - Draft store handle owned by the loaded hook.
 * @param bump - Bumps the render version so the folded view refreshes.
 * @returns The revise and retract actions.
 */
export function useRevisionActions(
  storeRef: { current: ReviewDraftStore | null },
  bump: () => void,
): ReviewRevisionActions {
  const revise = useCallback((targetId: string, patch: ResponseRevision) => {
    const store = storeRef.current;
    const hasText = patch.comment !== undefined || patch.replace !== undefined;
    if (store !== null && hasText) { store.revise(targetId, patch); bump(); }
  }, [storeRef, bump]);
  const retract = useCallback((targetId: string) => {
    const store = storeRef.current;
    if (store === null) return;
    store.retract(targetId);
    bump();
  }, [storeRef, bump]);
  return { revise, retract };
}

/** Outcome of a review save, including local unavailability and conflicts. */
export type UseReviewSaveResult =
  | SaveReviewResult
  | { ok: false; kind: 'unavailable'; errors: string[] }
  | { ok: false; kind: 'conflict'; conflicts: string[]; outdated?: string[] };

/** The loaded-session state a saver reads from and reloads after saving. */
export interface LoadedReviewState {
  /** Mutable draft store handle owned by the loaded hook. */
  storeRef: { current: ReviewDraftStore | null };
  /** Mutable base commit handle owned by the loaded hook. */
  baseRef: { current: string };
  /** Reload the session files after a successful save. */
  reload(): Promise<LoadedReviewSession[]>;
  /** Bump the render version so the folded view refreshes. */
  bump(): void;
}

/** Inputs for {@link useSaver}. */
export interface SaverOptions {
  workspace: WorkspaceAdapter;
  manuscriptDir: string;
  login: string;
  canPush: boolean;
  threads: readonly Thread[];
  loaded: LoadedReviewState;
  saveDeps?: ReviewSaveDeps;
  now?: () => Date;
  random?: () => number;
  /** Verdict and request delivered with this save. */
  sessionMeta?: SessionMeta;
  /** Await any in-flight meta write before planning. */
  flushSessionMeta?: () => Promise<void>;
  /** Clear the staged meta after a successful save. */
  clearSessionMeta?: () => Promise<void>;
}

/**
 * Build the session and text plan for the current draft and threads.
 *
 * @param context - Workspace, manuscript, identity, draft store and base.
 * @returns The plan, including conflicts when it cannot be applied.
 */
export async function buildSavePlan(context: {
  workspace: WorkspaceAdapter;
  manuscriptDir: string;
  login: string;
  threads: readonly Thread[];
  store: ReviewDraftStore;
  base: string;
  now: Date;
  random?: () => number;
  /** Session-level verdict and request attached to the planned session. */
  sessionMeta?: SessionMeta;
}): Promise<PlanReviewSaveResult> {
  const files = await readManuscriptFiles(context.workspace, context.manuscriptDir);
  const plan = planReviewSave({
    draft: {
      items: context.store.items(),
      replies: context.store.replies(),
      decisions: context.store.decisions(),
    },
    threads: context.threads,
    files,
    anchors: anchorThreads(context.threads, files),
    manuscriptDir: context.manuscriptDir,
    login: context.login,
    base: context.base,
    now: context.now,
    takenIds: new Set(context.threads.map((thread) => thread.id)),
    ...(context.random !== undefined ? { random: context.random } : {}),
  });
  const meta = context.sessionMeta;
  if (!plan.ok || meta === undefined || !hasSessionMeta(meta)) return plan;
  const base = plan.sessionFor;
  return {
    ...plan,
    sessionFor: (textCommitSha) => {
      const planned = base(textCommitSha);
      const parsed = parseSession(planned.content);
      if (!parsed.ok) return planned;
      return { ...planned, content: serializeSession(withSessionMeta(parsed.session, meta)) };
    },
  };
}

/**
 * Provide the `save()` action for the review reader.
 *
 * The saver builds the plan from the current draft, routes it by text changes
 * and push access, then clears the draft and reloads on success.
 *
 * @param options - Workspace, manuscript, identity and loaded session state.
 * @returns Whether a save is running and the `save()` action.
 */
export function useSaver(options: SaverOptions) {
  const [saving, setSaving] = useState(false);
  const save = useCallback(async (): Promise<UseReviewSaveResult> => {
    const store = options.loaded.storeRef.current;
    if (store === null || options.saveDeps === undefined) {
      return { ok: false, kind: 'unavailable', errors: ['Review save is not configured'] };
    }
    setSaving(true);
    try {
      await options.flushSessionMeta?.();
      const plan = await buildSavePlan({
        workspace: options.workspace,
        manuscriptDir: options.manuscriptDir,
        login: options.login,
        threads: options.threads,
        store,
        base: options.loaded.baseRef.current,
        now: options.now?.() ?? new Date(),
        ...(options.random !== undefined ? { random: options.random } : {}),
        ...(options.sessionMeta !== undefined ? { sessionMeta: options.sessionMeta } : {}),
      });
      if (!plan.ok) return { ...plan, kind: 'conflict' };
      const route = decideReviewRoute({
        hasTextChanges: plan.textChanges !== null,
        canPush: options.canPush,
      });
      const result = await saveReview(
        options.saveDeps,
        { textChanges: plan.textChanges, sessionFor: plan.sessionFor, login: options.login },
        {
          route,
          draftBranch: `od-${options.login}/draft`,
          defaultBranch: 'main',
          now: options.now?.() ?? new Date(),
        },
      );
      if (result.ok) {
        await store.clear();
        await options.clearSessionMeta?.();
        await options.loaded.reload();
        options.loaded.bump();
      }
      return result;
    } finally {
      setSaving(false);
    }
  }, [options]);
  return { saving, save };
}
