/** Serializes draft actions, records errors and resolves conflict sessions. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Decisions, Resolution, TreeMerge } from '@opendraft/manuscript';
import type { ProjectRecord } from '@opendraft/workspace';
import type { ConflictSession } from '../conflicts/session-store';
import type { SuggestionStatus } from '../suggest/status';
import type { ConflictDeps, DraftActionContext, DraftSnapshot, UseDraftDeps } from './use-draft';

/** Convert an unknown thrown value into a display message. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface RunnerReport {
  refresh: (override?: ProjectRecord | null) => Promise<void>;
  setError: (error: string | null) => void;
  setNotice: (notice: string | null) => void;
  /** Re-read the project record so the snapshot and view use the fresh source. */
  onSourceChanged?: () => Promise<ProjectRecord | null | undefined>;
  /** Adopt the record returned by {@link onSourceChanged} for the header view. */
  setSourceProject?: (project: ProjectRecord | null) => void;
}

interface RunOptions {
  /** Rethrow the original failure after it has been recorded in state. */
  rethrow?: boolean;
}

/** Build the toast text for a completed merge. */
export function mergedNotice(names: string[], count = names.length): string {
  const shown = names.map((name) => (name.startsWith('@') ? name : `@${name}`)).join(', ');
  return `Merged ${count} changes from ${shown}`;
}

/** Build the toast text for a completed restart. */
export function restartNotice(project: ProjectRecord): string {
  const source = project.source;
  const branch = source.kind === 'github' ? source.upstream.defaultBranch : 'main';
  return `Started a new draft from the latest ${branch}.`;
}

/** Distinct remote author names of a session, in discovery order. */
export function uniqueNames(authors: Record<string, { name: string }[]> | undefined): string[] {
  const seen = new Set<string>();
  for (const entries of Object.values(authors ?? {})) {
    for (const entry of entries) seen.add(entry.name);
  }
  return [...seen];
}

/** Count the conflict hunks of a merge without a decision. */
export function undecidedCount(merge: TreeMerge, decisions: Decisions): number {
  let count = 0;
  for (const file of merge.files) {
    for (const segment of file.segments) {
      if (segment.kind === 'conflict' && decisions[segment.hunk.id] === undefined) count += 1;
    }
  }
  return count;
}

async function defaultStore(project: ProjectRecord) {
  const [{ workspaceManager }, store, storage] = await Promise.all([
    import('@opendraft/workspace'),
    import('../conflicts/session-store'),
    import('../conflicts/workspace-conflict-storage'),
  ]);
  return store.createConflictSessionStore(
    storage.createWorkspaceConflictStorage(await workspaceManager.get(project.id)),
  );
}

/** Load the pending session from the injected or workspace store. */
export async function sessionFor(
  project: ProjectRecord,
  snapshot: DraftSnapshot,
  deps: ConflictDeps,
): Promise<ConflictSession | null> {
  if (deps.loadSession) return deps.loadSession(project);
  if (snapshot.session !== undefined) return snapshot.session;
  if ((snapshot.conflictCount ?? 0) > 0) return (await defaultStore(project)).loadSession();
  return null;
}

/** Load decisions for a session from the injected or workspace store. */
export async function decisionsFor(
  project: ProjectRecord,
  snapshot: DraftSnapshot,
  session: ConflictSession | null,
  deps: ConflictDeps,
): Promise<Decisions> {
  if (session === null) return {};
  if (deps.loadDecisions) return deps.loadDecisions(project, session.merge);
  if (!deps.loadSession && snapshot.session === undefined && (snapshot.conflictCount ?? 0) > 0) {
    return (await defaultStore(project)).decisionsFor(session.merge);
  }
  return {};
}

/** Persist one hunk decision through the injected or workspace store. */
export async function persistDecision(
  project: ProjectRecord,
  hunkId: string,
  resolution: Resolution,
  deps: ConflictDeps,
): Promise<void> {
  if (deps.setDecision) return deps.setDecision(project, hunkId, resolution);
  await (await defaultStore(project)).setDecision(hunkId, resolution);
}

