/**
 * Header row and floating comments chip of the right review sidebar.
 *
 * The header names the panel and, while threads are still open, appends a
 * compact open count next to the title. The chip stays pinned to the
 * bottom-right corner of the viewport at every width.
 */

import type { ReactNode } from 'react';
import { X } from 'lucide-react';

const CHIP =
  'rounded-full border border-gray-300 bg-white px-3 py-1 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-100';
const SIDEBAR_HEADER = 'flex items-center justify-between gap-3';
const SIDEBAR_TITLE = 'text-base font-semibold text-gray-900';
const OPEN_COUNT = 'text-sm font-normal text-gray-500';
const CLOSE = 'shrink-0 rounded p-1 text-gray-500 hover:text-gray-900';

/** Props for {@link ReviewSidebarHeader}. */
export interface ReviewSidebarHeaderProps {
  /** Number of currently open review threads. */
  count: number;
  /** Close handler wired to the store action. */
  onClose: () => void;
}

/**
 * Render the sidebar header with its title, optional open count and close button.
 *
 * @param props - Open thread count and the close handler.
 * @returns The header row.
 */
export function ReviewSidebarHeader({ count, onClose }: ReviewSidebarHeaderProps): ReactNode {
  return (
    <div data-testid="review-sidebar-header" className={SIDEBAR_HEADER}>
      <div className="flex items-baseline gap-1">
        <h2 className={SIDEBAR_TITLE}>Review comments</h2>
        {count > 0 ? (
          <>
            {' '}
            <span data-testid="review-open-count" className={OPEN_COUNT}>
              · {count} open
            </span>
          </>
        ) : null}
      </div>
      <button
        type="button"
        data-testid="review-sidebar-close"
        aria-label="Close comments"
        className={CLOSE}
        onClick={onClose}
      >
        <X className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Backwards-compatible alias for {@link ReviewSidebarHeader}. */
export const SidebarHeader = ReviewSidebarHeader;

/** Props for {@link CommentsChip}. */
export interface CommentsChipProps {
  /** Number of review threads shown on the chip. */
  count: number;
  /** Whether the sidebar is currently open. */
  open: boolean;
  /** Toggle handler wired to the sidebar store. */
  onToggle: () => void;
}

/**
 * Render the floating comments chip pinned to the bottom-right corner.
 *
 * @param props - Thread count, open state and the toggle handler.
 * @returns The fixed chip wrapper.
 */
export function CommentsChip({ count, open, onToggle }: CommentsChipProps): ReactNode {
  return (
    <div
      data-testid="comments-chip-wrapper"
      style={{ position: 'fixed', bottom: '1rem', right: '1rem', zIndex: 20 }}
    >
      <button
        type="button"
        data-testid="comments-chip"
        aria-expanded={open}
        className={CHIP}
        onClick={onToggle}
      >
        Comments ({count})
      </button>
    </div>
  );
}
