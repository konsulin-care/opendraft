/**
 * Single focused review thread beside its anchor.
 *
 * Wide screens show the thread card as a floating panel next to the anchored
 * text. Narrow screens move the same card into a half-height bottom sheet so
 * the manuscript stays readable. Escape always closes the popover.
 */

import { useEffect } from 'react';
import type { CSSProperties } from 'react';
import type { ReviewDecision } from '@opendraft/review';

import { BottomSheet } from '../components/BottomSheet';
import { NARROW_QUERY, useMediaQuery } from '../hooks/use-media-query';
import { ThreadCard } from './ThreadCard';
import type { ViewThread } from './thread-view';

/** Pixel gap between the anchor and the wide-screen card. */
const ANCHOR_GAP = 16;

/** Width of the floating card on wide screens. */
const PANEL = 'absolute z-40 w-80 max-w-[calc(100vw-2rem)]';

/** Narrow layout keeps the card within half of the viewport height. */
const NARROW_BODY = 'max-h-[50vh] overflow-y-auto';

/** Position of the anchored text the card sits beside. */
export interface ThreadPopoverAnchor {
  /** Viewport-relative top of the anchor in pixels. */
  top: number;
  /** Viewport-relative left of the anchor in pixels. */
  left: number;
  /** Width of the anchor in pixels, used to clear the highlighted text. */
  width?: number;
}

/** Props for {@link ThreadPopover}. */
export interface ThreadPopoverProps {
  /** Focused thread rendered inside the popover. */
  thread: ViewThread;
  /** GitHub login of the viewer, passed to the decision policy. */
  viewer: string;
  /** Whether the viewer has push access to the repository. */
  canPush: boolean;
  /** Position of the anchored text; the card is offset to its right. */
  anchor?: ThreadPopoverAnchor;
  /** Called with the thread id and the decision the viewer staged. */
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
  /** Called when the viewer dismisses the popover. */
  onClose: () => void;
}

/**
 * Close the popover when Escape is pressed.
 *
 * The listener lives on the document so the card closes whether or not the
 * focus is still inside it; the bottom sheet cancel event is separate.
 *
 * @param onClose - Called once per Escape key press.
 */
function useEscapeClose(onClose: () => void): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);
}

/**
 * Inline style that pins the card just right of its anchor.
 *
 * @param anchor - Anchor position, or undefined before the anchor is measured.
 * @returns Absolute position with a small horizontal gap.
 */
function panelStyle(anchor?: ThreadPopoverAnchor): CSSProperties {
  const left = (anchor?.left ?? 0) + (anchor?.width ?? 0) + ANCHOR_GAP;
  return { position: 'absolute', top: anchor?.top ?? 0, left };
}

/**
 * Render one focused thread beside its anchor or in a bottom sheet.
 *
 * @param props - See {@link ThreadPopoverProps}.
 * @returns The floating card on wide screens, else the half-height sheet.
 */
export function ThreadPopover({
  thread,
  viewer,
  canPush,
  anchor,
  onDecide,
  onClose,
}: ThreadPopoverProps) {
  const narrow = useMediaQuery(NARROW_QUERY);
  useEscapeClose(onClose);

  const card = <ThreadCard thread={thread} viewer={viewer} canPush={canPush} onDecide={onDecide} />;

  if (narrow) {
    return (
      <BottomSheet title={`Thread by ${thread.author}`} onClose={onClose}>
        <div data-testid="thread-popover-body" className={NARROW_BODY}>
          {card}
        </div>
      </BottomSheet>
    );
  }

  return (
    <div
      data-testid="thread-popover"
      role="dialog"
      aria-label={`Thread by ${thread.author}`}
      className={PANEL}
      style={panelStyle(anchor)}
    >
      {card}
    </div>
  );
}

export default ThreadPopover;
