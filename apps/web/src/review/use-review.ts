/**
 * React state for the Docs-like review reader: load sessions, fold threads
 * with the viewer's policy, merge the local draft optimistically, expose the
 * staged actions and deliver everything on `save()`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';

import {
  authorityDecider,
  foldRounds,
  foldThreads,
} from '@opendraft/review';
import type {
  ReviewDecision,
  ReviewRound,
  Thread,
  ThreadItem,
} from '@opendraft/review';
import type { WorkspaceAdapter } from '@opendraft/workspace';

import { applyAccepted } from './apply-accept';
import { buildThreadView } from './thread-view';
import type { ThreadView, ViewThread } from './thread-view';
import { createReviewDraftStore, reviewDraftStorageKey } from './draft-store';
import type { DraftItemInput, DraftReply, DraftStorage, ReviewDraftStore } from './draft-store';
import { latestThreadAt } from './draft-store-codec';
import { loadReviewSessions } from './load-sessions';
import type { LoadedReviewSession } from './load-sessions';
import type { ReviewSaveDeps } from './save-review';
import { readSessionMeta } from './session-meta';
import type { SessionMeta } from './session-meta';
import {
  draftFold,
  hasSessionMeta,
  toFoldSessions,
  useRevisionActions,
  useSaver,
  useSessionMeta,
} from './use-review-save';
import type { ReviewRevisionActions, UseReviewSaveResult } from './use-review-save';

export type { UseReviewSaveResult } from './use-review-save';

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
export interface UseReviewResult extends ReviewRevisionActions {
  threads: ViewThread[];
  view: ThreadView;
  loading: boolean;
  saving: boolean;
  unsavedCount: number;
  /** Verdict and request staged for the next save. */
  sessionMeta: SessionMeta;
  /** Rounds folded from loaded sessions and the staged draft request. */
  rounds: ReviewRound[];
  /** Stage a verdict or request for the next save. */
  setSessionMeta(meta: SessionMeta): void;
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
  latestAt: (threadId: string) => string | undefined,
): Promise<ReviewDraftStore> {
  const key = reviewDraftStorageKey(options.scope ?? options.manuscriptDir, options.manuscriptDir);
  const store = createReviewDraftStore(options.storage, key, {
    login: options.login,
    base,
    taken: takenIdsOf(sessions),
    latestAt,
    ...(options.now !== undefined ? { now: options.now } : {}),
    ...(options.random !== undefined ? { random: options.random } : {}),
  });
  await store.load();
  return store;
}
function pickBase(latest: MutableRefObject<UseReviewOptions>, loaded: LoadedReviewSession[]) {
  return latest.current.base ?? loaded[loaded.length - 1]?.session.base ?? '';
}
interface RestoreContext {
  latest: MutableRefObject<UseReviewOptions>;
  latestAt: (threadId: string) => string | undefined;
  storage: DraftStorage;
  workspace: WorkspaceAdapter;
  manuscriptDir: string;
}
async function restoreDraft(context: RestoreContext) {
  const loaded = await loadReviewSessions(context.workspace, context.manuscriptDir);
  const base = pickBase(context.latest, loaded.sessions);
  const options = context.latest.current;
  const store = await loadDraft(options, loaded.sessions, base, context.latestAt);
  const meta = await readSessionMeta(context.storage, reviewDraftStorageKey(
    options.scope ?? options.manuscriptDir,
    options.manuscriptDir,
  ));
  return { loaded, base, store, meta };
}
function useLatestAt() {
  const threadsRef = useRef<readonly Thread[]>([]);
  const latestAt = useCallback(
    (threadId: string) =>
      latestThreadAt(threadsRef.current.find((entry) => entry.id === threadId)),
    [],
  );
  return { threadsRef, latestAt };
}
function useLoadedReview(
  options: UseReviewOptions,
  latestAt: (threadId: string) => string | undefined,
) {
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
  const draftKey = useMemo(() => reviewDraftStorageKey(scope, manuscriptDir), [scope, manuscriptDir]);
  const staged = useSessionMeta(storage, draftKey, bump);
  const { restoreMeta } = staged;
  const reload = useCallback(async () => {
    const loaded = await loadReviewSessions(workspace, manuscriptDir);
    baseRef.current = pickBase(latest, loaded.sessions);
    setSessions(loaded.sessions);
    return loaded.sessions;
  }, [workspace, manuscriptDir]);
  useEffect(() => {
    let cancelled = false;
    storeRef.current = null;
    setLoading(true);
    void restoreDraft({ latest, latestAt, storage, workspace, manuscriptDir }).then((restored) => {
      if (cancelled) return;
      storeRef.current = restored.store;
      baseRef.current = restored.base;
      restoreMeta(restored.meta);
      setSessions(restored.loaded.sessions);
      setLoading(false);
      bump();
    });
    return () => { cancelled = true; };
  }, [workspace, manuscriptDir, scope, login, storage, latestAt, bump, restoreMeta]);

  return {
    sessions, loading, version, storeRef, baseRef, reload, bump, meta: staged.meta,
    setSessionMeta: staged.setSessionMeta, clearSessionMeta: staged.clearMeta,
    flushSessionMeta: staged.flushMeta,
  };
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
/** Track per-file revision counters bumped by immediate accepts. */
function useRevisions() {
  const [revisions, setRevisions] = useState<Record<string, number>>({});
  const bumpRevision = useCallback(
    (file: string) => setRevisions((c) => ({ ...c, [file]: (c[file] ?? 0) + 1 })),
    [],
  );
  return { revisions, bumpRevision };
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
  const { threadsRef, latestAt } = useLatestAt();
  const loaded = useLoadedReview(options, latestAt);
  const { revisions, bumpRevision } = useRevisions();
  const threads = useMemo<ViewThread[]>(() => {
    const draft = draftFold(loaded.storeRef.current?.toSession() ?? null, options, loaded.meta, false);
    const fold = toFoldSessions(loaded.sessions);
    if (draft !== null && draft.session.items.length > 0) fold.push(draft);
    const decider = authorityDecider({ login: options.login, canPush: options.canPush });
    return foldThreads(fold, decider).threads;
  }, [loaded.sessions, loaded.version, loaded.meta, options]);
  threadsRef.current = threads;
  const rounds = useMemo<ReviewRound[]>(() => {
    const draft = draftFold(loaded.storeRef.current?.toSession() ?? null, options, loaded.meta, true);
    const fold = toFoldSessions(loaded.sessions);
    if (draft !== null && (draft.session.items.length > 0 || hasSessionMeta(loaded.meta))) {
      fold.push(draft);
    }
    return foldRounds(fold, options.now?.() ?? new Date());
  }, [loaded.sessions, loaded.version, loaded.meta, options]);
  const actions = useActions({ loaded, options, threads, bumpRevision });
  const revisionActions = useRevisionActions(loaded.storeRef, loaded.bump);
  const view = useMemo(
    () => buildThreadView(threads, { me: options.login, blockOrder: [] }),
    [threads, options.login],
  );
  const fileRevision = useCallback((file: string): number => revisions[file] ?? 0, [revisions]);
  const unsavedCount = useMemo(
    () =>
      (loaded.storeRef.current?.unsavedCount() ?? 0) +
      (hasSessionMeta(loaded.meta) ? 1 : 0),
    [loaded.version, loaded.meta],
  );
  const saver = useSaver({
    ...options,
    threads,
    loaded,
    sessionMeta: loaded.meta,
    clearSessionMeta: loaded.clearSessionMeta,
    flushSessionMeta: loaded.flushSessionMeta,
  });
  return {
    threads, view, loading: loaded.loading, saving: saver.saving, unsavedCount,
    sessionMeta: loaded.meta, rounds, setSessionMeta: loaded.setSessionMeta,
    revisions, fileRevision, ...actions, ...revisionActions, save: saver.save,
  };
}
