/**
 * React state for staged session meta. Kept apart from `use-review-save.ts` so
 * the save wiring stays within the file size budget.
 */

import { useCallback, useRef, useState } from 'react';

import type { DraftStorage } from './draft-store';
import { clearSessionMeta, writeSessionMeta } from './session-meta';
import type { SessionMeta } from './session-meta';

/**
 * Whether staged meta carries a verdict or request worth delivering.
 *
 * @param meta - Staged session meta.
 * @returns `true` when at least one field is set.
 */
export function hasSessionMeta(meta: SessionMeta): boolean {
  return meta.verdict !== undefined || meta.request !== undefined;
}

/**
 * Merge a partial meta patch into the current staged meta.
 *
 * A key present in the patch replaces the current value; a key explicitly set
 * to `undefined` removes only that key.
 *
 * @param current - Current staged meta.
 * @param patch - Fields to merge into the current meta.
 * @returns A new merged meta object.
 */
export function mergeSessionMeta(current: SessionMeta, patch: SessionMeta): SessionMeta {
  const next: SessionMeta = { ...current };
  if ('verdict' in patch) {
    if (patch.verdict === undefined) delete next.verdict;
    else next.verdict = patch.verdict;
  }
  if ('request' in patch) {
    if (patch.request === undefined) delete next.request;
    else next.request = patch.request;
  }
  if ('from' in patch) {
    if (patch.from === undefined) delete next.from;
    else next.from = patch.from;
  }
  return next;
}

/**
 * Whether staged meta should be persisted under the draft key.
 *
 * @param meta - Staged session meta.
 * @returns `true` when a verdict, request or from is staged.
 */
function isPersistableMeta(meta: SessionMeta): boolean {
  return hasSessionMeta(meta) || meta.from !== undefined;
}

/** Staged session meta plus the actions that persist and clear it. */
export interface StagedSessionMeta {
  /** Verdict, request and from staged for the next save. */
  meta: SessionMeta;
  /** Merge a partial meta into the staged meta and persist it under the draft key. */
  setSessionMeta(patch: SessionMeta): void;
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
  const current = useRef<SessionMeta>(meta);
  const pending = useRef<Promise<void>>(Promise.resolve());
  const persist = useCallback(
    (next: SessionMeta) => {
      current.current = next;
      setMeta(next);
      onChange();
      pending.current = (isPersistableMeta(next)
        ? writeSessionMeta(storage, draftKey, next)
        : clearSessionMeta(storage, draftKey)
      ).catch(() => undefined);
    },
    [storage, draftKey, onChange],
  );
  const setSessionMeta = useCallback(
    (patch: SessionMeta) => {
      persist(mergeSessionMeta(current.current, patch));
    },
    [persist],
  );
  const restoreMeta = useCallback((next: SessionMeta) => {
    current.current = next;
    setMeta(next);
  }, []);
  const flushMeta = useCallback(() => pending.current, []);
  const clearMeta = useCallback(async () => {
    await pending.current;
    current.current = {};
    setMeta({});
    await clearSessionMeta(storage, draftKey);
  }, [storage, draftKey]);
  return { meta, setSessionMeta, restoreMeta, flushMeta, clearMeta };
}
