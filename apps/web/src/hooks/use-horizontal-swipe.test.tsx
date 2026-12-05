import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useHorizontalSwipe } from './use-horizontal-swipe';

/** Touch point shape used when synthesising touch events in jsdom. */
interface TouchPoint {
  clientX: number;
  clientY: number;
}

/**
 * Dispatch a synthetic touch event that jsdom does not provide natively.
 *
 * @param type Event type to dispatch (`touchstart` or `touchend`).
 * @param points Touch points for the event's touch lists.
 * @param target Element that receives the event.
 */
function fireTouch(
  type: 'touchstart' | 'touchend',
  points: TouchPoint[],
  target: Element = document.body,
): void {
  const event = new Event(type, { bubbles: true });
  const list = points as unknown as TouchList;
  Object.defineProperty(event, 'touches', {
    value: type === 'touchstart' ? list : [],
  });
  Object.defineProperty(event, 'changedTouches', { value: list });
  target.dispatchEvent(event);
}

/**
 * Run a complete swipe gesture with the given start and end positions.
 *
 * @param startX Horizontal start position in viewport pixels.
 * @param endX Horizontal end position in viewport pixels.
 */
function swipe(startX: number, endX: number): void {
  fireTouch('touchstart', [{ clientX: startX, clientY: 400 }]);
  act(() => {
    vi.advanceTimersByTime(100);
  });
  fireTouch('touchend', [{ clientX: endX, clientY: 400 }]);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useHorizontalSwipe reporting', () => {
  it('calls onSwipe with left for a qualifying left swipe', () => {
    const onSwipe = vi.fn();
    renderHook(() =>
      useHorizontalSwipe({ enabled: true, keyboardOpen: false, onSwipe }),
    );

    swipe(300, 200);

    expect(onSwipe).toHaveBeenCalledWith('left');
  });

  it('calls onSwipe with right for a qualifying right swipe', () => {
    const onSwipe = vi.fn();
    renderHook(() =>
      useHorizontalSwipe({ enabled: true, keyboardOpen: false, onSwipe }),
    );

    swipe(200, 300);

    expect(onSwipe).toHaveBeenCalledWith('right');
  });

  it('ignores gestures while disabled', () => {
    const onSwipe = vi.fn();
    renderHook(() =>
      useHorizontalSwipe({ enabled: false, keyboardOpen: false, onSwipe }),
    );

    swipe(300, 200);

    expect(onSwipe).not.toHaveBeenCalled();
  });

  it('ignores gestures while the keyboard is open', () => {
    const onSwipe = vi.fn();
    renderHook(() =>
      useHorizontalSwipe({ enabled: true, keyboardOpen: true, onSwipe }),
    );

    swipe(300, 200);

    expect(onSwipe).not.toHaveBeenCalled();
  });
});
