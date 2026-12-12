// @vitest-environment jsdom
/**
 * Freshness hook tests: mount and revision triggers, the 60 second focus
 * debounce, the online trigger, the disabled flag and single-flight.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Freshness } from '../suggest/freshness';
import { FOCUS_DEBOUNCE_MS, POLL_INTERVAL_MS, useFreshness } from './use-freshness';
import type { UseFreshnessInput } from './use-freshness';

const FRESH: Freshness = { state: 'fresh', behindBy: 0, upstreamSha: 'sha-1' };
const RATE_LIMITED: Freshness = { state: 'rate-limited', retryAfterMs: 30_000 };

/** Override the document visibility state for the duration of a test. */
function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

/** Flush pending promises and resulting state updates. */
async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

/** Render the hook with a fresh spy and the given overrides. */
function renderFreshness(overrides: Partial<UseFreshnessInput> = {}) {
  const check = vi.fn(async (): Promise<Freshness> => FRESH);
  const input: UseFreshnessInput = { enabled: true, revision: 'r1', check, ...overrides };
  const view = renderHook((props: UseFreshnessInput) => useFreshness(props), {
    initialProps: input,
  });
  return { check, view };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useFreshness revision triggers', () => {
  it('checks on mount and again when the revision key changes', async () => {
    const { check, view } = renderFreshness();
    await flush();
    expect(check).toHaveBeenCalledTimes(1);

    view.rerender({ enabled: true, revision: 'r2', check });
    await flush();
    expect(check).toHaveBeenCalledTimes(2);

    view.rerender({ enabled: true, revision: 'r2', check });
    await flush();
    expect(check).toHaveBeenCalledTimes(2);

    view.rerender({ enabled: true, revision: 'r3', check });
    await flush();
    expect(check).toHaveBeenCalledTimes(3);
    expect(view.result.current.freshness).toEqual(FRESH);
  });
});

describe('useFreshness focus and online triggers', () => {
  it('re-checks on window focus at most once per 60 seconds and on the online event', async () => {
    const { check, view } = renderFreshness();
    await flush();
    expect(check).toHaveBeenCalledTimes(1);

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(FOCUS_DEBOUNCE_MS);
    });
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(2);

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(2);

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(3);

    view.unmount();
    act(() => {
      vi.advanceTimersByTime(FOCUS_DEBOUNCE_MS * 2);
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(3);
  });
});

describe('useFreshness disabled', () => {
  it('never calls check while disabled', async () => {
    const { check, view } = renderFreshness({ enabled: false, revision: 'r1' });
    await flush();
    expect(check).toHaveBeenCalledTimes(0);

    await act(async () => {
      await view.result.current.recheck();
    });
    act(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(0);
  });
});

describe('useFreshness visibility polling', () => {
  afterEach(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
  });

  it('polls every 3 minutes only while the document is visible', async () => {
    const { check } = renderFreshness();
    await flush();
    expect(check).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(POLL_INTERVAL_MS);
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(2);

    act(() => {
      setVisibility('hidden');
    });
    await act(async () => {
      vi.advanceTimersByTime(POLL_INTERVAL_MS * 2);
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(2);

    act(() => {
      setVisibility('visible');
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(3);

    await act(async () => {
      vi.advanceTimersByTime(POLL_INTERVAL_MS);
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(4);
  });
});

describe('useFreshness rate limiting', () => {
  it('skips checks until retryAfterMs elapsed and keeps the previous freshness', async () => {
    const results: Freshness[] = [FRESH, RATE_LIMITED, FRESH];
    let index = 0;
    const check = vi.fn(async (): Promise<Freshness> => results[Math.min(index++, results.length - 1)]);
    const input: UseFreshnessInput = { enabled: true, revision: 'r1', check };
    const view = renderHook((props: UseFreshnessInput) => useFreshness(props), {
      initialProps: input,
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(1);
    expect(view.result.current.freshness).toEqual(FRESH);

    view.rerender({ enabled: true, revision: 'r2', check });
    await flush();
    expect(check).toHaveBeenCalledTimes(2);
    expect(view.result.current.freshness).toEqual(FRESH);

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(2);
    expect(view.result.current.freshness).toEqual(FRESH);

    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(3);
    expect(view.result.current.freshness).toEqual(FRESH);
  });
});

describe('useFreshness single-flight', () => {
  it('keeps a single check in flight', async () => {
    let release: (result: Freshness) => void = () => {};
    const check = vi.fn(
      () =>
        new Promise<Freshness>((resolve) => {
          release = resolve;
        }),
    );
    const view = renderHook((props: UseFreshnessInput) => useFreshness(props), {
      initialProps: { enabled: true, revision: 'r1', check },
    });
    expect(check).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(FOCUS_DEBOUNCE_MS);
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
    });
    await flush();
    expect(check).toHaveBeenCalledTimes(1);

    await act(async () => {
      release(FRESH);
      await Promise.resolve();
    });
    expect(view.result.current.freshness).toEqual(FRESH);
  });
});