function useLoadEffect(
  projectId: string | undefined,
  refresh: () => Promise<void>,
  setError: (error: string | null) => void,
  setLoading: (loading: boolean) => void,
): void {
  useEffect(() => {
    let cancelled = false;
    const load = async (initial: boolean): Promise<void> => {
      try {
        await refresh();
      } catch (thrown) {
        if (!cancelled) setError(errorMessage(thrown));
      } finally {
        if (initial && !cancelled) setLoading(false);
      }
    };
    setLoading(true);
    void load(true);
    const onFocus = (): void => void load(false);
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
    };
  }, [projectId, refresh, setError, setLoading]);
}

/** Load the draft snapshot, conflict session and decisions for a project. */
export function useSnapshot(project: ProjectRecord | null, deps: UseDraftDeps) {
  const [status, setStatus] = useState<SuggestionStatus | null>(null);
  const [pendingSaves, setPendingSaves] = useState(0);
  const [session, setSession] = useState<ConflictSession | null>(null);
  const [decisions, setDecisions] = useState<Decisions>({});
  const [loading, setLoading] = useState(project !== null);
  const [error, setError] = useState<string | null>(null);
  const latestDeps = useRef(deps);
  const latestProject = useRef(project);
  latestDeps.current = deps;
  latestProject.current = project;
  const refresh = useCallback(async (override?: ProjectRecord | null): Promise<void> => {
    const active = override ?? latestProject.current;
    if (active === null) {
      setStatus(null);
      setPendingSaves(0);
      setSession(null);
      setDecisions({});
      setLoading(false);
      return;
    }
    const snapshot = await latestDeps.current.load(active);
    setStatus(snapshot.status);
    setPendingSaves(snapshot.pendingSaves ?? 0);
    const nextSession = await sessionFor(active, snapshot, latestDeps.current);
    setSession(nextSession);
    setDecisions(await decisionsFor(active, snapshot, nextSession, latestDeps.current));
  }, []);
  const addDecision = useCallback((id: string, resolution: Resolution): void => {
    setDecisions((current) => ({ ...current, [id]: resolution }));
  }, []);
  const clearSession = useCallback((): void => setSession(null), []);
  useLoadEffect(project?.id, refresh, setError, setLoading);
  return {
    status, pendingSaves, session, decisions, loading, error,
    setError, setPendingSaves, refresh, addDecision, clearSession,
  };
}

/**
 * Reload the project source and refresh the snapshot after one action.
 *
 * @param report - Runner callbacks for reloading, refreshing and errors.
 * @param failed - True when the action threw, so the reload is skipped.
 */
async function finishRun(
  report: Pick<RunnerReport, 'refresh' | 'setError' | 'onSourceChanged' | 'setSourceProject'>,
  failed: boolean,
): Promise<void> {
  const { refresh, setError, onSourceChanged, setSourceProject } = report;
  let fresh: ProjectRecord | null | undefined;
  if (!failed && onSourceChanged !== undefined) {
    try {
      fresh = await onSourceChanged();
    } catch (thrown) {
      setError(errorMessage(thrown));
    }
  }
  if (fresh) setSourceProject?.(fresh);
  try {
    await refresh(fresh ?? undefined);
  } catch (thrown) {
    setError(errorMessage(thrown));
  }
}

/**
 * Build the action runner for the draft workflow.
 *
 * @param project - Active project, or null when nothing is open.
 * @param report - Effect callbacks for refreshing and recording state.
 * @returns Busy flag, guarded run function and action context factory.
 */
export function useRunner(
  project: ProjectRecord | null,
  report: RunnerReport,
) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const latestProject = useRef(project);
  latestProject.current = project;
  const { refresh, setError, setNotice, onSourceChanged, setSourceProject } = report;
  const run = useCallback(
    async <T,>(
      work: () => Promise<T>,
      options: RunOptions = {},
    ): Promise<T | null> => {
      if (busyRef.current) return null;
      busyRef.current = true;
      setBusy(true);
      setError(null);
      setNotice(null);
      let result: T | null = null;
      let failure: unknown;
      let failed = false;
      try {
        result = await work();
      } catch (thrown) {
        failed = true;
        failure = thrown;
        setError(errorMessage(thrown));
      } finally {
        await finishRun({ refresh, setError, onSourceChanged, setSourceProject }, failed);
        busyRef.current = false;
        setBusy(false);
      }
      if (failed && options.rethrow) throw failure;
      return result;
    },
    [onSourceChanged, refresh, setError, setSourceProject, setNotice],
  );
  const context = useCallback((): DraftActionContext | null => {
    const active = latestProject.current;
    return active === null ? null : { project: active };
  }, []);
  return { busy, run, context };
}
