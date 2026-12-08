/**
 * Save wiring for the review reader: build the draft plan and route it through
 * the save pipeline. Kept apart from `use-review.ts` to stay within the file
 * size budget.
 */

import { useCallback, useState } from 'react';

import type { Thread } from '@opendraft/review';
import type { WorkspaceAdapter } from '@opendraft/workspace';

import { anchorThreads, readManuscriptFiles } from './apply-accept';
import type { ReviewDraftStore } from './draft-store';
import type { LoadedReviewSession } from './load-sessions';
import { planReviewSave } from './save-plan';
import type { PlanReviewSaveResult } from './save-plan';
import { saveReview } from './save-review';
import type { ReviewSaveDeps, SaveReviewResult } from './save-review';
import { decideReviewRoute } from './save-route';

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
}): Promise<PlanReviewSaveResult> {
  const files = await readManuscriptFiles(context.workspace, context.manuscriptDir);
  return planReviewSave({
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
      const plan = await buildSavePlan({
        workspace: options.workspace,
        manuscriptDir: options.manuscriptDir,
        login: options.login,
        threads: options.threads,
        store,
        base: options.loaded.baseRef.current,
        now: options.now?.() ?? new Date(),
        ...(options.random !== undefined ? { random: options.random } : {}),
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
