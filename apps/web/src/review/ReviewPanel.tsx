import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { observeElementRect, useVirtualizer } from '@tanstack/react-virtual';
import type { ReviewDecision } from '@opendraft/review';

import { useBlockCollapseByFile } from '../block-editor/use-collapse-state';
import { ReviewPanelControls } from './ReviewPanelControls';
import { ThreadCard } from './ThreadCard';
import { summarizeThread } from './thread-summary';
import {
  buildPanelRows, decider, estimateRowSize, rowIndexOfThread, rowKey, usePanelFocus,
} from './review-panel-rows';
import type { PanelRow } from './review-panel-rows';
import { matchesThreadQuery } from './thread-search';
import { buildThreadView, GENERAL_GROUP } from './thread-view';
import type { ThreadFilter, ViewThread } from './thread-view';

export interface ReviewPanelProps {
  threads: readonly ViewThread[];
  me: string;
  canPush: boolean;
  blockOrder: readonly string[];
  projectKey?: string;
  filter?: ThreadFilter;
  focusedThreadId?: string | null;
  onSelect?: (threadId: string, file?: string) => void;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
  viewportHeight?: number;
}
const LIST = 'relative min-h-0 flex-1 overflow-y-auto bg-white';
const HEADER =
  'flex w-full items-center gap-1 bg-white px-1 py-1 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-800';
const HEADER_LABEL = 'truncate';
const HEADER_COUNT = 'rounded-full bg-gray-100 px-2 text-xs font-medium text-gray-700';
const HEADER_CHEVRON = 'shrink-0 transition-transform';
const ROW =
  'flex w-full items-baseline gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-left hover:bg-gray-50';
const ROW_AUTHOR = 'text-sm font-medium text-black';
const ROW_STATE = 'rounded-full bg-gray-100 px-2 text-xs font-medium text-gray-700';
const ROW_EXCERPT = 'truncate text-xs text-gray-600';
const PROGRESS = 'text-xs font-medium text-gray-600';
const ITEM_STYLE = { position: 'absolute', top: 0, left: 0, right: 0 } as const;
const DEFAULT_VIEWPORT_HEIGHT = 600;
const OVERSCAN = 8;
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
function usePanelVirtualizer(opts: { rows: readonly PanelRow[]; viewportHeight?: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const v = useVirtualizer({
    count: opts.rows.length,
    getScrollElement: () => ref.current,
    estimateSize: (index) => estimateRowSize(opts.rows[index]),
    getItemKey: (index) => rowKey(opts.rows[index], index),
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
function useReviewPanelModel(opts: {
  threads: readonly ViewThread[];
  me: string;
  canPush: boolean;
  blockOrder: readonly string[];
  projectKey?: string;
  initialFilter: ThreadFilter;
  focusedThreadId?: string | null;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
  viewportHeight?: number;
}) {
  const [filter, setFilter] = useState<ThreadFilter>(opts.initialFilter);
  const [query, setQuery] = useState('');
  const searched = useMemo(
    () => opts.threads.filter((entry) => matchesThreadQuery(entry, query)),
    [opts.threads, query],
  );
  const view = useMemo(
    () => buildThreadView(searched, { filter, me: opts.me, blockOrder: opts.blockOrder }),
    [searched, filter, opts.me, opts.blockOrder],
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
    canDecideOn: decider(opts.threads, opts.me, opts.canPush),
    onDecide: opts.onDecide,
    scrollToThread: (threadId) => {
      const index = rowIndexOfThread(rows, threadId);
      if (index >= 0) v.scrollToIndex(index, { align: 'auto' });
    },
  });
  return {
    filter, setFilter, query, setQuery, view, rows, v, focus, ref,
    toggleGroup: collapse.toggleGroup,
  };
}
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
function PanelItem(props: {
  row: PanelRow;
  focused: boolean;
  me: string;
  canPush: boolean;
  onSelect?: (threadId: string, file?: string) => void;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
  onFocus: (threadId: string) => void;
  onToggle: (groupKey: string) => void;
}) {
  const { row, focused, me, canPush, onSelect, onDecide, onFocus, onToggle } = props;
  if (row.kind === 'header') return <GroupHeader row={row} onToggle={onToggle} />;
  if (row.thread === undefined) return null;
  const thread = row.thread;
  return (
    <div
      data-testid="thread-row"
      data-thread-id={thread.id}
      aria-current={focused ? 'true' : undefined}
      className="flex flex-col"
      onClick={() => onSelect?.(thread.id, thread.file)}
    >
      {focused ? (
        <ThreadCard thread={thread} viewer={me} canPush={canPush} onDecide={onDecide} />
      ) : (
        <CompactRow thread={thread} onFocus={onFocus} />
      )}
    </div>
  );
}
interface ListProps {
  model: ReturnType<typeof useReviewPanelModel>;
  me: string;
  canPush: boolean;
  onSelect?: (threadId: string, file?: string) => void;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
}
function PanelList({ model, me, canPush, onSelect, onDecide }: ListProps) {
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
    </div>
  );
}
export function ReviewPanel(props: ReviewPanelProps) {
  const { threads, me, canPush, blockOrder, projectKey, onDecide, viewportHeight } = props;
  const { focusedThreadId, onSelect, filter: initialFilter = 'open' } = props;
  const model = useReviewPanelModel({
    threads, me, canPush, blockOrder, projectKey, initialFilter, focusedThreadId, onDecide,
    viewportHeight,
  });
  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2" aria-label="Review threads">
      <ReviewPanelControls filter={model.filter} onFilterChange={model.setFilter}
        query={model.query} onQueryChange={model.setQuery} />
      <p data-testid="review-progress" className={PROGRESS}>
        {model.view.counts.open} of {model.view.counts.total} open</p>
      <PanelList model={model} me={me} canPush={canPush} onSelect={onSelect} onDecide={onDecide} />
    </section>
  );
}