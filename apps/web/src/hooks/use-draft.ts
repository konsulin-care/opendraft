/** Draft workflow controller: load, derive view, run actions and merge hunks. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectRecord } from '@opendraft/workspace';
import type { Decisions, Resolution, TreeMerge } from '@opendraft/manuscript';
import type { FsClient } from '../../../../packages/git/node_modules/isomorphic-git/index.js';
import type { AbortMergeResult, FinishMergeResult } from '../conflicts/finish';
import type { ConflictSession } from '../conflicts/session-store';
import { useEditorMode } from '../review/editor-mode';
import { draftView, type DraftView } from '../suggest/draft-view';
import type { SaveGitHubResult } from '../suggest/save';
import type { SuggestionStatus } from '../suggest/status';
import type { SendSuggestionInput, SendSuggestionResult, SendUpdateInput } from '../suggest/submit';
import { errorMessage, useRunner, useSnapshot, mergedNotice, persistDecision, restartNotice, undecidedCount, uniqueNames } from './use-draft-runner';
export const DRAFT_NOTICE_TIMEOUT_MS = 4000;
const SAVED_NOTICE = 'Saved to GitHub';
export interface DraftSnapshot {
  status: SuggestionStatus;
  pendingSaves?: number;
  session?: ConflictSession | null;
  conflictCount?: number;
}
export interface PublishDraftInput {
  owner?: string;
  repo?: string;
  private?: boolean;
}
/** Change flags (null = unknown) and upstream freshness for the header view. */
export interface DraftChangeInput {
  changes?: { sinceBase: boolean | null; sinceSync: boolean | null };
  upstreamAhead?: boolean;
}
export interface DraftActionContext {
  project: ProjectRecord;
}
export interface ConflictDeps {
  loadSession?: (project: ProjectRecord) => Promise<ConflictSession | null>;
  loadDecisions?: (project: ProjectRecord, merge: TreeMerge) => Promise<Decisions>;
  setDecision?: (project: ProjectRecord, hunkId: string, resolution: Resolution) => Promise<void>;
  finishMerge?: (context: DraftActionContext) => Promise<FinishMergeResult>;
  abortMerge?: (context: DraftActionContext) => Promise<AbortMergeResult>;
}
export interface UseDraftDeps extends ConflictDeps {
  load: (project: ProjectRecord) => Promise<DraftSnapshot>;
  /**
   * Re-read the project record after an action changed the stored source.
   * Called after a successful action; its record then drives the snapshot
   * refresh and the header view instead of the project prop.
   */
  onSourceChanged?: () => Promise<ProjectRecord | null | undefined>;
  /** Read manuscript block files at a commit sha for the change preview. */
  readForkBase?: (project: ProjectRecord, sha: string) => Promise<Map<string, string>>;
  save: (context: DraftActionContext) => Promise<SaveGitHubResult>;
  send: (context: DraftActionContext, input: SendSuggestionInput) => Promise<SendSuggestionResult>;
  update: (context: DraftActionContext, input: SendUpdateInput) => Promise<SaveGitHubResult>;
  startNew: (context: DraftActionContext) => Promise<unknown>;
  publish: (context: DraftActionContext, input: PublishDraftInput) => Promise<unknown>;
}
export interface DraftActions {
  save: () => Promise<void>;
  send: (input?: SendSuggestionInput) => Promise<void>;
  update: (input?: SendUpdateInput) => Promise<void>;
  startNew: () => Promise<void>;
  publish: (input?: PublishDraftInput) => Promise<void>;
}
export interface UseDraftResult extends DraftActions {
  status: SuggestionStatus | null;
  pendingSaves: number;
  view: DraftView;
  loading: boolean;
  busy: boolean;
  error: string | null;
  notice: string | null;
  session: ConflictSession | null;
  decisions: Decisions;
  conflictCount: number;
  resolveHunk: (id: string, resolution: Resolution) => Promise<void>;
  finishMerge: () => Promise<void>;
  abortMerge: () => Promise<void>;
  showingChanges: boolean;
  showChanges: () => Promise<void>;
}
interface ActionEffects {
  showNotice: (message: string) => void;
  setPendingSaves: (count: number) => void;
  currentStatus: () => SuggestionStatus | null;
}
function sentNotice(number: number): string {
  return `Suggestion #${number} sent`;
}
function useUi() {
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);
  const showNotice = useCallback((message: string): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    setNotice(message);
    timer.current = setTimeout(() => {
      timer.current = null;
      setNotice(null);
    }, DRAFT_NOTICE_TIMEOUT_MS);
  }, []);
  return { notice, setNotice, showNotice };
}
function createActions(
  deps: UseDraftDeps,
  runner: ReturnType<typeof useRunner>,
  effects: ActionEffects,
): DraftActions {
  const { run, context } = runner;
  const { showNotice, setPendingSaves, currentStatus } = effects;
  return {
    save: async () => {
      const action = context();
      if (action === null) return;
      const result = await run(() => deps.save(action));
      if (result?.kind === 'saved') showNotice(SAVED_NOTICE);
      if (result?.kind === 'merged') showNotice(mergedNotice(result.authors));
      if (result?.kind === 'pending') setPendingSaves(result.pendingSaves);
    },
    send: async (input = {}) => {
      const action = context();
      if (action === null) return;
      const result = await run(() => deps.send(action, input), { rethrow: true });
      if (result?.kind === 'created' || result?.kind === 'updated') {
        showNotice(sentNotice(result.number));
      }
      if (result?.kind === 'pending') setPendingSaves(result.pendingSaves);
    },
    update: async (input = {}) => {
      const action = context();
      if (action === null) return;
      const result = await run(() => deps.update(action, input), { rethrow: true });
      if (result?.kind === 'saved') {
        const number = currentStatus()?.number;
        showNotice(number === undefined ? SAVED_NOTICE : sentNotice(number));
      }
      if (result?.kind === 'pending') setPendingSaves(result.pendingSaves);
    },
    startNew: async () => {
      const action = context();
      if (action === null) return;
      const result = await run(() => deps.startNew(action));
      const kind = (result as { kind?: unknown } | null)?.kind;
      if (kind === 'restarted') showNotice(restartNotice(action.project));
    },
    publish: async (input = {}) => {
      const action = context();
      if (action === null) return;
      await run(() => deps.publish(action, input));
    },
  };
}

