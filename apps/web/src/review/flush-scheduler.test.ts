import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFlushScheduler } from './flush-scheduler';
import type { EventTargetLike, VisibilityDocumentLike } from './flush-scheduler';

/** Controllable window-like event target that records listener removal. */
class FakeWindow implements EventTargetLike {
  readonly listeners = new Map<string, Set<() => void>>();

  addEventListener(type: string, listener: () => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  /** Dispatch an event to every registered listener. */
  emit(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }

  /** Number of listeners currently attached for an event type. */
  count(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

/** Controllable document-like target with mutable visibility state. */
class FakeDocument extends FakeWindow implements VisibilityDocumentLike {
  visibilityState = 'visible';
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('flush scheduler debounce', () => {
  it('runs flush once, 300ms after the last schedule call', () => {
    const flush = vi.fn();
    const scheduler = createFlushScheduler({
      flush,
      target: new FakeWindow(),
      doc: new FakeDocument(),
    });

    scheduler.schedule();
    vi.advanceTimersByTime(200);
    scheduler.schedule();
    vi.advanceTimersByTime(200);
    scheduler.schedule();
    vi.advanceTimersByTime(299);
    expect(flush).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(flush).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1000);
    expect(flush).toHaveBeenCalledTimes(1);
  });
});

describe('flush scheduler page lifecycle', () => {
  it('flushes immediately when the page becomes hidden', () => {
    const flush = vi.fn();
    const doc = new FakeDocument();
    const scheduler = createFlushScheduler({
      flush,
      target: new FakeWindow(),
      doc,
    });

    scheduler.schedule();
    doc.visibilityState = 'visible';
    doc.emit('visibilitychange');
    expect(flush).not.toHaveBeenCalled();

    doc.visibilityState = 'hidden';
    doc.emit('visibilitychange');
    expect(flush).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(300);
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('flushes immediately on beforeunload', () => {
    const flush = vi.fn();
    const target = new FakeWindow();
    const scheduler = createFlushScheduler({
      flush,
      target,
      doc: new FakeDocument(),
    });

    scheduler.schedule();
    target.emit('beforeunload');
    expect(flush).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(300);
    expect(flush).toHaveBeenCalledTimes(1);
  });
});

describe('flush scheduler flushNow', () => {
  it('does nothing when no work is pending', () => {
    const flush = vi.fn();
    const scheduler = createFlushScheduler({
      flush,
      target: new FakeWindow(),
      doc: new FakeDocument(),
    });

    scheduler.flushNow();
    expect(flush).not.toHaveBeenCalled();

    scheduler.schedule();
    scheduler.flushNow();
    expect(flush).toHaveBeenCalledTimes(1);
  });
});

describe('flush scheduler dispose', () => {
  it('flushes pending work and removes both listeners', () => {
    const flush = vi.fn();
    const target = new FakeWindow();
    const doc = new FakeDocument();
    const scheduler = createFlushScheduler({ flush, target, doc });

    scheduler.schedule();
    scheduler.dispose();
    expect(flush).toHaveBeenCalledTimes(1);
    expect(target.count('beforeunload')).toBe(0);
    expect(doc.count('visibilitychange')).toBe(0);

    target.emit('beforeunload');
    doc.visibilityState = 'hidden';
    doc.emit('visibilitychange');
    expect(flush).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(300);
    expect(flush).toHaveBeenCalledTimes(1);
  });
});
