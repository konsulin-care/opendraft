import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { BlockEditorSkeleton } from '../block-editor/BlockEditorSkeleton';
import { ReadOnlyContext } from '../block-editor/read-only-context';
import { useEditorCommands } from '../hooks/useEditorCommands';
import { useFocusScrollGuard } from '../hooks/useFocusScrollGuard';
import { useVirtualKeyboard } from '../hooks/useVirtualKeyboard';
import { ReaderMetadata } from '../reader/ReaderMetadata';
import type { DraftStorage } from '../review/draft-store';
import { useEditorMode } from '../review/editor-mode';
import type { EditorMode } from '../review/editor-mode';
import { ReviewPanel } from '../review/ReviewPanel';
import type { ReviewSaveDeps } from '../review/save-review';
import { ReviewProvider, useReviewContext } from '../review/review-context';
import { ReviewSaveBar } from '../review/ReviewSaveBar';
import { SuggestingTag } from '../review/SuggestingTag';
import { ThreadPopover } from '../review/ThreadPopover';
import type { ViewThread } from '../review/thread-view';
import type { UseReviewResult } from '../review/use-review';
import '../review/review.css';
import type { EditorCommands } from '../editor-commands/types';
import { EditorToolbars } from './EditorToolbars';
import { KeyboardBar } from './KeyboardBar';
import { ReadingColumn } from './ReadingColumn';
import { ReviewSidebar } from './ReviewSidebar';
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

interface ReviewSidebarHostProps {
  login: string;
  canPush: boolean;
  saveBarEnabled: boolean;
}
/**
 * Mount the floating comments chip and the fixed review sidebar.
 *
 * Reads the review context itself so the sidebar can render as a sibling of
 * the scroll container instead of inside the reading column's flex row.
 *
 * @param props - Reviewer identity and whether the save bar is enabled.
 * @returns The sidebar surface, or null while comments are hidden.
 */
function ReviewSidebarHost({ login, canPush, saveBarEnabled }: ReviewSidebarHostProps): ReactNode {
  const review = useReviewContext();
  const { showComments } = useEditorMode();
  if (!showComments) return null;
  return (
    <ReviewSidebar count={review.threads.length}>
      {reviewPanelOf(review, login, canPush)}
      {reviewSaveBarOf(review, login, canPush, saveBarEnabled)}
    </ReviewSidebar>
  );
}

function ManuscriptContent(props: ManuscriptContentProps): ReactNode {
  const {
    reviewLogin = '',
    reviewCanPush = false,
    onReviewUnsavedChange,
  } = props;
  const review = useReviewContext();
  const { showComments } = useEditorMode();
  const { focused, clear } = useFocusedThread(review.threads, showComments);
  useEffect(() => {
    onReviewUnsavedChange?.(review.unsavedCount);
  }, [onReviewUnsavedChange, review.unsavedCount]);
  return (
    <div className="flex min-h-full items-start gap-6">
      <ManuscriptBody {...props} />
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

interface ManuscriptToolbarsProps {
  readOnly: boolean;
  mode: EditorMode;
  keyboardOpen: boolean;
  bottomOffset: number;
  commands: EditorCommands;
}

/**
 * Render the toolbar row for the editor or reader surface. Editors get the
 * formatting toolbar (or the keyboard bar while typing); readers get the
 * reader keyboard bar only in Suggesting mode while the keyboard is open.
 *
 * @param props - Surface flags and the bound command set.
 * @returns The toolbar element, or null when no toolbar applies.
 */
function ManuscriptToolbars({
  readOnly,
  mode,
  keyboardOpen,
  bottomOffset,
  commands,
}: ManuscriptToolbarsProps): ReactNode {
  if (!readOnly) {
    return <EditorToolbars commands={commands} open={keyboardOpen} bottomOffset={bottomOffset} />;
  }
  if (mode === 'suggesting' && keyboardOpen) {
    return (
      <KeyboardBar commands={commands} open bottomOffset={bottomOffset} surface="reader" />
    );
  }
  return null;
}

/**
 * Reading view for one manuscript: toolbars, the block editor inside one
 * scroll container, and the fixed review sidebar with its comments chip.
 *
 * @param props - See {@link ManuscriptViewProps}.
 * @returns The manuscript-view surface.
 */
export function ManuscriptView(props: ManuscriptViewProps) {
  const {
    workspace,
    dir,
    readOnly = false,
    reviewLogin = '',
    reviewCanPush = false,
    reviewStorage = BROWSER_DRAFT_STORAGE,
    reviewScope = props.projectKey,
    reviewBase = '',
    reviewSaveDeps,
  } = props;
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const { mode } = useEditorMode();
  useFocusScrollGuard(scrollContainerRef);
  // Formatting commands target the most recently focused block editor.
  const commands = useEditorCommands('wysiwyg', () => null);
  const { open: keyboardOpen, bottomOffset } = useVirtualKeyboard();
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
      <div
        className={mode === 'suggesting' ? 'manuscript-editor od-suggesting' : 'manuscript-editor'}
        data-testid="manuscript-view"
      >
        <ManuscriptToolbars {...{ readOnly, mode, keyboardOpen, bottomOffset, commands }} />
        <ScrollContainer innerRef={scrollContainerRef}>
          <ManuscriptContent {...props} editorFocusRef={scrollContainerRef} />
        </ScrollContainer>
        <ReviewSidebarHost
          login={reviewLogin}
          canPush={reviewCanPush}
          saveBarEnabled={props.reviewSaveBar ?? true}
        />
        <SuggestingTag />
      </div>
    </ReviewProvider>
  );
}
