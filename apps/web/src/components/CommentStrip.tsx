/**
 * Fixed right comment strip.
 *
 * On non-narrow viewports a ~40px strip sits at the right edge of the
 * viewport with one Comment button aligned to the active selection or
 * paragraph. The button refuses the mousedown default so the editor keeps its
 * focus and selection, then publishes the pending comment for that range.
 * The strip renders nothing on narrow viewports or without a target.
 */

import type { ReactNode } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import { NARROW_QUERY, useMediaQuery } from '../hooks/use-media-query';
import { useCommentTarget } from '../review/comment-target';
import { useOptionalReviewContext } from '../review/review-context';
import { useReviewSidebar } from '../review/review-sidebar-store';

/** Width of the open review sidebar on wide screens. */
const SIDEBAR_WIDTH = '20rem';

/** Width of the fixed comment strip. */
const STRIP_WIDTH = '2.5rem';

const BUTTON =
  'flex size-9 items-center justify-center rounded-full border border-gray-300 bg-white text-gray-600 shadow-sm hover:bg-gray-100 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600';

/**
 * Render the fixed right comment strip with its aligned Comment button.
 *
 * The strip is shifted left of the review sidebar while it is open on wide
 * screens, so the button never hides underneath the sidebar overlay.
 *
 * @returns The strip, or null on narrow viewports and without a target.
 */
export function CommentStrip(): ReactNode {
  const narrow = useMediaQuery(NARROW_QUERY);
  const target = useCommentTarget();
  const { open } = useReviewSidebar();
  const readOnly = useOptionalReviewContext()?.readOnly ?? false;
  if (narrow || target === null || readOnly) return null;

  return (
    <div
      data-testid="comment-strip"
      style={{
        position: 'fixed',
        top: 0,
        bottom: 0,
        right: open ? SIDEBAR_WIDTH : 0,
        width: STRIP_WIDTH,
        zIndex: 20,
        pointerEvents: 'none',
      }}
    >
      <button
        type="button"
        aria-label="Comment"
        className={BUTTON}
        style={{ position: 'absolute', top: target.top, right: 0, pointerEvents: 'auto' }}
        onMouseDown={(event) => event.preventDefault()}
        onClick={target.trigger}
      >
        <MessageSquarePlus className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}
