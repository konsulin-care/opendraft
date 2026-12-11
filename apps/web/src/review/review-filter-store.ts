/**
 * Local storage of the review sidebar filter, per project.
 *
 * The filter is stored under `opendraft:review-filter:<projectKey>`. Broken
 * JSON, a wrongly shaped value or a storage access error (private mode) all
 * fall back silently so the sidebar always opens with a usable filter.
 */

import { useCallback, useState } from 'react';
import type { ThreadKind } from '@opendraft/review';

import type { StatusOption, ThreadFilterSet } from './thread-filter';

/** Prefix of every stored filter key. */
const STORAGE_PREFIX = 'opendraft:review-filter:';

/** Valid status buckets. */
const STATUS_OPTIONS: readonly StatusOption[] = [
  'open',
  'accepted',
  'rejected',
  'resolved',
  'outdated',
];

/** Valid thread kinds. */
const KIND_OPTIONS: readonly ThreadKind[] = ['suggestion', 'comment'];

/**
 * Build the storage key of a project's filter.
 *
 * @param projectKey - Key identifying the project.
 * @returns Local storage key.
 */
function storageKey(projectKey: string): string {
  return `${STORAGE_PREFIX}${projectKey}`;
}

/**
 * Read the local storage object, tolerating environments where access throws.
 *
 * @returns The storage, or null when it is unavailable.
 */
function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Check that a value is a plain object.
 *
 * @param value - Value being narrowed.
 * @returns True when the value is a non-null, non-array object.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Check that every entry of a value is a string.
 *
 * @param value - Candidate array.
 * @returns True when the value is an array of strings.
 */
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

/**
 * Validate the people group.
 *
 * @param value - Candidate people object.
 * @returns True when the shape is valid.
 */
function isPeople(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return (
    typeof value.mine === 'boolean' &&
    typeof value.mentions === 'boolean' &&
    isStringArray(value.reviewers)
  );
}

/**
 * Validate a parsed filter stored in local storage.
 *
 * @param value - Parsed JSON value.
 * @returns True when the value is a complete {@link ThreadFilterSet}.
 */
function isFilterSet(value: unknown): value is ThreadFilterSet {
  if (!isRecord(value)) return false;
  const status = value.status;
  const kinds = value.kinds;
  const sections = value.sections;
  const round = value.round;
  return (
    Array.isArray(status) &&
    status.every((entry) => STATUS_OPTIONS.includes(entry as StatusOption)) &&
    Array.isArray(kinds) &&
    kinds.every((entry) => KIND_OPTIONS.includes(entry as ThreadKind)) &&
    isPeople(value.people) &&
    isStringArray(sections) &&
    (round === null || typeof round === 'number')
  );
}

/**
 * Load a project's stored filter.
 *
 * @param projectKey - Key identifying the project, or undefined when unknown.
 * @param fallback - Filter returned when nothing valid is stored.
 * @returns The stored filter, or the fallback.
 */
export function loadFilter(
  projectKey: string | undefined,
  fallback: ThreadFilterSet,
): ThreadFilterSet {
  if (!projectKey || projectKey.length === 0) return fallback;
  const storage = getStorage();
  if (storage === null) return fallback;
  try {
    const raw = storage.getItem(storageKey(projectKey));
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return isFilterSet(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Persist a project's filter.
 *
 * Does nothing without a project key and swallows storage errors.
 *
 * @param projectKey - Key identifying the project, or undefined when unknown.
 * @param filter - Filter to store.
 * @returns Nothing.
 */
export function saveFilter(projectKey: string | undefined, filter: ThreadFilterSet): void {
  if (!projectKey || projectKey.length === 0) return;
  const storage = getStorage();
  if (storage === null) return;
  try {
    storage.setItem(storageKey(projectKey), JSON.stringify(filter));
  } catch {
    // Storage full or denied: keep the in-memory filter working.
  }
}

/**
 * Track a filter persisted per project.
 *
 * The initial value comes from storage; every update is written back.
 *
 * @param projectKey - Key identifying the project, or undefined when unknown.
 * @param fallback - Filter used when nothing valid is stored.
 * @returns The current filter and a setter that persists updates.
 */
export function usePersistedFilter(
  projectKey: string | undefined,
  fallback: ThreadFilterSet,
): [ThreadFilterSet, (next: ThreadFilterSet) => void] {
  const [filter, setFilter] = useState<ThreadFilterSet>(() => loadFilter(projectKey, fallback));

  const update = useCallback(
    (next: ThreadFilterSet): void => {
      setFilter(next);
      saveFilter(projectKey, next);
    },
    [projectKey],
  );

  return [filter, update];
}
