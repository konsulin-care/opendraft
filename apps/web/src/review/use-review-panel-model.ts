/**
 * State model of the review sidebar.
 *
 * Filtering, collapse state, virtualization and keyboard focus live here so
 * the presentation components in `ReviewPanel.tsx` stay focused on rendering.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReviewDecision } from '@opendraft/review';

import { useBlockCollapseByFile } from '../block-editor/use-collapse-state';
import { useOptionalReviewContext } from './review-context';
import { filterOptions } from './filter-options';
import { usePersistedFilter } from './review-filter-store';
import {
  buildPanelRows, decider, rowIndexOfThread, usePanelFocus, usePanelVirtualizer,
} from './review-panel-rows';
import { DEFAULT_FILTER, threadMatchesFilter } from './thread-filter';
import type { ThreadFilterSet } from './thread-filter';
import { matchesThreadQuery } from './thread-search';
import { buildThreadView, GENERAL_GROUP } from './thread-view';
import type { ViewThread } from './thread-view';

/** Options of {@link useReviewPanelModel}. */
export interface ReviewPanelModelOptions {
  threads: readonly ViewThread[];
  me: string;
  canPush: boolean;
  blockOrder: readonly string[];
  projectKey?: string;
  initialFilter?: ThreadFilterSet;
  focusedThreadId?: string | null;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
  /** Disable decisions while the sidebar is shown read-only. */
  readOnly?: boolean;
  viewportHeight?: number;
}

/**
 * Collapse state shared with the block editor.
 *
 * File groups follow the editor collapse state until the user toggles them in
 * the panel; the general group keeps panel-local state.
 *
 * @param projectKey - Project whose editor collapse state is reused.
 * @returns A resolver and a toggle for group collapse keys.
 */
function usePanelCollapse(projectKey?: string) {
  const editor = useBlockCollapseByFile(projectKey ?? '');
  const [local, setLocal] = useState<ReadonlySet<string>>(() => new Set<string>());
  const [overrides, setOverrides] = useState<ReadonlyMap<string, { value: boolean; editor: boolean }>>(
    () => new Map(),
  );
  const resolve = useCallback(
    (groupKey: string): boolean => {
      if (groupKey === GENERAL_GROUP) return local.has(groupKey);
      const override = overrides.get(groupKey);
      return override === undefined ? editor.isCollapsedFile(groupKey) : override.value;
    },
    [local, overrides, editor.isCollapsedFile],
  );
  useEffect(() => {
    setOverrides((current) => {
      let next: Map<string, { value: boolean; editor: boolean }> | null = null;
      for (const [key, entry] of current) {
        if (editor.isCollapsedFile(key) === entry.editor) continue;
        next ??= new Map(current);
        next.delete(key);
      }
      return next ?? current;
    });
  }, [editor.isCollapsedFile]);
  const toggleGroup = useCallback(
    (groupKey: string): void => {
      if (groupKey === GENERAL_GROUP) {
        setLocal((current) => {
          const next = new Set(current);
          if (next.has(groupKey)) next.delete(groupKey);
          else next.add(groupKey);
          return next;
        });
        return;
      }
      const editorValue = editor.isCollapsedFile(groupKey);
      setOverrides((current) => {
        const next = new Map(current);
        next.set(groupKey, { value: !(current.get(groupKey)?.value ?? editorValue), editor: editorValue });
        return next;
      });
    },
    [editor.isCollapsedFile],
  );
  return { resolve, toggleGroup };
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
export function useReviewPanelModel(opts: ReviewPanelModelOptions) {
  const rounds = useOptionalReviewContext()?.rounds ?? [];
  const [filter, setFilter] = usePersistedFilter(opts.projectKey, opts.initialFilter ?? DEFAULT_FILTER);
  const [query, setQuery] = useState('');
  const options = useMemo(
    () => filterOptions(opts.threads, opts.blockOrder, rounds),
    [opts.threads, opts.blockOrder, rounds],
  );
  const searched = useMemo(
    () => opts.threads.filter((entry) => matchesThreadQuery(entry, query)),
    [opts.threads, query],
  );
  const view = useMemo(
    () =>
      buildThreadView(searched, {
        match: (thread) => threadMatchesFilter(thread, filter, { me: opts.me, rounds }),
        me: opts.me,
        blockOrder: opts.blockOrder,
      }),
    [searched, filter, opts.me, opts.blockOrder, rounds],
  );
  const collapse = usePanelCollapse(opts.projectKey);
  const collapsed = useMemo(() => {
    const set = new Set<string>();
    for (const group of view.groups) if (collapse.resolve(group.key)) set.add(group.key);
    return set;
  }, [view, collapse.resolve]);
  const rows = useMemo(() => buildPanelRows(view.groups, collapsed), [view, collapsed]);
  const visibleIds = useMemo(
    () => rows.flatMap((row) => (row.thread === undefined ? [] : [row.thread.id])),
    [rows],
  );
  const { v, ref } = usePanelVirtualizer({ rows, viewportHeight: opts.viewportHeight });
  const focus = usePanelFocus({
    visibleIds,
    focusedThreadId: opts.focusedThreadId,
    canDecideOn: opts.readOnly === true ? () => false : decider(opts.threads, opts.me, opts.canPush),
    onDecide: opts.readOnly === true ? undefined : opts.onDecide,
    scrollToThread: (threadId) => {
      const index = rowIndexOfThread(rows, threadId);
      if (index >= 0) v.scrollToIndex(index, { align: 'auto' });
    },
  });
  return {
    filter, setFilter, filterOptions: options, query, setQuery, view, rows, v, focus, ref,
    toggleGroup: collapse.toggleGroup,
  };
}
