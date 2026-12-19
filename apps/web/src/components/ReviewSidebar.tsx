/**
 * Right review sidebar and its floating comments chip.
 *
 * The chip stays pinned to the bottom-right corner of the viewport at every
 * width. Opening it shows the sidebar as an absolute overlay anchored to the
 * viewport-sized positioned app frame of the shell (a root carrying `relative`
 * and `h-dvh`), which pins it to the viewport's right edge at full height and
 * overlapping the header row, so the reading column never reflows and the bar
 * controls shift clear of it. Below 768px the sidebar becomes a bottom sheet;
 * between 768px and 1407px it pushes the content; at 1408px and wider it
 * overlays as a {@link REVIEW_SIDEBAR_WIDTH} strip.
 */

import { Children, Fragment, cloneElement, isValidElement, useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { useBlockCollapseByFile } from '../block-editor/use-collapse-state';
import type { ReviewerSession } from '../review/author-avatar';
import { ReviewComposer } from '../review/ReviewComposer';
import type { ComposerAnchor } from '../review/ReviewComposer';
import { ReviewPanel } from '../review/ReviewPanel';
import { useOptionalReviewContext, useReviewContext } from '../review/review-context';
import { REVIEW_SIDEBAR_WIDTH, openReviewSidebar, useReviewSidebar } from '../review/review-sidebar-store';
import { useSidebarLayout } from '../review/sidebar-layout';
import type { SidebarLayout } from '../review/sidebar-layout';
import type { PendingComment } from '../review/review-sidebar-store';
import { useBlockOrder } from '../review/use-block-order';
import { CommentsChip, ReviewSidebarHeader } from './ReviewSidebarHeader';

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
  /** Project whose shared block collapse store the panel follows. */
  projectKey?: string;
  /** Signed-in reviewer, injected into the hosted panel. */
  reviewer?: ReviewerSession | null;
}

/** Props injected into the sidebar's {@link ReviewPanel} child. */
interface PanelProps {
  blockOrder: readonly string[];
  focusedThreadId: string | null;
  projectKey?: string;
  reviewer: ReviewerSession | null;
  onSelect: (threadId: string, file?: string) => void;
}

/** Inject block order and focus props into every review panel child. */
function injectPanelProps(node: ReactNode, props: PanelProps): ReactNode {
  return Children.map(node, (child) => {
    if (!isValidElement(child)) return child;
    if (child.type === ReviewPanel) {
      const panel = child as ReactElement<Partial<PanelProps>>;
      return cloneElement(panel, props);
    }
    if (child.type === Fragment) {
      const fragment = child as ReactElement<{ children?: ReactNode }>;
      return <Fragment>{injectPanelProps(fragment.props.children, props)}</Fragment>;
    }
    return child;
  });
}

/**
 * Scroll the highlight of one thread into the viewport.
 *
 * @param threadId - Thread whose anchored mark should be revealed.
 * @param layout - Current sidebar layout; the sheet scrolls the passage to the top.
 * @returns Nothing.
 */
function scrollHighlightIntoView(threadId: string, layout: SidebarLayout): void {
  const marks = document.querySelectorAll<HTMLElement>('[data-thread-id]:not([data-testid])');
  for (const mark of marks) {
    if (mark.getAttribute('data-thread-id') === threadId) {
      mark.scrollIntoView({ block: layout === 'sheet' ? 'start' : 'center' });
      return;
    }
  }
}

/**
 * Track the thread whose highlight was last clicked.
 *
 * Clicking any anchored highlight focuses that thread and opens the review
 * sidebar, which marks the matching row as current.
 *
 * @returns The focused thread id and a setter used by sidebar selections.
 */
