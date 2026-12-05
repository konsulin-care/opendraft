import { useEffect, useRef } from 'react';
import { classifySwipe, swipeBlocked } from './swipe-gesture';

/** Direction reported by a qualifying horizontal swipe. */
export type HorizontalSwipeDirection = 'left' | 'right';

/** Options controlling the horizontal swipe listener. */
export interface HorizontalSwipeOptions {
  /** True when swipe navigation is active (typically narrow screens). */
  enabled: boolean;
  /** True while the virtual keyboard is open. */
  keyboardOpen: boolean;
  /** Called with the swipe direction when a qualifying gesture completes. */
  onSwipe: (direction: HorizontalSwipeDirection) => void;
}

/** Recorded state from the most recent touchstart. */
interface TouchStart {
  /** Horizontal position of the touch start, in viewport pixels. */
  x: number;
  /** Vertical position of the touch start, in viewport pixels. */
  y: number;
  /** Timestamp of the touch start in milliseconds. */
  time: number;
  /** Element that received the touch start. */
  target: Element | null;
}

/**
 * Record the first touch point of a touchstart event.
 *
 * @param event Touchstart event dispatched on the document.
 * @returns The recorded start state, or `null` when no touch is present.
 */
function readTouchStart(event: TouchEvent): TouchStart | null {
  const touch = event.touches[0];
  if (!touch) {
    return null;
  }

  return {
    x: touch.clientX,
    y: touch.clientY,
    time: Date.now(),
    target: event.target instanceof Element ? event.target : null,
  };
}

/**
 * Resolve a completed touch gesture into a swipe direction.
 *
 * @param start State recorded when the gesture began.
 * @param event Touchend event that completed the gesture.
 * @param keyboardOpen True while the virtual keyboard is open.
 * @returns The swipe direction, or `null` when the gesture does not qualify.
 */
function resolveSwipe(
  start: TouchStart,
  event: TouchEvent,
  keyboardOpen: boolean,
): HorizontalSwipeDirection | null {
  const touch = event.changedTouches[0];
  if (!touch) {
    return null;
  }

  const selection = document.getSelection();
  const blocked = swipeBlocked({
    selectionEmpty: selection?.isCollapsed ?? true,
    keyboardOpen,
    target: start.target,
  });
  if (blocked) {
    return null;
  }

  return classifySwipe({
    startX: start.x,
    startY: start.y,
    endX: touch.clientX,
    endY: touch.clientY,
    durationMs: Date.now() - start.time,
    viewportWidth: window.innerWidth,
  });
}

/**
 * Listen for horizontal swipe gestures on the document.
 *
 * Touch events are registered passively so they never block scrolling. A
 * gesture only reports when it qualifies as a horizontal swipe and is not
 * blocked by a text selection, an open keyboard, or a horizontally scrollable
 * ancestor of the touch target.
 *
 * @param options Swipe enablement, keyboard state and the swipe callback.
 */
export function useHorizontalSwipe({
  enabled,
  keyboardOpen,
  onSwipe,
}: HorizontalSwipeOptions): void {
  const startRef = useRef<TouchStart | null>(null);
  const onSwipeRef = useRef(onSwipe);
  onSwipeRef.current = onSwipe;
  const stateRef = useRef({ enabled, keyboardOpen });
  stateRef.current = { enabled, keyboardOpen };

  useEffect(() => {
    const onTouchStart = (event: TouchEvent): void => {
      startRef.current = readTouchStart(event);
    };

    const onTouchEnd = (event: TouchEvent): void => {
      const start = startRef.current;
      startRef.current = null;
      const { enabled: active, keyboardOpen: keyboard } = stateRef.current;
      if (!active || !start) {
        return;
      }

      const direction = resolveSwipe(start, event, keyboard);
      if (direction) {
        onSwipeRef.current(direction);
      }
    };

    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchend', onTouchEnd);
    };
  }, []);
}
