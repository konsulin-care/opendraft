/**
 * Virtualized review-thread list of the reader sidebar.
 *
 * A header row precedes each block group; thread rows collapse to a compact
 * summary and expand into a full `ThreadCard` when focused. `@tanstack/react-virtual`
 * owns the windowing and measures every mounted row, so an expanded card pushes
 * the following rows down instead of overlapping them.
 */

import { useMemo, useRef, useState } from 'react';
import { observeElementRect, useVirtualizer } from '@tanstack/react-virtual';
import type { ReviewDecision } from '@opendraft/review';

import { ReviewPanelControls } from './ReviewPanelControls';
import { ThreadCard } from './ThreadCard';
import { matchesThreadQuery } from './thread-search';
import { summarizeThread } from './thread-summary';
import { buildThreadView } from './thread-view';
import type { ThreadFilter, ViewThread } from './thread-view';
import {
  buildPanelRows,
  decider,
  estimateRowSize,
  rowIndexOfThread,
  rowKey,
  usePanelFocus,
} from './review-panel-rows';
import type { PanelRow } from './review-panel-rows';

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

const DEFAULT_VIEWPORT_HEIGHT = 600;
const OVERSCAN = 8;
const LIST = 'overflow-y-auto rounded-md border border-gray-200 bg-white';
const HEADER = 'truncate text-xs font-semibold uppercase tracking-wide text-gray-500';
const ROW =
  'flex w-full items-baseline gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-left hover:bg-gray-50';
const ROW_AUTHOR = 'text-sm font-medium text-black';
const ROW_STATE = 'rounded-full bg-gray-100 px-2 text-xs font-medium text-gray-700';
const ROW_EXCERPT = 'truncate text-xs text-gray-600';
const PROGRESS = 'text-xs font-medium text-gray-600';
const ITEM_STYLE = { position: 'absolute', top: 0, left: 0, right: 0 } as const;

/** Options of {@link usePanelModel}. */
interface ModelOptions {
  threads: readonly ViewThread[];
  me: string;
  canPush: boolean;
  blockOrder: readonly string[];
  initialFilter: ThreadFilter;
  focusedThreadId?: string | null;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
  viewportHeight?: number;
}

/** Options of {@link usePanelVirtualizer}. */
interface VirtualOptions {
  rows: readonly PanelRow[];
  viewportHeight?: number;
}

/** Create the row virtualizer and its scroll element ref. */
function usePanelVirtualizer(opts: VirtualOptions) {
  const ref = useRef<HTMLDivElement | null>(null);
  const v = useVirtualizer({
    count: opts.rows.length,
    getScrollElement: () => ref.current,
    estimateSize: (index) => estimateRowSize(opts.rows[index]),
    getItemKey: (index) => rowKey(opts.rows[index], index),
    // jsdom reports a zero-height scroller; keep the configured viewport so
    // rows still render there instead of collapsing the window to nothing.
    observeElementRect: (instance, cb) => {
      let first = true;
      return observeElementRect(instance, (rect) => {
        if (first && rect.height === 0) {
          first = false;
          cb({ width: rect.width > 0 ? rect.width : 320, height: opts.viewportHeight ?? DEFAULT_VIEWPORT_HEIGHT });
          return;
        }
        first = false;
        cb(rect);
      });
    },
    measureElement: (element) => {
      const measured = (element as HTMLElement).offsetHeight;
      if (measured > 0) return measured;
      return estimateRowSize(opts.rows[Number(element.getAttribute('data-index'))]);
    },
    overscan: OVERSCAN,
    initialRect: { width: 320, height: opts.viewportHeight ?? DEFAULT_VIEWPORT_HEIGHT },
  });
  return { v, ref };
}

/** State, filtering, virtualization and focus of the review panel. */
function usePanelModel(opts: ModelOptions) {
  const [filter, setFilter] = useState<ThreadFilter>(opts.initialFilter);
  const [query, setQuery] = useState('');
  const searched = useMemo(
    () => opts.threads.filter((thread) => matchesThreadQuery(thread, query)),
    [opts.threads, query],
  );
  const view = useMemo(
    () => buildThreadView(searched, { filter, me: opts.me, blockOrder: opts.blockOrder }),
    [searched, filter, opts.me, opts.blockOrder],
  );
  const rows = useMemo(() => buildPanelRows(view.groups), [view]);
  const visibleIds = useMemo(
    () => view.groups.flatMap((group) => group.threads.map((thread) => thread.id)),
    [view],
  );
  const { v, ref } = usePanelVirtualizer({ rows, viewportHeight: opts.viewportHeight });
  const focus = usePanelFocus({
    visibleIds,
    focusedThreadId: opts.focusedThreadId,
    canDecideOn: decider(opts.threads, opts.me, opts.canPush),
    onDecide: opts.onDecide,
    scrollToThread: (threadId) => {
      const index = rowIndexOfThread(rows, threadId);
      if (index >= 0) v.scrollToIndex(index, { align: 'auto' });
    },
  });
  return { filter, setFilter, query, setQuery, view, rows, v, focus, ref };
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
}) {
  const { row, focused, me, canPush, onSelect, onDecide, onFocus } = props;
  if (row.kind === 'header') {
    return <h3 data-testid="thread-group-header" className={HEADER}>{row.label}</h3>;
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
  viewportHeight?: number;
  onSelect?: (threadId: string) => void;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
}

/**
 * Render the scroll container and its virtualized rows.
 *
 * @param props - Panel model, viewer and callbacks.
 * @returns The virtualized thread list.
 */
function PanelList({ model, me, canPush, viewportHeight, onSelect, onDecide }: ListProps) {
  return (
    <div
      ref={model.ref}
      data-testid="review-list"
      tabIndex={0}
      role="group"
      aria-label="Thread list"
      className={LIST}
      style={{ height: viewportHeight ?? DEFAULT_VIEWPORT_HEIGHT }}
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
              />
            </div>
          );
        })}
      </div>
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
    <section className="flex flex-col gap-2" aria-label="Review threads">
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
        viewportHeight={viewportHeight}
        onSelect={onSelect}
        onDecide={onDecide}
      />
    </section>
  );
}

export default ReviewPanel;
