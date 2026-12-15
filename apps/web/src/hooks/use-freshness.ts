/**
 * React hook that keeps the upstream freshness of a GitHub-backed draft current.
 *
 * A check runs on mount, whenever the revision key changes, on window focus
 * (debounced to one check per minute since the last finished check), on the
 * `online` event, on a three-minute poll while the document is visible and
 * through the returned `recheck` action. Checks never overlap: while one is in
 * flight every further trigger is dropped. A rate-limited answer pauses every
 * trigger until the advertised retry delay has elapsed and keeps the last
 * non-rate-limited freshness. When the hook is disabled the check function is
 * never called.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { Freshness } from '../suggest/freshness';

/** Minimum time between a finished check and a focus-triggered one. */
export const FOCUS_DEBOUNCE_MS = 60_000;

/** Interval of the periodic check while the document is visible. */
export const POLL_INTERVAL_MS = 180_000;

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

/** Internals shared by the trigger effects. */
interface CheckRunner {
  /** Latest non-rate-limited freshness. */
  freshness: Freshness | null;
  /** Run a check subject to the enabled, single-flight and rate-limit guards. */
  run: () => Promise<void>;
  /** Timestamp of the last finished check, or null before the first. */
  lastFinishedRef: MutableRefObject<number | null>;
}

/**
 * Keep a ref pointing at the latest value of a prop.
 *
 * @param value - Current value of the prop.
 * @returns Ref that always holds the latest value.
 */
function useLatest<T>(value: T): MutableRefObject<T> {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}

/**
 * Own the freshness state and the guarded check runner.
 *
 * @param checkRef - Ref holding the current check function.
 * @param enabledRef - Ref holding the current enabled flag.
 * @returns Freshness state, runner and last-finished timestamp ref.
 */
function useCheckRunner(
  checkRef: MutableRefObject<() => Promise<Freshness>>,
  enabledRef: MutableRefObject<boolean>,
): CheckRunner {
  const [freshness, setFreshness] = useState<Freshness | null>(null);
  const inFlightRef = useRef(false);
  const lastFinishedRef = useRef<number | null>(null);
  const rateLimitedUntilRef = useRef(0);

  const run = useCallback(async (): Promise<void> => {
    if (!enabledRef.current || inFlightRef.current) return;
    if (Date.now() < rateLimitedUntilRef.current) return;
    inFlightRef.current = true;
    try {
      const result = await checkRef.current();
      if (result.state === 'rate-limited') {
        rateLimitedUntilRef.current = Date.now() + result.retryAfterMs;
      } else {
        setFreshness(result);
      }
    } finally {
      inFlightRef.current = false;
      lastFinishedRef.current = Date.now();
    }
  }, [checkRef, enabledRef]);

  return { freshness, run, lastFinishedRef };
}

/**
 * Check on mount and whenever the revision key changes while enabled.
 *
 * @param enabled - Whether the hook is active.
 * @param revision - Key that changes after every save or push.
 * @param run - Guarded check runner.
 */
function useRevisionTrigger(enabled: boolean, revision: string, run: () => Promise<void>): void {
  useEffect(() => {
    if (!enabled) return;
    void run();
  }, [enabled, revision, run]);
}

/**
 * Poll every {@link POLL_INTERVAL_MS} while the document is visible and check
 * once when it becomes visible again.
 *
 * @param enabled - Whether the hook is active.
 * @param run - Guarded check runner.
 */
function useVisibilityPolling(enabled: boolean, run: () => Promise<void>): void {
  useEffect(() => {
    if (!enabled) return;
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') void run();
    };
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void run();
    }, POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled, run]);
}

/**
 * Check on window focus (debounced) and on the `online` event while enabled.
 *
 * @param enabled - Whether the hook is active.
 * @param run - Guarded check runner.
 * @param lastFinishedRef - Timestamp ref of the last finished check.
 */
function useWindowTriggers(
  enabled: boolean,
  run: () => Promise<void>,
  lastFinishedRef: MutableRefObject<number | null>,
): void {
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
  }, [enabled, run, lastFinishedRef]);
}

/**
 * Subscribe to upstream freshness changes of a draft.
 *
 * @param input - Hook input: enabled flag, revision key and check function.
 * @returns Latest freshness and a manual re-check action.
 */
export function useFreshness({ enabled, revision, check }: UseFreshnessInput): UseFreshnessResult {
  const checkRef = useLatest(check);
  const enabledRef = useLatest(enabled);
  const { freshness, run, lastFinishedRef } = useCheckRunner(checkRef, enabledRef);

  useRevisionTrigger(enabled, revision, run);
  useVisibilityPolling(enabled, run);
  useWindowTriggers(enabled, run, lastFinishedRef);

  const recheck = useCallback((): Promise<void> => run(), [run]);

  return { freshness, recheck };
}
