/**
 * Persistence of the demo tour's "already seen" flag and current step.
 *
 * Keys are unprefixed (`demo-tour-seen`, `demo-tour-step`): inside a booted
 * scenario the storage namespace prefixes every `localStorage` key with
 * `od-demo-<scenarioId>-`, so Restart clears them automatically and the tour
 * runs again. Every access is guarded so a throwing or missing storage degrades
 * to the default instead of breaking the demo.
 */

/** Unprefixed key holding the tour-seen flag. */
export const TOUR_SEEN_KEY = 'demo-tour-seen';

/** Unprefixed key holding the persisted tour step index. */
export const TOUR_STEP_KEY = 'demo-tour-step';

/** Storage subset the read needs. */
type TourStorageReader = Pick<Storage, 'getItem'>;

/** Storage subset the writers need. */
type TourStorageWriter = Pick<Storage, 'setItem' | 'removeItem'>;

/**
 * Resolve the storage to use, or undefined when the browser has none.
 * @param storage - Explicit storage, or undefined to use `window.localStorage`.
 * @returns The storage to read or write, or undefined when unavailable.
 */
function resolveStorage(storage?: TourStorageReader | TourStorageWriter): unknown {
  if (storage) return storage;
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Report whether the tour has already been seen in this scenario namespace.
 * @param storage - Storage to read; defaults to `window.localStorage`.
 * @returns True when the flag is set, false when absent or unreadable.
 */
export function isTourSeen(storage?: TourStorageReader): boolean {
  const target = resolveStorage(storage) as TourStorageReader | undefined;
  if (!target) return false;
  try {
    return target.getItem(TOUR_SEEN_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * Mark the tour as seen so it does not auto-open again.
 * @param storage - Storage to write; defaults to `window.localStorage`.
 */
export function markTourSeen(storage?: TourStorageWriter): void {
  const target = resolveStorage(storage) as TourStorageWriter | undefined;
  if (!target) return;
  try {
    target.setItem(TOUR_SEEN_KEY, '1');
  } catch {
    // Storage may be full or blocked; the tour simply opens again next time.
  }
}

/**
 * Remove the seen flag so the tour auto-opens again on the next visit.
 * @param storage - Storage to clean; defaults to `window.localStorage`.
 */
export function clearTourSeen(storage?: TourStorageWriter): void {
  const target = resolveStorage(storage) as TourStorageWriter | undefined;
  if (!target) return;
  try {
    target.removeItem(TOUR_SEEN_KEY);
  } catch {
    // Nothing to clean when storage is unavailable.
  }
}

/**
 * Read the persisted tour step index.
 * @param storage - Storage to read; defaults to `window.localStorage`.
 * @returns The stored non-negative integer index, or 0 when absent or invalid.
 */
export function readTourStep(storage?: TourStorageReader): number {
  const target = resolveStorage(storage) as TourStorageReader | undefined;
  if (!target) return 0;
  try {
    const raw = target.getItem(TOUR_STEP_KEY);
    if (raw === null) return 0;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

/**
 * Persist the current tour step index.
 * @param index - Zero-based step index to store.
 * @param storage - Storage to write; defaults to `window.localStorage`.
 */
export function writeTourStep(index: number, storage?: TourStorageWriter): void {
  const target = resolveStorage(storage) as TourStorageWriter | undefined;
  if (!target) return;
  try {
    target.setItem(TOUR_STEP_KEY, String(index));
  } catch {
    // Storage may be full or blocked; the tour resumes from the start next time.
  }
}

/**
 * Remove persisted tour progress so the tour starts at the first step again.
 * @param storage - Storage to clean; defaults to `window.localStorage`.
 */
export function clearTourStep(storage?: TourStorageWriter): void {
  const target = resolveStorage(storage) as TourStorageWriter | undefined;
  if (!target) return;
  try {
    target.removeItem(TOUR_STEP_KEY);
  } catch {
    // Nothing to clean when storage is unavailable.
  }
}
