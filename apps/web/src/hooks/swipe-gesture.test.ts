import { describe, it, expect } from 'vitest';
import { classifySwipe, swipeAction, swipeBlocked } from './swipe-gesture';

/** Base gesture input shared by the swipe classification tests. */
const BASE_INPUT = {
  startX: 200,
  startY: 400,
  endX: 100,
  endY: 400,
  durationMs: 200,
  viewportWidth: 400,
};

/**
 * Build swipe input from the shared base with per-test overrides.
 *
 * @param overrides Partial input values to merge over the base gesture.
 * @returns A complete swipe input object.
 */
function swipe(overrides: Partial<typeof BASE_INPUT> = {}) {
  return { ...BASE_INPUT, ...overrides };
}

describe('classifySwipe directions', () => {
  it.each([
    { label: 'left', endX: 120 },
    { label: 'right', endX: 320 },
  ])('returns $label for a horizontal $label swipe', ({ label, endX }) => {
    expect(classifySwipe(swipe({ endX, endY: 410 }))).toBe(label);
  });

  it('accepts a move of exactly 60px', () => {
    expect(classifySwipe(swipe({ endX: 260, endY: 400 }))).toBe('right');
  });

  it('accepts a gesture that lasts exactly 500ms', () => {
    expect(classifySwipe(swipe({ durationMs: 500 }))).toBe('left');
  });
});

describe('classifySwipe rejection cases', () => {
  it.each([
    {
      label: 'left edge',
      input: { startX: 31, startY: 400, endX: 200, endY: 400 },
    },
    {
      label: 'right edge',
      input: { startX: 369, startY: 400, endX: 100, endY: 400 },
    },
  ])('returns null when starting at the $label', ({ input }) => {
    expect(classifySwipe(swipe(input))).toBeNull();
  });

  it('returns null when the gesture is too slow', () => {
    expect(classifySwipe(swipe({ durationMs: 501 }))).toBeNull();
  });

  it('returns null when the move is too short', () => {
    expect(classifySwipe(swipe({ endX: 170 }))).toBeNull();
  });

  it('returns null when the move is mostly vertical', () => {
    expect(
      classifySwipe(swipe({ startY: 200, endX: 240, endY: 300 })),
    ).toBeNull();
  });
});

/**
 * Attach a horizontally scrollable div to the document for a test.
 *
 * @param scrollWidth Mocked content width of the scroller.
 * @param clientWidth Mocked visible width of the scroller.
 * @param child Optional child element to append inside the scroller.
 * @returns The scroller element and the element to pass as touch target.
 */
function mountScroller(
  scrollWidth: number,
  clientWidth: number,
  child?: HTMLElement,
) {
  const scroller = document.createElement('div');
  scroller.style.overflowX = 'auto';
  Object.defineProperty(scroller, 'scrollWidth', { value: scrollWidth });
  Object.defineProperty(scroller, 'clientWidth', { value: clientWidth });

  if (child) {
    scroller.appendChild(child);
  }
  document.body.appendChild(scroller);

  return { scroller, target: child ?? scroller };
}

describe('swipeBlocked state checks', () => {
  it('is false in a plain context with no selection or keyboard', () => {
    expect(
      swipeBlocked({ selectionEmpty: true, keyboardOpen: false, target: null }),
    ).toBe(false);
  });

  it('is true when a text selection is active', () => {
    expect(
      swipeBlocked({ selectionEmpty: false, keyboardOpen: false, target: null }),
    ).toBe(true);
  });

  it('is true while the virtual keyboard is open', () => {
    expect(
      swipeBlocked({ selectionEmpty: true, keyboardOpen: true, target: null }),
    ).toBe(true);
  });
});

describe('swipeBlocked scroll ancestors', () => {
  it('is true when the target sits inside a horizontally scrollable ancestor', () => {
    const child = document.createElement('span');
    const { scroller, target } = mountScroller(500, 200, child);

    try {
      expect(
        swipeBlocked({ selectionEmpty: true, keyboardOpen: false, target }),
      ).toBe(true);
    } finally {
      document.body.removeChild(scroller);
    }
  });

  it('is false when the overflow container does not overflow', () => {
    const { scroller, target } = mountScroller(200, 200);

    try {
      expect(
        swipeBlocked({ selectionEmpty: true, keyboardOpen: false, target }),
      ).toBe(false);
    } finally {
      document.body.removeChild(scroller);
    }
  });
});

describe('swipeAction mapping', () => {
  it.each([
    {
      label: 'right swipe with the review sidebar open',
      direction: 'right' as const,
      leftOpen: false,
      rightOpen: true,
      expected: 'close-right' as const,
    },
    {
      label: 'right swipe with the review sidebar closed',
      direction: 'right' as const,
      leftOpen: true,
      rightOpen: false,
      expected: 'open-left' as const,
    },
    {
      label: 'left swipe with the left drawer open',
      direction: 'left' as const,
      leftOpen: true,
      rightOpen: false,
      expected: 'close-left' as const,
    },
    {
      label: 'left swipe with the left drawer closed',
      direction: 'left' as const,
      leftOpen: false,
      rightOpen: true,
      expected: 'open-right' as const,
    },
  ])(
    'returns $expected for a $label',
    ({ direction, leftOpen, rightOpen, expected }) => {
      expect(swipeAction({ direction, leftOpen, rightOpen })).toBe(expected);
    },
  );
});
