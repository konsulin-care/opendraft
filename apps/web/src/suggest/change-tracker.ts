import { gitBlobOid } from '@opendraft/git';

/** Serializable changed-path sets. */
export interface ChangeSnapshot {
  base: string[];
  synced: string[];
}

/** Tracker init options. */
export interface ChangeTrackerInit {
  baseOids: ReadonlyMap<string, string>;
  syncedOids: ReadonlyMap<string, string>;
  isCommittable: (path: string, content: string | null) => boolean | Promise<boolean>;
  snapshot?: ChangeSnapshot;
}

/** Change tracker API. */
export interface ChangeTracker {
  record(path: string, content: string | null): Promise<void>;
  changed(kind: 'base' | 'synced'): string[];
  snapshot(): ChangeSnapshot;
  subscribe(listener: () => void): () => void;
}

/**
 * Create a tracker of paths changed vs the base and synced trees.
 * @param init oid maps, committable predicate and optional snapshot
 * @returns the tracker
 */
export function createChangeTracker(init: ChangeTrackerInit): ChangeTracker {
  const base = new Set(init.snapshot?.base ?? []);
  const synced = new Set(init.snapshot?.synced ?? []);
  const listeners = new Set<() => void>();

  const apply = (set: Set<string>, path: string, on: boolean): boolean => {
    if (on === set.has(path)) return false;
    if (on) set.add(path);
    else set.delete(path);
    return true;
  };

  return {
    async record(path, content) {
      const ok = await init.isCommittable(path, content);
      let b = false;
      let s = false;
      if (ok) {
        if (content === null) {
          b = init.baseOids.has(path);
          s = init.syncedOids.has(path);
        } else {
          const oid = await gitBlobOid(content);
          b = init.baseOids.get(path) !== oid;
          s = init.syncedOids.get(path) !== oid;
        }
      }
      const c1 = apply(base, path, b);
      const c2 = apply(synced, path, s);
      if (c1 || c2) for (const l of listeners) l();
    },
    changed(kind) {
      return [...(kind === 'base' ? base : synced)].sort();
    },
    snapshot() {
      return { base: [...base].sort(), synced: [...synced].sort() };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
