/**
 * Virtualized review-thread list of the reader sidebar.
 *
 * A header row precedes each block group; thread rows collapse to a compact
 * summary and expand into a full `ThreadCard` when focused. `@tanstack/react-virtual`
 * owns the windowing and measures every mounted row, so an expanded card pushes
 * the following rows down instead of overlapping them.
 */

import { ChevronRight } from 'lucide-react';
import type { ReviewDecision } from '@opendraft/review';

import { ReviewPanelControls } from './ReviewPanelControls';
import { ThreadCard } from './ThreadCard';
import { summarizeThread } from './thread-summary';
import { usePanelModel } from './review-panel-rows';
import type { PanelRow } from './review-panel-rows';
import type { ThreadFilter, ViewThread } from './thread-view';

/** Props of {@link ReviewPanel}. */
export interface ReviewPanelProps {
  /** All folded, anchored threads of the manuscript. */
  threads: readonly ViewThread[];
  /** GitHub login of the viewer. */
  me: string;
  /** Whether the viewer has push access. */
  canPush: boolean;
  /** Manuscript block paths in reading order. */
  blockOrder: readonly string[];
  filter?: ThreadFilter;
  /** Thread that should be scrolled into view and marked as current. */
  focusedThreadId?: string | null;
  /** Called when a thread row is clicked. */
  onSelect?: (threadId: string) => void;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
  /** Viewport height in pixels; measured from the scroller when omitted. */
  viewportHeight?: number;
}

const LIST = 'relative min-h-0 flex-1 overflow-y-auto bg-white';
const HEADER =
  'flex w-full items-center gap-1 bg-white px-1 py-1 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-800';
const HEADER_LABEL = 'truncate';
const HEADER_COUNT = 'rounded-full bg-gray-100 px-2 text-xs font-medium text-gray-700';
const HEADER_CHEVRON = 'shrink-0 transition-transform';
const PINNED = 'absolute left-0 right-0 top-0 z-10 border-b border-gray-100 bg-white';
const ROW =
  'flex w-full items-baseline gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-left hover:bg-gray-50';
const ROW_AUTHOR = 'text-sm font-medium text-black';
const ROW_STATE = 'rounded-full bg-gray-100 px-2 text-xs font-medium text-gray-700';
const ROW_EXCERPT = 'truncate text-xs text-gray-600';
const PROGRESS = 'text-xs font-medium text-gray-600';
const ITEM_STYLE = { position: 'absolute', top: 0, left: 0, right: 0 } as const;

/**
 * Render a collapsible group header button.
 *
 * @param props - Header row and the collapse toggle.
 * @returns The group header button with its label and open count.
 */
function GroupHeader(props: { row: PanelRow; onToggle: (groupKey: string) => void }) {
  const { row, onToggle } = props;
  const collapsed = row.collapsed === true;
  return (
    <button
      type="button"
      data-testid="thread-group-header"
      aria-expanded={!collapsed}
      className={HEADER}
      onClick={() => {
        if (row.groupKey !== undefined) onToggle(row.groupKey);
      }}
    >
      <ChevronRight
        aria-hidden="true"
        size={14}
        className={`${HEADER_CHEVRON} ${collapsed ? '' : 'rotate-90'}`}
      />
      <span data-testid="thread-group-label" className={HEADER_LABEL}>{row.label}</span>
      <span data-testid="thread-group-count" className={HEADER_COUNT}>{row.openCount ?? 0}</span>
    </button>
  );
}

/**
 * Render a compact thread summary button.
 *
 * @param props - Thread and focus callback.
 * @returns The compact row button.
 */
function CompactRow(props: { thread: ViewThread; onFocus: (threadId: string) => void }) {
  const { thread, onFocus } = props;
  return (
    <button type="button" data-testid="thread-compact" className={ROW} onClick={() => onFocus(thread.id)}>
      <span className={ROW_AUTHOR}>{thread.author}</span>
      <span className={ROW_STATE}>{thread.state}</span>
      <span className={ROW_EXCERPT}>{summarizeThread(thread)}</span>
    </button>
  );
}

/**
 * Render one virtualized row, either a header or a thread.
 *
 * @param props - Row, focus state, viewer and callbacks.
 * @returns The row content, without positioning.
 */