/** Read manuscript block files at a commit sha; see {@link UseDraftDeps}. */
async function readForkBaseFiles(project: ProjectRecord, sha: string): Promise<Map<string, string>> {
  const { openProjectFs } = await import('@opendraft/git');
  const iso = (await import('../../../../packages/git/node_modules/isomorphic-git/index.js')).default;
  const fs = openProjectFs(project.id) as unknown as FsClient;
  const files = new Map<string, string>();
  for (const path of await iso.listFiles({ fs, dir: '/repo', ref: sha })) {
    if (/^manuscripts\/[^/]+\/blocks\/[^/]+$/.test(path)) {
      const blob = await iso.readBlob({ fs, dir: '/repo', oid: sha, filepath: path });
      files.set(path, new TextDecoder().decode(blob.blob));
    }
  }
  return files;
}

function useMergeActions(
  deps: UseDraftDeps,
  snapshot: ReturnType<typeof useSnapshot>,
  ui: ReturnType<typeof useUi>,
  runner: ReturnType<typeof useRunner>,
) {
  const { run, context } = runner;
  const resolveHunk = useCallback(async (id: string, resolution: Resolution): Promise<void> => {
    const action = context();
    if (action === null) return;
    try {
      await persistDecision(action.project, id, resolution, deps);
      snapshot.addDecision(id, resolution);
    } catch (thrown) {
      snapshot.setError(errorMessage(thrown));
    }
  }, [context, deps, snapshot.addDecision, snapshot.setError]);
  const finishMerge = useCallback(async (): Promise<void> => {
    const action = context();
    if (action === null || deps.finishMerge === undefined) return;
    const pending = snapshot.session;
    const result = await run(() => deps.finishMerge!(action));
    if (result?.kind === 'merged') {
      const names = uniqueNames(pending?.authors);
      const count = Object.keys(pending?.authors ?? {}).length || names.length;
      ui.showNotice(mergedNotice(names, count));
      snapshot.clearSession();
    } else if (result?.kind === 'restart') {
      ui.showNotice(restartNotice(action.project));
      snapshot.clearSession();
    } else if (result?.kind === 'unresolved') {
      snapshot.setError(`Resolve ${result.count} conflicts first`);
    }
  }, [context, deps.finishMerge, run, snapshot, ui]);
  const abortMerge = useCallback(async (): Promise<void> => {
    const action = context();
    if (action === null || deps.abortMerge === undefined) return;
    const result = await run(() => deps.abortMerge!(action));
    if (result?.kind === 'aborted') snapshot.clearSession();
  }, [context, deps.abortMerge, run, snapshot]);
  return { resolveHunk, finishMerge, abortMerge };
}

