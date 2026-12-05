/** Swipe gestures must start outside this many pixels from either edge. */
export const EDGE_GUARD_PX = 32;

/** Minimum horizontal travel in pixels for a swipe to register. */
export const MIN_DISTANCE_PX = 60;

/** Maximum gesture duration in milliseconds for a swipe to register. */
export const MAX_DURATION_MS = 500;

/** Input describing a completed touch gesture. */
export interface SwipeInput {
  /** Horizontal position where the touch started, in viewport pixels. */
  startX: number;
  /** Vertical position where the touch started, in viewport pixels. */
  startY: number;
  /** Horizontal position where the touch ended, in viewport pixels. */
  endX: number;
  /** Vertical position where the touch ended, in viewport pixels. */
  endY: number;
  /** Gesture duration in milliseconds. */
  durationMs: number;
  /** Width of the viewport in pixels, used for the edge guard. */
  viewportWidth: number;
}

/** Context that suppresses swipe navigation. */
export interface SwipeBlockInput {
  /** True when the current text selection is empty. */
  selectionEmpty: boolean;
  /** True when the virtual keyboard is open. */
  keyboardOpen: boolean;
  /** Element that received the touch start, if any. */
  target: Element | null;
}

/**
 * Classify a touch gesture as a horizontal swipe direction.
 *
 * Returns `null` when the gesture starts inside the edge guard, is too short,
 * is mostly vertical, or takes too long to count as a swipe.
 *
 * @param input Recorded start, end, duration and viewport width.
 * @returns `'left'`, `'right'` or `null` when the gesture is not a swipe.
 */
export function classifySwipe(input: SwipeInput): 'left' | 'right' | null {
  const { startX, startY, endX, endY, durationMs, viewportWidth } = input;

  if (startX < EDGE_GUARD_PX || startX > viewportWidth - EDGE_GUARD_PX) {
    return null;
  }
  if (durationMs > MAX_DURATION_MS) {
    return null;
  }

  const dx = endX - startX;
  const dy = endY - startY;

  if (Math.abs(dx) < MIN_DISTANCE_PX) {
    return null;
  }
  if (Math.abs(dx) < 2 * Math.abs(dy)) {
    return null;
  }

  return dx < 0 ? 'left' : 'right';
}

/**
 * Check whether a swipe should be ignored in the current context.
 *
 * Swipes are blocked while text is selected, while the virtual keyboard is
 * open, and when the touch starts inside a horizontally scrollable ancestor.
 *
 * @param input Selection state, keyboard state and the touch target element.
 * @returns True when the gesture must not navigate.
 */
export function swipeBlocked(input: SwipeBlockInput): boolean {
  const { selectionEmpty, keyboardOpen, target } = input;

  if (!selectionEmpty || keyboardOpen) {
    return true;
  }

  return hasHorizontalScrollAncestor(target);
}

/**
 * Walk up the ancestor chain looking for a horizontally scrollable element.
 *
 * @param target Element to inspect, or `null`.
 * @returns True when an ancestor scrolls horizontally with overflowing content.
 */
function hasHorizontalScrollAncestor(target: Element | null): boolean {
  let current: Element | null = target;

  while (current) {
    if (isHorizontallyScrollable(current)) {
      return true;
    }
    current = current.parentElement;
  }

  return false;
}

/**
 * Decide whether a single element scrolls horizontally with hidden overflow.
 *
 * @param element Element to inspect.
 * @returns True when the computed overflow-x is auto/scroll and content overflows.
 */
function isHorizontallyScrollable(element: Element): boolean {
  const view = element.ownerDocument?.defaultView ?? null;
  const style = view ? view.getComputedStyle(element) : null;
  const overflowX = style?.overflowX;

  if (overflowX !== 'auto' && overflowX !== 'scroll') {
    return false;
  }

  return element.scrollWidth > element.clientWidth;
}