function PanelItem(props: {
  row: PanelRow;
  focused: boolean;
  me: string;
  canPush: boolean;
  onSelect?: (threadId: string) => void;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
  onFocus: (threadId: string) => void;
  onToggle: (groupKey: string) => void;
}) {
  const { row, focused, me, canPush, onSelect, onDecide, onFocus, onToggle } = props;
  if (row.kind === 'header') {
    return <GroupHeader row={row} onToggle={onToggle} />;
  }
  if (row.thread === undefined) return null;
  const thread = row.thread;
  return (
    <div
      data-testid="thread-row"
      data-thread-id={thread.id}
      aria-current={focused ? 'true' : undefined}
      className="flex flex-col"
      onClick={() => onSelect?.(thread.id)}
    >
      {focused ? (
        <ThreadCard thread={thread} viewer={me} canPush={canPush} onDecide={onDecide} />
      ) : (
        <CompactRow thread={thread} onFocus={onFocus} />
      )}
    </div>
  );
}

/** Props of {@link PanelList}. */
interface ListProps {
  model: ReturnType<typeof usePanelModel>;
  me: string;
  canPush: boolean;
  onSelect?: (threadId: string) => void;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
}

/**
 * Find the group header to pin above the visible rows.
 *
 * @param model - Panel model with rows, virtualizer and scroll offset.
 * @returns The header row of the group in view, or undefined when none.
 */
function pinnedHeader(model: ReturnType<typeof usePanelModel>): PanelRow | undefined {
  const items = model.v.getVirtualItems();
  const first = items.find((item) => item.end > (model.v.scrollOffset ?? 0)) ?? items[0];
  if (first === undefined) return undefined;
  let index = first.index;
  while (index >= 0 && model.rows[index]?.kind !== 'header') index -= 1;
  if (index < 0 || model.rows[index]?.kind === model.rows[first.index]?.kind) return undefined;
  return model.rows[index];
}

/**
 * Render the scroll container and its virtualized rows.
 *
 * @param props - Panel model, viewer and callbacks.
 * @returns The virtualized thread list.
 */
function PanelList({ model, me, canPush, onSelect, onDecide }: ListProps) {
  const pinned = pinnedHeader(model);
  return (
    <div
      ref={model.ref}
      data-testid="review-list"
      tabIndex={0}
      role="group"
      aria-label="Thread list"
      className={LIST}
      onKeyDown={model.focus.handleKey}
    >
      <div style={{ height: model.v.getTotalSize(), position: 'relative' }}>
        {model.v.getVirtualItems().map((item) => {
          const row = model.rows[item.index];
          if (row === undefined) return null;
          return (
            <div
              key={item.key}
              data-index={item.index}
              ref={model.v.measureElement}
              style={{ ...ITEM_STYLE, transform: `translateY(${item.start}px)` }}
            >
              <PanelItem
                row={row}
                focused={row.thread?.id === model.focus.focusId}
                me={me}
                canPush={canPush}
                onSelect={onSelect}
                onDecide={onDecide}
                onFocus={model.focus.setFocusId}
                onToggle={model.toggleGroup}
              />
            </div>
          );
        })}
      </div>
      {pinned === undefined ? null : (
        <div
          data-testid="thread-group-pinned"
          className={PINNED}
          style={{ top: model.v.scrollOffset ?? 0 }}
        >
          <GroupHeader row={pinned} onToggle={model.toggleGroup} />
        </div>
      )}
    </div>
  );
}

/**
 * Render the filtered, grouped and virtualized review list.
 *
 * @param props - See {@link ReviewPanelProps}.
 * @returns The filter chips, the progress line and the virtualized thread list.
 */
export function ReviewPanel({
  threads, me, canPush, blockOrder, filter: initialFilter = 'open', focusedThreadId, onSelect, onDecide,
  viewportHeight,
}: ReviewPanelProps) {
  const model = usePanelModel({
    threads, me, canPush, blockOrder, initialFilter, focusedThreadId, onDecide, viewportHeight,
  });
  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2" aria-label="Review threads">
      <ReviewPanelControls
        filter={model.filter}
        onFilterChange={model.setFilter}
        query={model.query}
        onQueryChange={model.setQuery}
      />
      <p data-testid="review-progress" className={PROGRESS}>
        {model.view.counts.open} of {model.view.counts.total} open
      </p>
      <PanelList
        model={model}
        me={me}
        canPush={canPush}
        onSelect={onSelect}
        onDecide={onDecide}
      />
    </section>
  );
}

export default ReviewPanel;
