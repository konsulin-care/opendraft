import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { BlockEditorSkeleton } from '../block-editor/BlockEditorSkeleton';
import { ReadOnlyContext } from '../block-editor/read-only-context';
import { useEditorCommands } from '../hooks/useEditorCommands';
import { useFocusScrollGuard } from '../hooks/useFocusScrollGuard';
import { NARROW_QUERY, useMediaQuery } from '../hooks/use-media-query';
import { ReaderMetadata } from '../reader/ReaderMetadata';
import type { DraftStorage } from '../review/draft-store';
import { useEditorMode } from '../review/editor-mode';
import { ReviewPanel } from '../review/ReviewPanel';
import type { ReviewSaveDeps } from '../review/save-review';
import { ReviewProvider, useReviewContext } from '../review/review-context';
import { ReviewSaveBar } from '../review/ReviewSaveBar';
import { ThreadPopover } from '../review/ThreadPopover';
import type { ViewThread } from '../review/thread-view';
import type { UseReviewResult } from '../review/use-review';
import '../review/review.css';
import { BottomSheet } from './BottomSheet';
import { EditorToolbars } from './EditorToolbars';
import { ReadingColumn } from './ReadingColumn';
// React.lazy requires a default export; both components are named exports.
const BlockEditor = lazy(() =>
  import('../block-editor/BlockEditor').then((m) => ({ default: m.BlockEditor })),
);
const MetadataPanel = lazy(() =>
  import('./metadata-panel/MetadataPanel').then((m) => ({ default: m.MetadataPanel })),
);
/** Props for {@link ManuscriptView}. */
export interface ManuscriptViewProps {
  workspace: WorkspaceAdapter;
  dir: string;
  projectKey: string;
  readOnly?: boolean;
  reviewLogin?: string;
  reviewCanPush?: boolean;
  reviewStorage?: DraftStorage;
  reviewScope?: string;
  reviewBase?: string;
  reviewSaveDeps?: ReviewSaveDeps;
  reviewSaveBar?: boolean;
  onReviewUnsavedChange?: (count: number) => void;
}
const BROWSER_DRAFT_STORAGE: DraftStorage = {
  async get(key) {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  },
  async set(key, value) {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
  },
  async delete(key) {
    if (typeof window !== 'undefined') window.localStorage.removeItem(key);
  },
};
interface ManuscriptContentProps extends ManuscriptViewProps {
  editorFocusRef: RefObject<HTMLDivElement | null>;
}
function ManuscriptBody({
  workspace,
  dir,
  projectKey,
  readOnly = false,
  editorFocusRef,
}: ManuscriptContentProps): ReactNode {
  return (
    <ReadingColumn>
      {readOnly ? (
        <ReaderMetadata workspace={workspace} manuscriptRoot={dir} />
      ) : (
        <Suspense fallback={null}>
          <MetadataPanel
            workspace={workspace}
            manuscriptRoot={dir}
            projectKey={projectKey}
            editorFocusRef={editorFocusRef}
          />
        </Suspense>
      )}
      <ReadOnlyContext.Provider value={readOnly}>
        <Suspense fallback={<BlockEditorSkeleton />}>
          <BlockEditor ws={workspace} dir={dir} projectKey={projectKey} />
        </Suspense>
      </ReadOnlyContext.Provider>
    </ReadingColumn>
  );
}
interface ReviewDockProps {
  narrow: boolean;
  open: boolean;
  onToggle: (open: boolean) => void;
  count: number;
  panel: ReactNode;
  saveBar: ReactNode;
}
const COMMENTS_CHIP =
  'rounded-full border border-gray-300 bg-white px-3 py-1 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-100';
function useFocusedThread(
  threads: readonly ViewThread[],
  showComments: boolean,
): { focused: ViewThread | undefined; clear: () => void } {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    if (!showComments) return undefined;
    const handleClick = (event: MouseEvent): void => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const mark = target.closest('.od-thread[data-thread-id]');
      const threadId = mark?.getAttribute('data-thread-id');
      if (threadId) setId(threadId);
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, [showComments]);
  const focused = showComments && id !== null ? threads.find((thread) => thread.id === id) : undefined;
  return { focused, clear: () => setId(null) };
}
function reviewPanelOf(review: UseReviewResult, login: string, canPush: boolean): ReactNode {
  return (
    <ReviewPanel
      threads={review.threads}
      me={login}
      canPush={canPush}
      blockOrder={[]}
      onDecide={review.stageDecision}
    />
  );
}
function reviewSaveBarOf(
  review: UseReviewResult,
  login: string,
  canPush: boolean,
  enabled: boolean,
): ReactNode {
  if (!enabled) return null;
  return (
    <ReviewSaveBar
      login={login}
      unsavedCount={review.unsavedCount}
      canPush={canPush}
      saving={review.saving}
      onSave={() => review.save()}
    />
  );
}
/** Shared scrollport guarding focus-scroll jumps. */
function ScrollContainer({
  innerRef,
  children,
}: {
  innerRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}): ReactNode {
  return (
    <div ref={innerRef} tabIndex={-1} style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
      {children}
    </div>
  );
}

