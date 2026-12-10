import { ChevronRight } from 'lucide-react';
import type { ReviewDecision } from '@opendraft/review';

import { BulkActions } from './BulkActions';
import { useOptionalReviewContext } from './review-context';
import { ReviewPanelControls } from './ReviewPanelControls';
import { RoundBar } from './RoundBar';
import { ReviewFooter } from './ReviewFooter';
import { ThreadCard } from './ThreadCard';
import { AuthorAvatar, authorLabel } from './author-avatar';
import type { ReviewerSession } from './author-avatar';
import { summarizeThread } from './thread-summary';
import { threadStateStyle } from './thread-state-style';
import type { PanelRow } from './review-panel-rows';
import { useReviewPanelModel } from './use-review-panel-model';
import type { ThreadFilterSet } from './thread-filter';
import type { ViewThread } from './thread-view';

export interface ReviewPanelProps {
  threads: readonly ViewThread[];
  me: string;
  /** Signed-in reviewer, supplying the viewer's own display name and avatar. */
  reviewer?: ReviewerSession | null;
  canPush: boolean;
  blockOrder: readonly string[];
  projectKey?: string;
  filter?: ThreadFilterSet;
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
  'flex w-full items-start gap-2 rounded-md border border-gray-200 px-3 py-2 text-left';
const ROW_CONTENT = 'flex min-w-0 flex-1 flex-col gap-1';
const ROW_HEADER = 'flex min-w-0 items-center gap-2';
const ROW_AUTHOR = 'truncate text-sm font-medium';
const ROW_EXCERPT = 'truncate text-xs';
const PROGRESS = 'text-xs font-medium text-gray-600';
const ITEM_STYLE = { position: 'absolute', top: 0, left: 0, right: 0 } as const;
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
function CompactRow(props: {
  thread: ViewThread;
  reviewer: ReviewerSession | null;
  onFocus: (threadId: string) => void;
}) {
  const { thread, reviewer, onFocus } = props;
  const style = threadStateStyle(thread.state);
  const from = thread.from;
  return (
    <button
      type="button"
      data-testid="thread-compact"
      className={`${ROW} ${style.row} ${style.stripe}`}
      onClick={() => onFocus(thread.id)}
    >
      <span className={ROW_CONTENT}>
        <span className={ROW_HEADER}>
          {from !== undefined ? (
            <AuthorAvatar author={thread.author} session={reviewer} name={from} size={24} />
          ) : (
            <AuthorAvatar author={thread.author} session={reviewer} size={24} />
          )}
          <span data-testid="thread-author" className={`${ROW_AUTHOR} ${style.text}`}>
            {from ?? authorLabel(thread.author, reviewer)}
          </span>
        </span>
        <span data-testid="thread-excerpt" className={`${ROW_EXCERPT} ${style.excerpt}`}>
          {summarizeThread(thread)}
        </span>
      </span>
    </button>
  );
}
function PanelItem(props: {
  row: PanelRow;
  focused: boolean;
  me: string;
  reviewer: ReviewerSession | null;
  canPush: boolean;
  onSelect?: (threadId: string, file?: string) => void;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
  onFocus: (threadId: string) => void;
  onToggle: (groupKey: string) => void;
}) {
  const { row, focused, me, reviewer, canPush, onSelect, onDecide, onFocus, onToggle } = props;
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
        <ThreadCard thread={thread} viewer={me} canPush={canPush} reviewer={reviewer}
          onDecide={onDecide} />
      ) : (
        <CompactRow thread={thread} reviewer={reviewer} onFocus={onFocus} />
      )}
    </div>
  );
}
interface ListProps {
  model: ReturnType<typeof useReviewPanelModel>;
  me: string;
  reviewer: ReviewerSession | null;
  canPush: boolean;
  onSelect?: (threadId: string, file?: string) => void;
  onDecide?: (threadId: string, decision: ReviewDecision) => void;
}
function PanelList({ model, me, reviewer, canPush, onSelect, onDecide }: ListProps) {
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
                reviewer={reviewer}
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
  const { threads, me, reviewer = null, canPush, blockOrder, projectKey, onDecide, viewportHeight } = props;
  const { focusedThreadId, onSelect, filter: initialFilter } = props;
  const review = useOptionalReviewContext();
  const readOnly = review?.readOnly === true;
  const model = useReviewPanelModel({
    threads, me, canPush, blockOrder, projectKey, initialFilter, focusedThreadId,
    onDecide, readOnly, viewportHeight,
  });
  const shown = model.view.groups.flatMap((group) => group.threads);
  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2" aria-label="Review threads">
      {!readOnly && <RoundBar />}
      <ReviewPanelControls filter={model.filter} onFilterChange={model.setFilter}
        query={model.query} onQueryChange={model.setQuery} options={model.filterOptions} />
      <p data-testid="review-progress" className={PROGRESS}>
        {model.view.counts.open} of {model.view.counts.total} open</p>
      {!readOnly && review !== null && shown.length > 0 && (
        <BulkActions threads={shown} onDecide={review.stageDecision}
          viewer={me} canPush={canPush} />
      )}
      <PanelList model={model} me={me} reviewer={reviewer} canPush={canPush}
        onSelect={onSelect} onDecide={readOnly ? undefined : onDecide} />
      {!readOnly && <ReviewFooter />}
    </section>
  );
}