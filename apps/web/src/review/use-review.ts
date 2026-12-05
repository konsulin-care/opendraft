/**
 * React state for the Docs-like review reader: load sessions, fold threads
 * with the viewer's policy, merge the local draft optimistically, expose the
 * staged actions and deliver everything on `save()`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { canDecide, foldThreads, sessionFilePath } from '@opendraft/review';
import type {
  FoldSession,
  ReviewDecision,
  Thread,
  ThreadDecider,
  ThreadItem,
} from '@opendraft/review';
import type { WorkspaceAdapter } from '@opendraft/workspace';

import { anchorThreads, applyAccepted, readManuscriptFiles } from './apply-accept';
import { buildThreadView } from './thread-view';
import type { ThreadView, ViewThread } from './thread-view';
import { createReviewDraftStore, reviewDraftStorageKey } from './draft-store';
import type { DraftItemInput, DraftReply, DraftStorage, ReviewDraftStore } from './draft-store';
import { loadReviewSessions } from './load-sessions';
import type { LoadedReviewSession } from './load-sessions';
import { planReviewSave } from './save-plan';
import type { PlanReviewSaveResult } from './save-plan';
import { saveReview } from './save-review';
import type { ReviewSaveDeps, SaveReviewResult } from './save-review';
import { decideReviewRoute } from './save-route';

export interface UseReviewOptions {
  workspace: WorkspaceAdapter;
  manuscriptDir: string;
  /** Repository or project key scoping the local draft; defaults to the manuscript dir. */
  scope?: string;
  login: string;
  canPush: boolean;
  storage: DraftStorage;
  base?: string;
  saveDeps?: ReviewSaveDeps;
  /** `immediate` splices the raw file on accept; `staged` waits for save. */
  applyMode?: 'staged' | 'immediate';
  now?: () => Date;
  random?: () => number;
}
export type UseReviewSaveResult =
  | SaveReviewResult
  | { ok: false; kind: 'unavailable'; errors: string[] }
  | { ok: false; kind: 'conflict'; conflicts: string[]; outdated?: string[] };
export interface UseReviewResult {
  threads: ViewThread[];
  view: ThreadView;
  loading: boolean;
  saving: boolean;
  unsavedCount: number;
  /** Per-file revision counters, bumped when an immediate accept rewrites a file. */
  revisions: Record<string, number>;
  /** Current revision counter of one manuscript-relative file; 0 when never rewritten. */
  fileRevision(file: string): number;
  stageDecision(threadId: string, decision: ReviewDecision | null): void | Promise<void>;
  reply(threadId: string, comment: string): DraftReply | undefined;
  addItem(input: DraftItemInput): ThreadItem | undefined;
  /** Patch a local draft item in place and persist the draft. */
  updateItem(id: string, patch: Partial<DraftItemInput>): ThreadItem | undefined;
  /** Remove a local draft item and persist the draft; false when unknown. */
  removeItem(id: string): boolean;
  save(): Promise<UseReviewSaveResult>;
}

