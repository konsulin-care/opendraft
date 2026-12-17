/**
 * Spotlight measurement hook for the demo tour.
 *
 * Locates the element a tour step points at, tracks its box across resize,
 * scroll and DOM mutations and, when a step declares `waitFor`, polls for a
 * late target before skipping it. Extracted from `DemoTour.tsx` so the tour
 * component stays small.
 */

import { useEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { DemoTourStep } from './scenarios/types';

/** Box of the highlighted element in viewport pixels. */
export interface SpotlightRect {
  /** Top edge in px. */
  top: number;
  /** Left edge in px. */
  left: number;
  /** Width in px. */
  width: number;
  /** Height in px. */
  height: number;
}

/** Inputs of the spotlight measuring hook. */
export interface SpotlightInput {
  /** Current step, or undefined when spent. */
  step: DemoTourStep | undefined;
  /** Zero-based index of the current step. */
  index: number;
  /** Total number of steps. */
  total: number;
  /** Setter that advances past a step with a missing target. */
  setIndex: Dispatch<SetStateAction<number>>;
  /** Called when the tour ends or a step cannot be found. */
  onClose: () => void;
}

/** Options for tracking a step's target element. */
interface TrackerOptions {
  /** `data-testid` of the element to track. */
  target: string;
  /** Milliseconds to poll before skipping, 0 for immediate skip. */
  waitFor: number;
  /** Called with the measured box when the target is present. */
  onAppear: (rect: SpotlightRect) => void;
  /** Called when the target is missing or times out. */
  onSkip: () => void;
}

/** Interval in milliseconds between polls for a late target. */
const POLL_INTERVAL_MS = 50;

/**
 * Measure the element a step points at.
 * @param target - `data-testid` value of the element to highlight.
 * @returns The element's box, or null when no such element exists yet.
 */
export function measure(target: string): SpotlightRect | null {
  const element = document.querySelector(`[data-testid="${target}"]`);
  if (!element) return null;
  const box = element.getBoundingClientRect();
  return { top: box.top, left: box.left, width: box.width, height: box.height };
}

/**
 * Attach resize, scroll and mutation listeners that re-run a measurement.
 * @param update - Measurement callback to re-run on layout changes.
 * @returns Cleanup that removes every listener and disconnects the observer.
 */
function attachObservers(update: () => void): () => void {
  window.addEventListener('resize', update);
  window.addEventListener('scroll', update, true);
  let observer: MutationObserver | null = null;
  if (typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(update);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
    });
  }
  return () => {
    window.removeEventListener('resize', update);
    window.removeEventListener('scroll', update, true);
    observer?.disconnect();
  };
}

/**
 * Poll a missing target and fire a timeout callback when it never appears.
 * @param update - Measurement callback run on each poll.
 * @param waitFor - Poll timeout in milliseconds.
 * @param onTimeout - Called once the timeout elapses.
 * @returns Stop function that clears the interval and timeout.
 */
function startPolling(update: () => void, waitFor: number, onTimeout: () => void): () => void {
  const pollId = setInterval(update, POLL_INTERVAL_MS);
  const stop = (): void => {
    clearInterval(pollId);
    clearTimeout(timeoutId);
  };
  const timeoutId = setTimeout(() => {
    stop();
    onTimeout();
  }, waitFor);
  return stop;
}

/**
 * Track a step's target until it appears, timing out after `waitFor` ms.
 * @param options - Target id, timeout, appear and skip callbacks.
 * @returns Cleanup that stops polling and detaches observers.
 */
function trackTarget({ target, waitFor, onAppear, onSkip }: TrackerOptions): () => void {
  let settled = false;
  let appeared = false;
  let stopPolling: (() => void) | null = null;
  let detach: (() => void) | null = null;

  const skip = (): void => {
    if (settled) return;
    settled = true;
    stopPolling?.();
    onSkip();
  };

  const update = (): void => {
    if (settled) return;
    const next = measure(target);
    if (next) {
      appeared = true;
      onAppear(next);
      stopPolling?.();
      stopPolling = null;
      if (!detach) detach = attachObservers(update);
      return;
    }
    if (appeared || (waitFor <= 0 && !stopPolling)) skip();
  };

  update();
  if (!appeared && !settled && waitFor > 0) {
    stopPolling = startPolling(update, waitFor, () => {
      if (!appeared) skip();
    });
  }

  return () => {
    settled = true;
    stopPolling?.();
    detach?.();
  };
}

/**
 * Track the highlighted element's box for the current step, skipping steps
 * whose target is missing and polling up to `waitFor` when declared.
 * @param input - Step, position, index setter and close handler.
 * @returns The current box, or null before the target is measured.
 */
export function useSpotlightRect({
  step,
  index,
  total,
  setIndex,
  onClose,
}: SpotlightInput): SpotlightRect | null {
  const [rect, setRect] = useState<SpotlightRect | null>(null);

  useEffect(() => {
    if (!step) {
      onClose();
      return;
    }
    setRect(null);
    const skip = (): void => {
      if (index + 1 < total) setIndex(index + 1);
      else onClose();
    };
    return trackTarget({
      target: step.target,
      waitFor: step.waitFor ?? 0,
      onAppear: setRect,
      onSkip: skip,
    });
  }, [index, setIndex, step, total, onClose]);

  return rect;
}
