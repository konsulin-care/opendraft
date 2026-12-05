/**
 * Windowed review-thread list of the reader sidebar.
 *
 * Only the rows inside the scroll viewport plus a small overscan render: each
 * row kind has a fixed height estimate and the slice is derived from the scroll
 * offset. The focused thread renders as a full `ThreadCard`, the others as
 * compact rows; keys go through `reduceReviewKey`.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, UIEvent } from 'react';
import { canDecide } from '@opendraft/review';
import type { ReviewDecision } from '@opendraft/review';

import { ThreadCard } from './ThreadCard';
import { reduceReviewKey } from './review-keys';
import { GENERAL_GROUP, buildThreadView } from './thread-view';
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
  rowHeight?: number;
  headerHeight?: number;
  overscan?: number;
  /** Viewport height in pixels; measured from the scroller when omitted. */
  viewportHeight?: number;
}

const FILTERS: readonly ThreadFilter[] = ['open', 'suggestions', 'comments', 'mine', 'outdated', 'resolved'];
const DEFAULT_ROW_HEIGHT = 96;
const DEFAULT_HEADER_HEIGHT = 32;
const DEFAULT_VIEWPORT_HEIGHT = 600;
const DEFAULT_OVERSCAN = 240;
const GENERAL_LABEL = 'General';
const LIST = 'overflow-y-auto rounded-md border border-gray-200 bg-white';
const HEADER = 'truncate text-xs font-semibold uppercase tracking-wide text-gray-500';
const ROW =
  'flex w-full items-baseline gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-left hover:bg-gray-50';
const ROW_AUTHOR = 'text-sm font-medium text-black';
const ROW_STATE = 'rounded-full bg-gray-100 px-2 text-xs font-medium text-gray-700';
const ROW_EXCERPT = 'truncate text-xs text-gray-600';
const CHIP =
  'rounded-full border border-gray-300 bg-white px-2 py-0.5 text-xs font-medium text-gray-700 hover:bg-gray-100';
const CHIP_ACTIVE = 'rounded-full border border-black bg-black px-2 py-0.5 text-xs font-medium text-white';
const PROGRESS = 'text-xs font-medium text-gray-600';

/** One positioned row of the flattened list. */
interface PanelRow {
  key: string;
  kind: 'header' | 'thread';
  top: number;
  height: number;
  thread?: ViewThread;
  label?: string;
}