function takenIdsOf(sessions: readonly LoadedReviewSession[]): Set<string> {
  const taken = new Set<string>();
  for (const entry of sessions) {
    for (const item of entry.session.items) if ('id' in item) taken.add(item.id);
  }
  return taken;
}
async function loadDraft(
  options: UseReviewOptions,
  sessions: readonly LoadedReviewSession[],
  base: string,
): Promise<ReviewDraftStore> {
  const key = reviewDraftStorageKey(options.scope ?? options.manuscriptDir, options.manuscriptDir);
  const store = createReviewDraftStore(options.storage, key, {
    login: options.login,
    base,
    taken: takenIdsOf(sessions),
    ...(options.now !== undefined ? { now: options.now } : {}),
    ...(options.random !== undefined ? { random: options.random } : {}),
  });
  await store.load();
  return store;
}
async function buildSavePlan(context: {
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
function useLoadedReview(options: UseReviewOptions) {
  const latest = useRef(options);
  latest.current = options;
  const { workspace, manuscriptDir, login, storage } = options;
  const scope = options.scope ?? manuscriptDir;
  const [sessions, setSessions] = useState<LoadedReviewSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const storeRef = useRef<ReviewDraftStore | null>(null);
  const baseRef = useRef(options.base ?? '');
  const bump = useCallback(() => setVersion((value) => value + 1), []);
  const pickBase = (loaded: LoadedReviewSession[]) =>
    latest.current.base ?? loaded[loaded.length - 1]?.session.base ?? '';
  const reload = useCallback(async () => {
    const loaded = await loadReviewSessions(workspace, manuscriptDir);
    baseRef.current = pickBase(loaded.sessions);
    setSessions(loaded.sessions);
    return loaded.sessions;
  }, [workspace, manuscriptDir]);
  useEffect(() => {
    let cancelled = false;
    storeRef.current = null;
    setLoading(true);
    void (async () => {
      const loaded = await loadReviewSessions(workspace, manuscriptDir);
      baseRef.current = pickBase(loaded.sessions);
      const store = await loadDraft(latest.current, loaded.sessions, baseRef.current);
      if (cancelled) return;
      storeRef.current = store;
      setSessions(loaded.sessions);
      setLoading(false);
      bump();
    })();
    return () => {
      cancelled = true;
    };
  }, [workspace, manuscriptDir, scope, login, storage, bump]);

  return { sessions, loading, version, storeRef, baseRef, reload, bump };
}
interface SaverContext extends Omit<Parameters<typeof buildSavePlan>[0], 'store' | 'base'> {
  canPush: boolean;
  loaded: ReturnType<typeof useLoadedReview>;
  saveDeps?: ReviewSaveDeps;
}
function useSaver(context: SaverContext) {
  const [saving, setSaving] = useState(false);
  const save = useCallback(async (): Promise<UseReviewSaveResult> => {
    const store = context.loaded.storeRef.current;
    if (store === null || context.saveDeps === undefined) {
      return { ok: false, kind: 'unavailable', errors: ['Review save is not configured'] };
    }
    setSaving(true);
    try {
      const plan = await buildSavePlan({ ...context, store, base: context.loaded.baseRef.current });
      if (!plan.ok) return { ...plan, kind: 'conflict' };
      const route = decideReviewRoute({
        hasTextChanges: plan.textChanges !== null,
        canPush: context.canPush,
      });
      const result = await saveReview(
        context.saveDeps,
        { textChanges: plan.textChanges, sessionFor: plan.sessionFor, login: context.login },
        { route, draftBranch: `od-${context.login}/draft`, defaultBranch: 'main', now: context.now },
      );
      if (result.ok) {
        await store.clear();
        await context.loaded.reload();
        context.loaded.bump();
      }
      return result;
    } finally {
      setSaving(false);
    }
  }, [context]);
  return { saving, save };
}
interface ActionsContext {
  loaded: ReturnType<typeof useLoadedReview>;
  options: UseReviewOptions;
  threads: readonly Thread[];
  bumpRevision(file: string): void;
}
function useActions(context: ActionsContext) {
  const { loaded, options } = context;
  const mutate = <T>(action: () => T): T => {
    const result = action();
    loaded.bump();
    return result;
  };
  const stageDecision = (threadId: string, decision: ReviewDecision | null): void | Promise<void> => {
    const store = loaded.storeRef.current;
    if (store === null) return;
    if (options.applyMode !== 'immediate' || decision !== 'accepted') {
      store.stageDecision(threadId, decision);
      loaded.bump();
      return;
    }
    const thread = context.threads.find((entry) => entry.id === threadId);
    if (thread === undefined) {
      store.stageDecision(threadId, decision);
      loaded.bump();
      return;
    }
    return (async () => {
      const result = await applyAccepted(options.workspace, options.manuscriptDir, thread);
      if (!result.ok) return;
      store.stageDecision(threadId, decision);
      context.bumpRevision(result.file);
      loaded.bump();
    })();
  };
  const reply = (threadId: string, comment: string) =>
    mutate(() => loaded.storeRef.current?.reply(threadId, comment));
  const addItem = (input: DraftItemInput) =>
    mutate(() => loaded.storeRef.current?.addItem(input));
  const updateItem = (id: string, patch: Partial<DraftItemInput>) => {
    const store = loaded.storeRef.current;
    return store === null ? undefined : mutate(() => store.updateItem(id, patch));
  };
  const removeItem = (id: string): boolean =>
    mutate(() => loaded.storeRef.current?.removeItem(id) ?? false);
  return { stageDecision, reply, addItem, updateItem, removeItem };
}
/**
 * Review state and actions for one manuscript.
 *
 * The draft store is restored once per workspace, manuscript and login. Every
 * action mutates the draft and bumps a version, so the optimistic fold and the
 * unsaved counter update before any repository call.
 *
 * @param options - Workspace, manuscript, identity, storage and optional save wiring.
 * @returns Folded threads, the grouped view, staged actions and `save()`.
 */
export function useReview(options: UseReviewOptions): UseReviewResult {
  const loaded = useLoadedReview(options);
  const [revisions, setRevisions] = useState<Record<string, number>>({});
  const bumpRevision = useCallback(
    (file: string) => setRevisions((current) => ({ ...current, [file]: (current[file] ?? 0) + 1 })),
    [],
  );
  const threads = useMemo<ViewThread[]>(() => {
    const draft = loaded.storeRef.current?.toSession() ?? null;
    const now = options.now?.() ?? new Date();
    const path = sessionFilePath(options.manuscriptDir, now, options.login);
    const fold: FoldSession[] = loaded.sessions.map((entry) => ({
      path: entry.path,
      session: entry.session,
    }));
    if (draft !== null && draft.items.length > 0) fold.push({ path, session: draft });
    const decider: ThreadDecider = (actor, thread, decision) =>
      canDecide({ login: actor, canPush: options.canPush }, thread, decision);
    return foldThreads(fold, decider).threads;
  }, [loaded.sessions, loaded.version, options]);
  const actions = useActions({ loaded, options, threads, bumpRevision });
  const view = useMemo(
    () => buildThreadView(threads, { me: options.login, blockOrder: [] }),
    [threads, options.login],
  );
  const fileRevision = useCallback((file: string): number => revisions[file] ?? 0, [revisions]);
  const unsavedCount = useMemo(
    () => loaded.storeRef.current?.unsavedCount() ?? 0,
    [loaded.version],
  );
  const saver = useSaver({
    ...options,
    threads,
    now: options.now?.() ?? new Date(),
    loaded,
  });
  return {
    threads, view, loading: loaded.loading, saving: saver.saving, unsavedCount,
    revisions, fileRevision, ...actions, save: saver.save,
  };
}
