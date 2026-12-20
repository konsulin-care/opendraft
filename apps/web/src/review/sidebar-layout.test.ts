// @vitest-environment jsdom
/**
 * Sidebar layout rule tests: sheet under 768px, push between 768px and
 * 1407px, overlay at 1408px and above, plus the hook wiring.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import {
  SIDEBAR_OVERLAY_QUERY,
  resolveSidebarLayout,
  useSidebarLayout,
} from './sidebar-layout';

/** Original `window.matchMedia` descriptor restored after each test. */
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');

/** Install a simple width-aware `matchMedia` stub. */
function stubMatchMedia(width: number): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (media: string): MediaQueryList => {
      const max = /\(max-width: (\d+)px\)/.exec(media);
      const min = /\(min-width: (\d+)px\)/.exec(media);
      const matches = max
        ? width <= Number(max[1])
        : min
          ? width >= Number(min[1])
          : false;
      return {
        media,
        matches,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      } as unknown as MediaQueryList;
    },
  });
}

afterEach(() => {
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
});

describe('resolveSidebarLayout', () => {
  it("returns 'sheet' whenever narrow is true", () => {
    expect(resolveSidebarLayout(true, false)).toBe('sheet');
    expect(resolveSidebarLayout(true, true)).toBe('sheet');
  });

  it("returns 'push' when narrow and wide are both false", () => {
    expect(resolveSidebarLayout(false, false)).toBe('push');
  });

  it("returns 'overlay' when wide is true and narrow is false", () => {
    expect(resolveSidebarLayout(false, true)).toBe('overlay');
  });
});

describe('SIDEBAR_OVERLAY_QUERY and useSidebarLayout', () => {
  it('defines the 88rem overlay query', () => {
    expect(SIDEBAR_OVERLAY_QUERY).toBe('(min-width: 1408px)');
  });

  it('maps viewport widths to sheet, push and overlay', () => {
    stubMatchMedia(375);
    expect(renderHook(() => useSidebarLayout()).result.current).toBe('sheet');
    stubMatchMedia(1024);
    expect(renderHook(() => useSidebarLayout()).result.current).toBe('push');
    stubMatchMedia(1408);
    expect(renderHook(() => useSidebarLayout()).result.current).toBe('overlay');
  });
});
