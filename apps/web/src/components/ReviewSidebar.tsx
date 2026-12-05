/**
 * Fixed right review sidebar and its floating comments chip.
 *
 * The chip stays pinned to the bottom-right corner at every width. Opening it
 * shows the sidebar as a fixed overlay on top of the text column, so the
 * reading column never reflows. On narrow viewports below 768px the sidebar
 * takes the full width instead of a 20rem strip.
 */

import { Children, Fragment, cloneElement, isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { X } from 'lucide-react';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { NARROW_QUERY, useMediaQuery } from '../hooks/use-media-query';
import { ReviewPanel } from '../review/ReviewPanel';
import { useReviewSidebar } from '../review/review-sidebar-store';
import { useBlockOrder } from '../review/use-block-order';

/** Props for {@link ReviewSidebar}. */
export interface ReviewSidebarProps {
  /** Number of review threads shown on the comments chip. */
  count: number;
  /** Panel and save bar rendered inside the sidebar. */
  children: ReactNode;
  /** Workspace holding the manuscript; enables include-order grouping. */
  workspace?: WorkspaceAdapter;
  /** Manuscript directory, e.g. `manuscripts/demo`. */
  dir?: string;
}

/**
 * Give every review panel in the sidebar the manuscript block order.
 *
 * The sidebar receives its panel as children, so the include order resolved
 * from the workspace is injected into the panel element rather than being
 * passed by the caller. Fragments are descended, other elements are kept.
 *
 * @param node - Sidebar children.
 * @param blockOrder - Manuscript block paths in include order.
 * @returns The children with the panel's `blockOrder` set.
 */
function injectBlockOrder(node: ReactNode, blockOrder: readonly string[]): ReactNode {
  return Children.map(node, (child) => {
    if (!isValidElement(child)) return child;
    if (child.type === ReviewPanel) {
      const panel = child as ReactElement<{ blockOrder?: readonly string[] }>;
      return cloneElement(panel, { blockOrder });
    }
    if (child.type === Fragment) {
      const fragment = child as ReactElement<{ children?: ReactNode }>;
      return <Fragment>{injectBlockOrder(fragment.props.children, blockOrder)}</Fragment>;
    }
    return child;
  });
}

const CHIP =
  'rounded-full border border-gray-300 bg-white px-3 py-1 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-100';
const SIDEBAR =
  'flex flex-col gap-3 border-l border-gray-200 bg-white p-4 shadow-xl';
const SIDEBAR_HEADER = 'flex items-center justify-between gap-3';
const SIDEBAR_TITLE = 'text-base font-semibold text-gray-900';
const CLOSE =
  'shrink-0 rounded p-1 text-gray-500 hover:text-gray-900';

/**
 * Render the sidebar header with its close button.
 *
 * @param props - Close handler wired to the store action.
 * @returns The header row.
 */
function SidebarHeader({ onClose }: { onClose: () => void }): ReactNode {
  return (
    <div className={SIDEBAR_HEADER}>
      <h2 className={SIDEBAR_TITLE}>Review comments</h2>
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

/**
 * Render the floating comments chip pinned to the bottom-right corner.
 *
 * @param props - Thread count and the toggle handler.
 * @returns The fixed chip wrapper.
 */
function CommentsChip({ count, open, onToggle }: {
  count: number;
  open: boolean;
  onToggle: () => void;
}): ReactNode {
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

/**
 * Render the comments chip and, while open, the fixed review sidebar.
 *
 * @param props - See {@link ReviewSidebarProps}.
 * @returns The chip wrapper and the optional sidebar overlay.
 */
export function ReviewSidebar({
  count,
  children,
  workspace,
  dir,
}: ReviewSidebarProps): ReactNode {
  const narrow = useMediaQuery(NARROW_QUERY);
  const blockOrder = useBlockOrder(workspace, dir);
  const { open, setReviewSidebarOpen, closeReviewSidebar } = useReviewSidebar();

  return (
    <>
      <CommentsChip count={count} open={open} onToggle={() => setReviewSidebarOpen(!open)} />
      {open ? (
        <aside
          data-testid="review-sidebar"
          aria-label="Review comments"
          className={SIDEBAR}
          style={{
            position: 'fixed',
            top: '4rem',
            right: 0,
            bottom: 0,
            width: narrow ? '100%' : '20rem',
            zIndex: 30,
            overflowY: 'auto',
          }}
        >
          <SidebarHeader onClose={closeReviewSidebar} />
          {injectBlockOrder(children, blockOrder)}
        </aside>
      ) : null}
    </>
  );
}
