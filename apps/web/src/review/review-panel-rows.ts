/**
 * Flatten grouped review threads into the rows of the virtualized sidebar.
 *
 * Each block group contributes one header row followed by its thread rows.
 * Rows carry no pixel offsets: the virtualizer owns sizing and positioning and
 * measures each row after it mounts.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { observeElementRect, useVirtualizer } from '@tanstack/react-virtual';
import { canDecide } from '@opendraft/review';
import type { ReviewDecision } from '@opendraft/review';

import { reduceReviewKey } from './review-keys';
import { matchesThreadQuery } from './thread-search';
import { buildThreadView, GENERAL_GROUP } from './thread-view';
import type { ThreadFilter, ThreadGroup, ViewThread } from './thread-view';

/** Key of the header row that precedes manuscript-level threads. */
export const GENERAL_LABEL = 'General';

const BLOCKS_PREFIX = 'blocks/';
const QMD_SUFFIX = '.qmd';

/** Estimated height in pixels of a group header row. */
export const HEADER_ESTIMATE = 32;

/** Estimated height in pixels of the two-line compact thread row. */
export const ROW_ESTIMATE = 64;

/** Fallback viewport height when the scroller has not been measured. */
const DEFAULT_VIEWPORT_HEIGHT = 600;

/** Rows rendered beyond the visible window on each side. */
const OVERSCAN = 8;

/** One row of the flattened review list. */
export interface PanelRow {
  /** Stable identity used as the virtualizer item key. */
  key: string;
  /** Whether the row is a group header or a thread. */
  kind: 'header' | 'thread';
  /** Thread of a thread row. */
  thread?: ViewThread;
  /** Visible label of a header row. */
  label?: string;
  /** Group key of a header row or of the group owning a thread row. */
  groupKey?: string;
  /** Number of open threads in the group of a header row. */
  openCount?: number;
  /** Whether the group of a header row is collapsed. */
  collapsed?: boolean;
}

/** Options of {@link usePanelFocus}. */
export interface FocusOptions {
  visibleIds: readonly string[];
  focusedThreadId?: string | null;
  canDecideOn: (threadId: string, decision: ReviewDecision) => boolean;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
  scrollToThread: (threadId: string) => void;
}

/**
 * Track the current thread and handle roving keyboard focus.
 *
 * @param ctx - Visible ids, outside focus, decision policy and scroll callback.
 * @returns The active focus id, a setter and the key handler.
 */
export function usePanelFocus(ctx: FocusOptions) {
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

/**
 * Build a decision policy bound to the panel's threads.
 *
 * @param threads - All manuscript threads.
 * @param me - Login of the viewer.
 * @param canPush - Whether the viewer has push access.
 * @returns A predicate for one thread and decision.
 */
export function decider(threads: readonly ViewThread[], me: string, canPush: boolean) {
  return (threadId: string, decision: ReviewDecision): boolean => {
    const thread = threads.find((entry) => entry.id === threadId);
    if (thread === undefined) return false;
    return canDecide({ login: me, canPush }, { author: thread.author, kind: thread.kind }, decision);
  };
}

/**
 * Strip a block path down to its short header label.
 *
 * `blocks/_introduction.qmd` becomes `introduction` and the manuscript-level
 * group keeps the `General` label.
 *
 * @param key - Group key (block path or the general key).
 * @returns The label shown in the group header.
 */
export function headerLabel(key: string): string {
  if (key === GENERAL_GROUP) return GENERAL_LABEL;
  let label = key.startsWith(BLOCKS_PREFIX) ? key.slice(BLOCKS_PREFIX.length) : key;
  if (label.startsWith('_')) label = label.slice(1);
  if (label.endsWith(QMD_SUFFIX)) label = label.slice(0, -QMD_SUFFIX.length);
  return label;
}

/**
 * Flatten non-empty thread groups into header and thread rows.
 *
 * Collapsed groups keep their header but emit no thread rows, so the
 * virtualizer and the keyboard focus both skip their threads.
 *
 * @param groups - Visible groups in manuscript order.
 * @param collapsed - Keys of the groups whose threads are hidden.
 * @returns The rows in display order, headers first in each group.
 */
export function buildPanelRows(
  groups: readonly ThreadGroup[],
  collapsed: ReadonlySet<string> = new Set<string>(),
): PanelRow[] {
  const rows: PanelRow[] = [];
  for (const group of groups) {
    if (group.threads.length === 0) continue;
    const isCollapsed = collapsed.has(group.key);
    rows.push({
      key: `header:${group.key}`,
      kind: 'header',
      label: headerLabel(group.key),
      groupKey: group.key,
      openCount: group.threads.filter((thread) => thread.state === 'open').length,
      collapsed: isCollapsed,
    });
    if (isCollapsed) continue;
    for (const thread of group.threads) {
      rows.push({ key: `thread:${thread.id}`, kind: 'thread', thread, groupKey: group.key });
    }
  }
  return rows;
}

/**
 * Estimate the height of a row before it is measured.
 *
 * @param row - Row to estimate, or undefined for an out-of-range index.
 * @returns The estimated height in pixels.
 */
export function estimateRowSize(row: PanelRow | undefined): number {
  return row?.kind === 'header' ? HEADER_ESTIMATE : ROW_ESTIMATE;
}

/**
 * Stable virtualizer key of a row.
 *
 * @param row - Row to key, or undefined for an out-of-range index.
 * @param index - Fallback index used when the row is missing.
 * @returns The row key.
 */
export function rowKey(row: PanelRow | undefined, index: number): string | number {
  return row?.key ?? index;
}

/**
 * Index of the row showing a thread.
 *
 * @param rows - Flattened rows.
 * @param threadId - Thread id to locate.
 * @returns The row index, or -1 when the thread is not visible.
 */
export function rowIndexOfThread(rows: readonly PanelRow[], threadId: string): number {
  return rows.findIndex((row) => row.thread?.id === threadId);
}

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
/**
 * Virtualizer bound to the panel scroller with a jsdom-friendly fallback.
 *
 * @param opts - Rows to virtualize and the fallback viewport height.
 * @returns The virtualizer instance and the scroller ref.
 */
export function usePanelVirtualizer(opts: { rows: readonly PanelRow[]; viewportHeight?: number }) {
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
          cb({
            width: rect.width > 0 ? rect.width : 320,
            height: opts.viewportHeight ?? DEFAULT_VIEWPORT_HEIGHT,
          });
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

/**
 * State, filtering, virtualization and focus of the review panel.
 *
 * Collapse state is local to the panel: collapsing a group drops its thread
 * rows, so both the virtualizer and keyboard navigation skip them while the
 * progress counters keep counting every filtered thread.
 *
 * @param opts - Threads, viewer, filter and focus inputs.
 * @returns Filter, rows, virtualizer, focus and collapse controls.
 */
export function usePanelModel(opts: ModelOptions) {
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
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set<string>());
  const toggleGroup = (groupKey: string): void => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };
  const rows = useMemo(() => buildPanelRows(view.groups, collapsed), [view, collapsed]);
  const visibleIds = useMemo(
    () => rows.flatMap((row) => (row.thread === undefined ? [] : [row.thread.id])),
    [rows],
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
  return { filter, setFilter, query, setQuery, view, rows, v, focus, ref, toggleGroup };
}