function useFocusedThread(): {
  focusedThreadId: string | null;
  focusThread: (threadId: string | null) => void;
} {
  const [focusedThreadId, setFocusedThreadId] = useState<string | null>(null);
  useEffect(() => {
    const handleClick = (event: MouseEvent): void => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const mark = target.closest('[data-thread-id]');
      const threadId = mark?.getAttribute('data-thread-id');
      if (threadId) {
        setFocusedThreadId(threadId);
        openReviewSidebar();
      }
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);
  return { focusedThreadId, focusThread: setFocusedThreadId };
}

/**
 * Select a thread, expanding its collapsed file and revealing its highlight.
 *
 * @param collapse - Block collapse store of the project.
 * @param focusThread - Setter marking the thread as current.
 * @param target - Thread id, layout and optional anchor file to reveal.
 */
function selectThread(
  collapse: ReturnType<typeof useBlockCollapseByFile>,
  focusThread: (threadId: string | null) => void,
  target: { threadId: string; layout: SidebarLayout; file: string | undefined },
): void {
  const { threadId, layout, file } = target;
  if (file !== undefined && collapse.isCollapsedFile(file)) collapse.expandFile(file);
  focusThread(threadId);
  scrollHighlightIntoView(threadId, layout);
}

const FALLBACK_NOTE =
  'rounded-md border border-amber-500 bg-amber-100 px-2 py-1 text-xs text-amber-800';
const SIDEBAR_BASE = 'flex flex-col gap-3 bg-white p-4 shadow-xl';
const SIDEBAR_STRIP = `${SIDEBAR_BASE} border-l border-gray-200`;
const SIDEBAR_SHEET = `${SIDEBAR_BASE} rounded-t-xl border-t border-gray-200`;

/** Inline positioning for the sidebar in its current layout mode. */
function sidebarStyle(layout: SidebarLayout): CSSProperties {
  if (layout === 'sheet') {
    return {
      position: 'absolute', left: 0, right: 0, bottom: 0,
      width: '100%', height: '45dvh', zIndex: 30,
    };
  }
  return {
    position: 'absolute', top: 0, right: 0, bottom: 0,
    width: REVIEW_SIDEBAR_WIDTH, zIndex: 30,
  };
}

/** Build the composer anchor of a pending comment from its file and optional anchor. */
function composerAnchor(pending: PendingComment): ComposerAnchor {
  return { file: pending.file, ...(pending.anchor ?? {}) };
}

/**
 * Render the pending comment composer at the top of the sidebar.
 *
 * Mounted with the pending comment as its key, so switching to another
 * pending comment resets the typed text. The textarea is focused on mount and
 * an unanchorable selection explains why the comment targets the section.
 *
 * @param props - Pending comment to compose.
 * @returns The optional fallback note and the focused composer.
 */
function PendingComposer({ pending }: { pending: PendingComment }): ReactNode {
  const review = useReviewContext();
  const { clearPendingComment } = useReviewSidebar();
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    hostRef.current?.querySelector('textarea')?.focus();
  }, []);

  const add = (input: Parameters<typeof review.addItem>[0]): void => {
    review.addItem(input);
    clearPendingComment();
  };

  return (
    <div ref={hostRef} data-testid="review-composer-host" className="flex flex-col gap-2">
      {pending.fallback ? (
        <p data-testid="composer-fallback-note" className={FALLBACK_NOTE}>
          Could not attach to the selected text; commenting on the whole section.
        </p>
      ) : null}
      <ReviewComposer anchor={composerAnchor(pending)} onAdd={add} onCancel={clearPendingComment} />
    </div>
  );
}

/**
 * Key the pending composer by the comment it composes.
 *
 * @param pending - Comment waiting for its text.
 * @returns A key unique to that pending comment.
 */
function pendingKey(pending: PendingComment): string {
  return JSON.stringify(pending);
}

/**
 * Render the comments chip and, while open, the review sidebar overlay.
 *
 * @param props - See {@link ReviewSidebarProps}.
 * @returns The chip wrapper and the optional sidebar overlay.
 */
export function ReviewSidebar({
  count,
  children,
  workspace,
  dir,
  projectKey,
  reviewer = null,
}: ReviewSidebarProps): ReactNode {
  const layout = useSidebarLayout();
  const blockOrder = useBlockOrder(workspace, dir);
  const collapse = useBlockCollapseByFile(projectKey ?? '');
  const { open, pending, setReviewSidebarOpen, closeReviewSidebar } = useReviewSidebar();
  const readOnly = useOptionalReviewContext()?.readOnly === true;
  const { focusedThreadId, focusThread } = useFocusedThread();
  const onSelect = (threadId: string, file?: string): void =>
    selectThread(collapse, focusThread, { threadId, layout, file });

  return (
    <>
      <CommentsChip count={count} open={open} onToggle={() => setReviewSidebarOpen(!open)} />
      {open ? (
        <aside
          data-testid="review-sidebar"
          aria-label="Review comments"
          data-layout={layout}
          className={layout === 'sheet' ? SIDEBAR_SHEET : SIDEBAR_STRIP}
          style={sidebarStyle(layout)}
        >
          <ReviewSidebarHeader count={count} onClose={closeReviewSidebar} />
          {pending !== null && !readOnly ? (
            <PendingComposer key={pendingKey(pending)} pending={pending} />
          ) : null}
          <div className="flex min-h-0 flex-1 flex-col">
            {injectPanelProps(children, {
              blockOrder, focusedThreadId, projectKey, reviewer, onSelect,
            })}
          </div>
        </aside>
      ) : null}
    </>
  );
}