/** Options of {@link PanelScroller}. */
interface ScrollerProps {
  rows: readonly PanelRow[];
  total: number;
  slice: { start: number; end: number };
  scroll: ReturnType<typeof usePanelScroll>;
  focus: ReturnType<typeof usePanelFocus>;
  me: string;
  canPush: boolean;
  onSelect?: (threadId: string) => void;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
}
function buildRows(
  groups: { key: string; threads: readonly ViewThread[] }[],
  rowHeight: number,
  headerHeight: number,
): { rows: PanelRow[]; total: number } {
  const rows: PanelRow[] = [];
  let top = 0;
  for (const group of groups) {
    if (group.threads.length === 0) continue;
    const label = group.key === GENERAL_GROUP ? GENERAL_LABEL : group.key;
    rows.push({ key: `header:${group.key}`, kind: 'header', top, height: headerHeight, label });
    top += headerHeight;
    for (const thread of group.threads) {
      rows.push({ key: `thread:${thread.id}`, kind: 'thread', top, height: rowHeight, thread });
      top += rowHeight;
    }
  }
  return { rows, total: top };
}
function computeWindow(
  rows: readonly PanelRow[],
  top: number,
  height: number,
  overscan: number,
): { start: number; end: number } {
  const from = Math.max(0, top - overscan);
  const to = top + height + overscan;
  const found = rows.findIndex((row) => row.top + row.height >= from);
  const start = found === -1 ? rows.length : found;
  const end = rows.findIndex((row, index) => index >= start && row.top >= to);
  return { start, end: end === -1 ? rows.length : end };
}
function styleOf(row: PanelRow): CSSProperties {
  return { position: 'absolute', top: row.top, left: 0, right: 0, height: row.height };
}
function usePanelScroll(viewportHeight?: number) {
  const [top, setTop] = useState(0);
  const [measured, setMeasured] = useState(0);
  const ref = useRef<HTMLDivElement | null>(null);
  const height = viewportHeight ?? (measured > 0 ? measured : DEFAULT_VIEWPORT_HEIGHT);
  const handleScroll = (event: UIEvent<HTMLDivElement>): void => {
    setTop(event.currentTarget.scrollTop);
    if (measured !== event.currentTarget.clientHeight) setMeasured(event.currentTarget.clientHeight);
  };
  const toRow = (rows: readonly PanelRow[], threadId: string): void => {
    const row = rows.find((entry) => entry.thread?.id === threadId);
    if (row === undefined) return;
    const target = Math.max(0, row.top - height / 3);
    if (row.top < top || row.top + row.height > top + height) {
      setTop(target);
      if (ref.current !== null) ref.current.scrollTop = target;
    }
  };
  return { top, height, ref, handleScroll, toRow };
}
function usePanelFocus(ctx: {
  visibleIds: readonly string[];
  focusedThreadId?: string | null;
  canDecideOn: (threadId: string, decision: ReviewDecision) => boolean;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
  scrollToThread: (threadId: string) => void;
}) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const scrollRef = useRef(ctx.scrollToThread);
  scrollRef.current = ctx.scrollToThread;
  const activeId = ctx.focusedThreadId ?? focusId;

  useEffect(() => {
    if (ctx.focusedThreadId != null) scrollRef.current(ctx.focusedThreadId);
  }, [ctx.focusedThreadId]);

  const handleKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const target = event.target;
    const isTyping =
      target instanceof HTMLElement &&
      (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName));
    const result = reduceReviewKey({ focusId: activeId, visibleIds: ctx.visibleIds }, event.key, {
      isTyping,
      canDecide: ctx.canDecideOn,
    });
    if (result.focusId !== activeId) {
      event.preventDefault();
      setFocusId(result.focusId);
      if (result.focusId !== null) ctx.scrollToThread(result.focusId);
    }
    if (result.action?.type === 'stage' && result.focusId !== null) {
      ctx.onDecide?.(result.focusId, result.action.decision);
    }
  };
  return { focusId: activeId, setFocusId, handleKey };
}
function decider(threads: readonly ViewThread[], me: string, canPush: boolean) {
  return (threadId: string, decision: ReviewDecision): boolean => {
    const thread = threads.find((entry) => entry.id === threadId);
    if (thread === undefined) return false;
    return canDecide({ login: me, canPush }, { author: thread.author, kind: thread.kind }, decision);
  };
}
function FilterChips({ filter, onChange }: { filter: ThreadFilter; onChange: (filter: ThreadFilter) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {FILTERS.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={filter === value}
          className={filter === value ? CHIP_ACTIVE : CHIP}
          onClick={() => onChange(value)}
        >
          {value.charAt(0).toUpperCase() + value.slice(1)}
        </button>
      ))}
    </div>
  );
}
function ThreadRow(props: {
  thread: ViewThread;
  focused: boolean;
  me: string;
  canPush: boolean;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
  onFocus: (threadId: string) => void;
}) {
  const { thread, focused, me, canPush, onDecide, onFocus } = props;
  if (focused) return <ThreadCard thread={thread} viewer={me} canPush={canPush} onDecide={onDecide} />;
  return (
    <button type="button" data-testid="thread-compact" className={ROW} onClick={() => onFocus(thread.id)}>
      <span className={ROW_AUTHOR}>{thread.author}</span>
      <span className={ROW_STATE}>{thread.state}</span>
      <span className={ROW_EXCERPT}>{thread.comment ?? thread.exact ?? ''}</span>
    </button>
  );
}
function PanelScroller({ rows, total, slice, scroll, focus, me, canPush, onSelect, onDecide }: ScrollerProps) {
  const rowProps = { me, canPush, onDecide, onFocus: focus.setFocusId };
  return (
    <div
      ref={scroll.ref}
      data-testid="review-list"
      tabIndex={0}
      role="group"
      aria-label="Thread list"
      className={LIST}
      style={{ height: scroll.height }}
      onScroll={scroll.handleScroll}
      onKeyDown={focus.handleKey}
    >
      <div style={{ height: total, position: 'relative' }}>
        {rows.slice(slice.start, slice.end).map((row) => {
          if (row.kind === 'header') {
            return (
              <h3 key={row.key} data-testid="thread-group-header" style={styleOf(row)} className={HEADER}>
                {row.label}
              </h3>
            );
          }
          if (row.thread === undefined) return null;
          const focused = row.thread.id === focus.focusId;
          return (
            <div
              key={row.key}
              data-testid="thread-row"
              data-thread-id={row.thread.id}
              aria-current={focused ? 'true' : undefined}
              style={styleOf(row)}
              onClick={() => onSelect?.(row.thread!.id)}
            >
              <ThreadRow thread={row.thread} focused={focused} {...rowProps} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Render the filtered, grouped and windowed review list.
 *
 * @param props - See {@link ReviewPanelProps}.
 * @returns The filter chips, the progress line and the windowed thread list.
 */
export function ReviewPanel({
  threads, me, canPush, blockOrder, filter: initialFilter = 'open', focusedThreadId, onSelect, onDecide,
  rowHeight = DEFAULT_ROW_HEIGHT, headerHeight = DEFAULT_HEADER_HEIGHT, overscan = DEFAULT_OVERSCAN,
  viewportHeight,
}: ReviewPanelProps) {
  const [filter, setFilter] = useState<ThreadFilter>(initialFilter);
  const view = useMemo(
    () => buildThreadView(threads, { filter, me, blockOrder }),
    [threads, filter, me, blockOrder],
  );
  const { rows, total } = useMemo(() => buildRows(view.groups, rowHeight, headerHeight), [view, rowHeight, headerHeight]);
  const scroll = usePanelScroll(viewportHeight);
  const slice = computeWindow(rows, scroll.top, scroll.height, overscan);
  const focus = usePanelFocus({
    visibleIds: view.groups.flatMap((group) => group.threads.map((thread) => thread.id)),
    focusedThreadId,
    canDecideOn: decider(threads, me, canPush),
    onDecide,
    scrollToThread: (threadId) => scroll.toRow(rows, threadId),
  });
  return (
    <section className="flex flex-col gap-2" aria-label="Review threads">
      <FilterChips filter={filter} onChange={setFilter} />
      <p data-testid="review-progress" className={PROGRESS}>
        {view.counts.open} of {view.counts.total} open
      </p>
      <PanelScroller rows={rows} total={total} slice={slice} scroll={scroll} focus={focus} me={me} canPush={canPush} onSelect={onSelect} onDecide={onDecide} />
    </section>
  );
}

export default ReviewPanel;
