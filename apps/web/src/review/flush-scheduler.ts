/**
 * Debounced flush scheduler for Suggesting-mode tracked changes.
 *
 * Keystrokes only call {@link FlushScheduler.schedule}; the actual conversion to
 * draft items runs once the editor has been idle for `delayMs`. Flushing also
 * happens immediately when the page is hidden or unloaded, and on `dispose`.
 */

/** Minimal event target contract shared by `window` and test doubles. */
export interface EventTargetLike {
  /** Register a listener for one event type. */
  addEventListener(type: string, listener: () => void): void;
  /** Remove a previously registered listener. */
  removeEventListener(type: string, listener: () => void): void;
}

/** Minimal document contract needed for visibility tracking. */
export interface VisibilityDocumentLike extends EventTargetLike {
  /** Current page visibility, as exposed by the browser. */
  readonly visibilityState: string;
}

/** Options of {@link createFlushScheduler}. */
export interface FlushSchedulerOptions {
  /** Idle delay before a scheduled flush runs. Defaults to 300ms. */
  delayMs?: number;
  /** Work to run when the scheduler flushes. */
  flush: () => void;
  /** Window-like target for `beforeunload`. Defaults to `window`. */
  target?: EventTargetLike;
  /** Document-like target for `visibilitychange`. Defaults to `document`. */
  doc?: VisibilityDocumentLike;
}

/** Debounced flush controller returned by {@link createFlushScheduler}. */
export interface FlushScheduler {
  /** Note an edit and (re)start the idle timer. */
  schedule: () => void;
  /** Run pending work now; no-op when nothing is pending. */
  flushNow: () => void;
  /** Flush pending work and detach all listeners. */
  dispose: () => void;
}

/** Page visibility value that triggers an immediate flush. */
const HIDDEN = 'hidden';

/** Mutable state shared by the scheduler helpers. */
interface SchedulerState {
  delayMs: number;
  flush: () => void;
  timer: ReturnType<typeof setTimeout> | null;
  pending: boolean;
  disposed: boolean;
}

/** Cancel a running idle timer, if any. */
function clearTimer(state: SchedulerState): void {
  if (state.timer !== null) {
    clearTimeout(state.timer);
    state.timer = null;
  }
}

/** Run the pending flush, if one was scheduled. */
function runPending(state: SchedulerState): void {
  if (!state.pending) return;
  state.pending = false;
  clearTimer(state);
  state.flush();
}

/** Note an edit and (re)start the idle timer. */
function schedule(state: SchedulerState): void {
  if (state.disposed) return;
  state.pending = true;
  clearTimer(state);
  state.timer = setTimeout(() => {
    state.timer = null;
    runPending(state);
  }, state.delayMs);
}

/**
 * Create a scheduler that debounces flushes and reacts to page lifecycle events.
 *
 * @param options - Flush callback, delay, and injectable window/document.
 * @returns A scheduler with `schedule`, `flushNow` and `dispose`.
 */
export function createFlushScheduler(
  options: FlushSchedulerOptions,
): FlushScheduler {
  const { delayMs = 300, flush } = options;
  const target = options.target ?? window;
  const doc = options.doc ?? document;
  const state: SchedulerState = {
    delayMs,
    flush,
    timer: null,
    pending: false,
    disposed: false,
  };

  /** Flush when the page becomes hidden. */
  const onVisibilityChange = (): void => {
    if (doc.visibilityState === HIDDEN) runPending(state);
  };

  /** Flush when the page is about to unload. */
  const onBeforeUnload = (): void => {
    runPending(state);
  };

  /** Flush pending work and detach lifecycle listeners. */
  const dispose = (): void => {
    if (state.disposed) return;
    runPending(state);
    state.disposed = true;
    clearTimer(state);
    doc.removeEventListener('visibilitychange', onVisibilityChange);
    target.removeEventListener('beforeunload', onBeforeUnload);
  };

  doc.addEventListener('visibilitychange', onVisibilityChange);
  target.addEventListener('beforeunload', onBeforeUnload);

  return {
    schedule: () => schedule(state),
    flushNow: () => runPending(state),
    dispose,
  };
}
