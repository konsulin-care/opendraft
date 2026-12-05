// @vitest-environment jsdom
/**
 * ThreadPopover tests: the focused card sits beside its anchor on wide
 * screens, moves into a half-height bottom sheet on narrow screens, and
 * Escape closes the popover in both layouts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { ThreadPopover } from './ThreadPopover';
import type { ViewThread } from './thread-view';

/** Base commit SHA shared by fixtures. */
const BASE = 'a'.repeat(40);

/** Original matchMedia descriptor restored after each test. */
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');

/** Install a width-aware matchMedia stub so only the narrow query can match. */
function stubWidth(width: number): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (media: string): MediaQueryList => {
      const max = /max-width:\s*(\d+)px/.exec(media);
      const matches = max !== null && width <= Number(max[1]);
      return {
        matches,
        media,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      } as unknown as MediaQueryList;
    },
  });
}

/** One focused thread anchored at a known position. */
const THREAD: ViewThread = {
  id: 'budi-7k2f',
  author: 'budi',
  kind: 'comment',
  base: BASE,
  at: '2026-11-27T10:00:00Z',
  state: 'open',
  exact: 'the old sentence',
  comment: 'Please tighten this.',
  replies: [],
};

/** The anchor of the focused thread, above and left of the card. */
const ANCHOR = { top: 120, left: 240, width: 80 };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
});

describe('ThreadPopover wide screens', () => {
  it('renders the focused thread card beside its anchor without a bottom sheet', () => {
    stubWidth(1280);
    render(
      <ThreadPopover
        thread={THREAD}
        viewer="sari"
        canPush
        anchor={ANCHOR}
        onClose={vi.fn()}
      />,
    );

    if (screen.queryByTestId('bottom-sheet'))
      throw new Error('wide popover must not use the bottom sheet');

    const popover = screen.getByTestId('thread-popover');
    expect(popover).toHaveStyle({ position: 'absolute', top: '120px' });
    expect(Number.parseFloat(popover.style.left)).toBeGreaterThan(ANCHOR.left);
    expect(popover).toContainElement(screen.getByTestId('thread-card'));
    expect(screen.getByText('Please tighten this.')).toBeInTheDocument();
  });

  it('calls onClose when Escape is pressed', () => {
    stubWidth(1280);
    const onClose = vi.fn();
    render(
      <ThreadPopover thread={THREAD} viewer="sari" canPush anchor={ANCHOR} onClose={onClose} />,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('ThreadPopover narrow screens', () => {
  it('renders the focused thread card inside a half-height bottom sheet', () => {
    stubWidth(480);
    render(
      <ThreadPopover
        thread={THREAD}
        viewer="sari"
        canPush
        anchor={ANCHOR}
        onClose={vi.fn()}
      />,
    );

    const sheet = screen.getByTestId('bottom-sheet');
    expect(sheet).toContainElement(screen.getByTestId('thread-card'));
    const body = screen.getByTestId('thread-popover-body');
    expect(body.className).toContain('max-h-[50vh]');
    expect(screen.queryByTestId('thread-popover')).not.toBeInTheDocument();
  });

  it('calls onClose when Escape is pressed', () => {
    stubWidth(480);
    const onClose = vi.fn();
    render(
      <ThreadPopover thread={THREAD} viewer="sari" canPush anchor={ANCHOR} onClose={onClose} />,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