function ReviewDock({ narrow, open, onToggle, count, panel, saveBar }: ReviewDockProps): ReactNode {
  const chip = (
    <button
      type="button"
      data-testid="comments-chip"
      aria-expanded={open}
      className={COMMENTS_CHIP}
      onClick={() => onToggle(!open)}
    >
      Comments ({count})
    </button>
  );
  if (narrow) {
    return (
      <>
        <div className="fixed bottom-4 right-4 z-20">{chip}</div>
        {open ? (
          <BottomSheet title="Review threads" onClose={() => onToggle(false)}>
            {panel}
            {saveBar}
          </BottomSheet>
        ) : null}
      </>
    );
  }
  return (
    <div className="sticky top-0 flex w-80 shrink-0 flex-col items-end gap-3 py-4">
      {chip}
      {open ? (
        <aside
          data-testid="review-sidebar"
          className="flex max-h-[calc(100dvh-4rem)] w-full flex-col gap-3 overflow-y-auto"
        >
          {panel}
          {saveBar}
        </aside>
      ) : null}
    </div>
  );
}

function ManuscriptContent(props: ManuscriptContentProps): ReactNode {
  const {
    reviewLogin = '',
    reviewCanPush = false,
    reviewSaveBar = true,
    onReviewUnsavedChange,
  } = props;
  const review = useReviewContext();
  const { showComments } = useEditorMode();
  const narrow = useMediaQuery(NARROW_QUERY);
  const [panelOpen, setPanelOpen] = useState(false);
  const { focused, clear } = useFocusedThread(review.threads, showComments);
  useEffect(() => {
    onReviewUnsavedChange?.(review.unsavedCount);
  }, [onReviewUnsavedChange, review.unsavedCount]);
  const panel = reviewPanelOf(review, reviewLogin, reviewCanPush);
  const saveBar = reviewSaveBarOf(review, reviewLogin, reviewCanPush, reviewSaveBar);
  return (
    <div className="flex min-h-full items-start gap-6">
      <ManuscriptBody {...props} />
      {showComments ? (
        <ReviewDock
          narrow={narrow}
          open={panelOpen}
          onToggle={setPanelOpen}
          count={review.threads.length}
          panel={panel}
          saveBar={saveBar}
        />
      ) : null}
      {focused !== undefined ? (
        <ThreadPopover
          thread={focused}
          viewer={reviewLogin}
          canPush={reviewCanPush}
          onDecide={review.stageDecision}
          onClose={clear}
        />
      ) : null}
    </div>
  );
}

/**
 * Reading view for one manuscript: toolbars, the block editor inside one
 * scroll container, and the review dock with its comments chip.
 *
 * @param props - See {@link ManuscriptViewProps}.
 * @returns The manuscript-view surface.
 */
export function ManuscriptView({
  workspace,
  dir,
  projectKey,
  readOnly = false,
  reviewLogin = '',
  reviewCanPush = false,
  reviewStorage = BROWSER_DRAFT_STORAGE,
  reviewScope = projectKey,
  reviewBase = '',
  reviewSaveDeps,
  reviewSaveBar = true,
  onReviewUnsavedChange,
}: ManuscriptViewProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  useFocusScrollGuard(scrollContainerRef);
  // Formatting commands target the most recently focused block editor.
  const commands = useEditorCommands('wysiwyg', () => null);
  return (
    <ReviewProvider
      workspace={workspace}
      manuscriptDir={dir}
      scope={reviewScope}
      login={reviewLogin}
      canPush={reviewCanPush}
      storage={reviewStorage}
      base={reviewBase}
      {...(reviewSaveDeps !== undefined ? { saveDeps: reviewSaveDeps } : {})}
    >
      <div className="manuscript-editor" data-testid="manuscript-view">
        {!readOnly && <EditorToolbars commands={commands} />}
        <ScrollContainer innerRef={scrollContainerRef}>
          <ManuscriptContent
            workspace={workspace}
            dir={dir}
            projectKey={projectKey}
            readOnly={readOnly}
            reviewLogin={reviewLogin}
            reviewCanPush={reviewCanPush}
            reviewSaveBar={reviewSaveBar}
            {...(onReviewUnsavedChange !== undefined ? { onReviewUnsavedChange } : {})}
            editorFocusRef={scrollContainerRef}
          />
        </ScrollContainer>
      </div>
    </ReviewProvider>
  );
}
