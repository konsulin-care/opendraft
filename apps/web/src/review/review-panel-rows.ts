/**
 * Flatten grouped review threads into the rows of the virtualized sidebar.
 *
 * Each block group contributes one header row followed by its thread rows.
 * Rows carry no pixel offsets: the virtualizer owns sizing and positioning and
 * measures each row after it mounts.
 */

import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { canDecide } from '@opendraft/review';
import type { ReviewDecision } from '@opendraft/review';

import { reduceReviewKey } from './review-keys';
import { GENERAL_GROUP } from './thread-view';
import type { ThreadGroup, ViewThread } from './thread-view';

/** Key of the header row that precedes manuscript-level threads. */
export const GENERAL_LABEL = 'General';

/** Estimated height in pixels of a group header row. */
export const HEADER_ESTIMATE = 32;

/** Estimated height in pixels of a compact thread row. */
export const ROW_ESTIMATE = 44;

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
 * Flatten non-empty thread groups into header and thread rows.
 *
 * @param groups - Visible groups in manuscript order.
 * @returns The rows in display order, headers first in each group.
 */
export function buildPanelRows(groups: readonly ThreadGroup[]): PanelRow[] {
  const rows: PanelRow[] = [];
  for (const group of groups) {
    if (group.threads.length === 0) continue;
    const label = group.key === GENERAL_GROUP ? GENERAL_LABEL : group.key;
    rows.push({ key: `header:${group.key}`, kind: 'header', label });
    for (const thread of group.threads) {
      rows.push({ key: `thread:${thread.id}`, kind: 'thread', thread });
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
