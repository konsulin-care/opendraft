/**
 * React hook that keeps the upstream freshness of a GitHub-backed draft current.
 *
 * A check runs on mount, whenever the revision key changes, on window focus
 * (debounced to one check per minute since the last finished check), on the
 * `online` event and through the returned `recheck` action. Checks never
 * overlap: while one is in flight every further trigger is dropped. When the
 * hook is disabled the check function is never called.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Freshness } from '../suggest/freshness';

/** Minimum time between a finished check and a focus-triggered one. */
export const FOCUS_DEBOUNCE_MS = 60_000;

/** Input of {@link useFreshness}. */
export interface UseFreshnessInput {
  /** Whether checks and listeners are active. */
  enabled: boolean;
  /** Key that changes after every save or push; triggers a re-check. */
  revision: string;
  /** Performs the freshness check. */
  check: () => Promise<Freshness>;
}

/** State and actions exposed by {@link useFreshness}. */
export interface UseFreshnessResult {
  /** Latest freshness outcome, or null before the first check resolves. */
  freshness: Freshness | null;
  /** Run a check now (subject to the enabled flag and single-flight guard). */
  recheck: () => Promise<void>;
}

/**
 * Keep a ref pointing at the latest value of a prop.
 *
 * @param value - Current value of the prop.
 * @returns Ref that always holds the latest value.
 */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}

/**
 * Subscribe to upstream freshness changes of a draft.
 *
 * @param input - Hook input: enabled flag, revision key and check function.
 * @returns Latest freshness and a manual re-check action.
 */
export function useFreshness({ enabled, revision, check }: UseFreshnessInput): UseFreshnessResult {
  const [freshness, setFreshness] = useState<Freshness | null>(null);
  const checkRef = useLatest(check);
  const enabledRef = useLatest(enabled);
  const inFlightRef = useRef(false);
  const lastFinishedRef = useRef<number | null>(null);

  const run = useCallback(async (): Promise<void> => {
    if (!enabledRef.current || inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const result = await checkRef.current();
      setFreshness(result);
    } finally {
      inFlightRef.current = false;
      lastFinishedRef.current = Date.now();
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void run();
  }, [enabled, revision, run]);

  useEffect(() => {
    if (!enabled) return;
    const onFocus = (): void => {
      const lastFinished = lastFinishedRef.current;
      if (lastFinished !== null && Date.now() - lastFinished < FOCUS_DEBOUNCE_MS) return;
      void run();
    };
    const onOnline = (): void => {
      void run();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [enabled, run]);

  const recheck = useCallback((): Promise<void> => run(), [run]);

  return { freshness, recheck };
}
