import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectSource, WorkspaceAdapter } from '@opendraft/workspace';
import { isObservedWorkspace } from '@opendraft/workspace';
import { isIgnoredPath, openProjectFs, readTreeOids } from '@opendraft/git';
import { createChangeTracker } from '../suggest/change-tracker';
import type { ChangeSnapshot, ChangeTracker } from '../suggest/change-tracker';
import { rescanChanges } from '../suggest/change-scan';
import { isBinaryPath, isSuggestionPath } from '../suggest/file-diff';

/** Minimal project surface. */
export interface TrackedProject {
  id: string;
  source: ProjectSource;
}

/** Snapshot storage. */
export interface SnapshotStorage {
  load(key: string): ChangeSnapshot | null;
  save(key: string, snapshot: ChangeSnapshot): void;
}

/** Injectable dependencies. */
export interface ChangeTrackerDeps {
  loadOids?: (project: TrackedProject, sha: string) => Promise<ReadonlyMap<string, string>>;
  isCommittable?: (project: TrackedProject, path: string, content: string | null) => boolean | Promise<boolean>;
  storage?: SnapshotStorage;
  timeoutMs?: number;
}

/** Hook result. */
export interface ChangeTrackerState {
  sinceBase: boolean | null;
  sinceSync: boolean | null;
  changedPaths: string[];
  recheck: (options?: { full?: boolean }) => Promise<boolean | null>;
}

const oidCache = new Map<string, Promise<Map<string, string>>>();

function defaultLoadOids(project: TrackedProject, sha: string): Promise<Map<string, string>> {
  let p = oidCache.get(sha);
  if (!p) {
    p = readTreeOids(openProjectFs(project.id) as unknown as Parameters<typeof readTreeOids>[0], '/repo', sha);
    p.catch(() => oidCache.delete(sha));
    oidCache.set(sha, p);
  }
  return p;
}

async function defaultIsCommittable(
  project: TrackedProject,
  path: string,
  content: string | null,
): Promise<boolean> {
  if (!isSuggestionPath(path) || isBinaryPath(path, content)) return false;
  const fs = openProjectFs(project.id).promises;
  const read = async (p: string): Promise<string | null> => {
    try {
      return (await fs.readFile(`/repo/${p}`, { encoding: 'utf8' })) as string;
    } catch {
      return null;
    }
  };
  return !(await isIgnoredPath(read, path));
}

const localStore: SnapshotStorage = {
  load(key) {
    try {
      const raw = globalThis.localStorage?.getItem(key);
      return raw ? (JSON.parse(raw) as ChangeSnapshot) : null;
    } catch {
      return null;
    }
  },
  save(key, snapshot) {
    try {
      globalThis.localStorage?.setItem(key, JSON.stringify(snapshot));
    } catch {
      /* ignore quota errors */
    }
  },
};

interface Shas {
  base: string;
  synced: string;
}

function shasOf(source: ProjectSource): Shas | null {
  if (source.kind !== 'github' || !source.syncedSha) return null;
  return { base: source.forkBase ?? source.syncedSha, synced: source.syncedSha };
}

type PublishedState = Omit<ChangeTrackerState, 'recheck'>;
type TrackerRef = { current: { tracker: ChangeTracker; known: string[] } | null };

interface StartArgs {
  project: TrackedProject;
  workspace: WorkspaceAdapter;
  shas: Shas;
  deps: ChangeTrackerDeps;
  trackerRef: TrackerRef;
  publish: (tracker: ChangeTracker) => void;
}

function startTracking(a: StartArgs): () => void {
  const { project, workspace, shas, trackerRef, publish } = a;
  let cancelled = false;
  const cleanups: Array<() => void> = [];
  const storage = a.deps.storage ?? localStore;
  const key = `opendraft:changes:${project.id}:${shas.base}:${shas.synced}`;
  void (async () => {
    const load = a.deps.loadOids ?? defaultLoadOids;
    let baseOids: ReadonlyMap<string, string>;
    let syncedOids: ReadonlyMap<string, string>;
    try {
      [baseOids, syncedOids] = await Promise.all([load(project, shas.base), load(project, shas.synced)]);
    } catch {
      return;
    }
    if (cancelled) return;
    const committable = a.deps.isCommittable ?? defaultIsCommittable;
    const tracker = createChangeTracker({
      baseOids,
      syncedOids,
      isCommittable: (p, c) => committable(project, p, c),
      snapshot: storage.load(key) ?? undefined,
    });
    const known = [...new Set([...baseOids.keys(), ...syncedOids.keys()])];
    trackerRef.current = { tracker, known };
    cleanups.push(
      tracker.subscribe(() => {
        storage.save(key, tracker.snapshot());
        if (!cancelled) publish(tracker);
      }),
    );
    if (isObservedWorkspace(workspace)) {
      cleanups.push(workspace.subscribe((p, c) => void tracker.record(p, c)));
    }
    const result = await rescanChanges(tracker, workspace, { knownPaths: known, timeoutMs: a.deps.timeoutMs });
    if (!cancelled && result === 'done') publish(tracker);
  })();
  return () => {
    cancelled = true;
    for (const c of cleanups) c();
  };
}

const EMPTY: PublishedState = { sinceBase: null, sinceSync: null, changedPaths: [] };

function toState(tracker: ChangeTracker): PublishedState {
  const changedPaths = tracker.changed('base');
  return { sinceBase: changedPaths.length > 0, sinceSync: tracker.changed('synced').length > 0, changedPaths };
}

/**
 * Track whether the workspace differs from the fork base and synced trees.
 * @param args project, workspace and optional injectable deps
 * @returns change flags (null = unknown), changed paths vs base and a recheck function
 */
export function useChangeTracker(args: {
  project: TrackedProject | null;
  workspace: WorkspaceAdapter | null;
  deps?: ChangeTrackerDeps;
}): ChangeTrackerState {
  const { project, workspace, deps } = args;
  const [state, setState] = useState<PublishedState>(EMPTY);
  const trackerRef = useRef<{ tracker: ChangeTracker; known: string[] } | null>(null);
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const { base: baseSha, synced: syncedSha } = (project ? shasOf(project.source) : null) ?? { base: null, synced: null };
  const publish = useCallback((tracker: ChangeTracker): void => setState(toState(tracker)), []);
  const projectRef = useRef(project);
  projectRef.current = project;
  const projectId = project?.id ?? null;
  useEffect(() => {
    trackerRef.current = null;
    setState(EMPTY);
    const p = projectRef.current;
    if (!p || !workspace || !baseSha || !syncedSha) return;
    return startTracking({
      project: p,
      workspace,
      shas: { base: baseSha, synced: syncedSha },
      deps: depsRef.current ?? {},
      trackerRef,
      publish,
    });
  }, [projectId, workspace, baseSha, syncedSha, publish]);

  const recheck = useCallback(
    async (options?: { full?: boolean }): Promise<boolean | null> => {
      const current = trackerRef.current;
      if (!current || !workspace) return null;
      const result = await rescanChanges(current.tracker, workspace, {
        knownPaths: current.known,
        full: options?.full,
        timeoutMs: depsRef.current?.timeoutMs,
      });
      if (result !== 'done') return null;
      publish(current.tracker);
      return current.tracker.changed('base').length > 0;
    },
    [workspace, publish],
  );

  return { ...state, recheck };
}