function useShowChanges(project: ProjectRecord | null, deps: UseDraftDeps) {
  const { diffBase, setDiffBase, clearDiffBase } = useEditorMode();
  const showChanges = useCallback(async (): Promise<void> => {
    if (diffBase !== null) {
      clearDiffBase();
      return;
    }
    if (project === null || project.source.kind !== 'github') return;
    const sha = project.source.forkBase;
    if (sha === undefined) return;
    setDiffBase(await (deps.readForkBase ?? readForkBaseFiles)(project, sha));
  }, [clearDiffBase, deps.readForkBase, diffBase, project, setDiffBase]);
  return { showChanges, showingChanges: diffBase !== null };
}

/**
 * Load, run and refresh the draft workflow; see {@link UseDraftResult}.
 *
 * @param project - Active project, or null before boot completes.
 * @param deps - Draft workflow dependencies.
 * @param pendingReview - Unsaved review-item count reported by the editor.
 * @param changeInput - Change-tracker flags and upstream freshness forwarded to draftView.
 * @returns Draft actions, remote status and the derived header view.
 */
export function useDraft(
  project: ProjectRecord | null,
  deps: UseDraftDeps,
  pendingReview = 0,
  changeInput: DraftChangeInput = {},
): UseDraftResult {
  const snapshot = useSnapshot(project, deps);
  const ui = useUi();
  const [sourceProject, setSourceProject] = useState<ProjectRecord | null>(project);
  useEffect(() => { setSourceProject(project); }, [project]);
  const runner = useRunner(project, {
    refresh: snapshot.refresh,
    setError: snapshot.setError,
    setNotice: ui.setNotice,
    onSourceChanged: deps.onSourceChanged,
    setSourceProject,
  });
  const actions = createActions(deps, runner, {
    showNotice: ui.showNotice,
    setPendingSaves: snapshot.setPendingSaves,
    currentStatus: () => snapshot.status,
  });
  const merge = useMergeActions(deps, snapshot, ui, runner);
  const { showChanges, showingChanges } = useShowChanges(project, deps);
  const view = draftView({
    source: sourceProject?.source ?? { kind: 'local' },
    state: snapshot.status?.state ?? 'local-only',
    pendingSaves: snapshot.pendingSaves,
    pendingReview,
    changes: changeInput.changes,
    upstreamAhead: changeInput.upstreamAhead,
  });
  return {
    ...actions,
    ...merge,
    showChanges,
    showingChanges,
    status: snapshot.status,
    pendingSaves: snapshot.pendingSaves,
    view,
    loading: snapshot.loading,
    busy: runner.busy,
    error: snapshot.error,
    notice: ui.notice,
    session: snapshot.session,
    decisions: snapshot.decisions,
    conflictCount: snapshot.session === null ? 0 : undecidedCount(snapshot.session.merge, snapshot.decisions),
  };
}

export default useDraft;
