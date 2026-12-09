import { lazy, Suspense, useEffect, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { BlockEditorSkeleton } from '../block-editor/BlockEditorSkeleton';
import { ReadOnlyContext } from '../block-editor/read-only-context';
import { useEditorCommands } from '../hooks/useEditorCommands';
import { useFocusScrollGuard } from '../hooks/useFocusScrollGuard';
import { useVirtualKeyboard } from '../hooks/useVirtualKeyboard';
import { ReaderMetadata } from '../reader/ReaderMetadata';
import type { DraftStorage } from '../review/draft-store';
import { enterReaderMode, useEditorMode } from '../review/editor-mode';
import type { EditorMode } from '../review/editor-mode';
import type { ReviewerSession } from '../review/author-avatar';
import { ReviewPanel } from '../review/ReviewPanel';
import type { ReviewSaveDeps } from '../review/save-review';
import { ReviewProvider, useReviewContext } from '../review/review-context';
import { ReviewSaveBar } from '../review/ReviewSaveBar';
import { SuggestingTag } from '../review/SuggestingTag';
import { countCurrentOpen } from '../review/thread-view';
import type { UseReviewResult } from '../review/use-review';
import '../review/review.css';
import type { EditorCommands } from '../editor-commands/types';
import { CommentStrip } from './CommentStrip';
import { EditorToolbars } from './EditorToolbars';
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
  /** Signed-in reviewer profile, or null for an anonymous viewer. */
  reviewReviewer?: ReviewerSession | null;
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
interface ReviewPanelIdentity {
  login: string;
  reviewer: ReviewerSession | null;
  canPush: boolean;
}
function reviewPanelOf(
  review: UseReviewResult,
  identity: ReviewPanelIdentity,
  projectKey: string,
): ReactNode {
  return (
    <ReviewPanel
      threads={review.threads}
      me={identity.login}
      reviewer={identity.reviewer}
      canPush={identity.canPush}
      blockOrder={[]}
      projectKey={projectKey}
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
  reviewer: ReviewerSession | null;
  canPush: boolean;
  saveBarEnabled: boolean;
  projectKey: string;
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
function ReviewSidebarHost({
  login, reviewer, canPush, saveBarEnabled, projectKey,
}: ReviewSidebarHostProps): ReactNode {
  const review = useReviewContext();
  const { showComments } = useEditorMode();
  if (!showComments && !review.readOnly) return null;
  return (
    <ReviewSidebar count={countCurrentOpen(review.threads)} projectKey={projectKey} reviewer={reviewer}>
      {reviewPanelOf(review, { login, reviewer, canPush }, projectKey)}
      {reviewSaveBarOf(review, login, canPush, saveBarEnabled)}
    </ReviewSidebar>
  );
}

function ManuscriptContent(props: ManuscriptContentProps): ReactNode {
  const { onReviewUnsavedChange } = props;
  const review = useReviewContext();
  useEffect(() => {
    onReviewUnsavedChange?.(review.unsavedCount);
  }, [onReviewUnsavedChange, review.unsavedCount]);
  return (
    <div className="flex min-h-full items-start gap-6">
      <ManuscriptBody {...props} />
    </div>
  );
}

interface ManuscriptToolbarsProps {
  readOnly: boolean;
  keyboardOpen: boolean;
  bottomOffset: number;
  commands: EditorCommands;
}

/**
 * Render the toolbar row for the editor or reader surface. Editors get the
 * formatting toolbar (or the keyboard bar while typing); readers get no
 * toolbar at all.
 *
 * @param props - Surface flags and the bound command set.
 * @returns The toolbar element, or null when no toolbar applies.
 */
function ManuscriptToolbars({
  readOnly,
  keyboardOpen,
  bottomOffset,
  commands,
}: ManuscriptToolbarsProps): ReactNode {
  if (readOnly) return null;
  return <EditorToolbars commands={commands} open={keyboardOpen} bottomOffset={bottomOffset} />;
}

/**
 * Keep a read-only surface in reading mode with comments visible.
 *
 * @param readOnly - Whether the surface is the read-only reader.
 * @param mode - The shared editor mode.
 * @param showComments - Whether inline review comments are visible.
 */
function useReaderSurface(readOnly: boolean, mode: EditorMode, showComments: boolean): void {
  // A reader never writes: keep it in reading mode with comments visible.
  useEffect(() => {
    if (readOnly && (mode !== 'reading' || !showComments)) enterReaderMode();
  }, [readOnly, mode, showComments]);
}

/** Wrap the reading column in the scrollport and its positioning context. */
function ManuscriptScroll({ innerRef, children }: {
  innerRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}): ReactNode {
  return (
    <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex' }}>
      <ScrollContainer innerRef={innerRef}>{children}</ScrollContainer>
    </div>
  );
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
    reviewLogin = '', reviewReviewer = null,
    reviewCanPush = false,
    reviewStorage = BROWSER_DRAFT_STORAGE,
    reviewScope = props.projectKey, reviewBase = '', reviewSaveDeps,
  } = props;
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const { mode, showComments } = useEditorMode();
  useFocusScrollGuard(scrollContainerRef);
  useReaderSurface(readOnly, mode, showComments);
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
      readOnly={readOnly}
      {...(reviewSaveDeps !== undefined ? { saveDeps: reviewSaveDeps } : {})}
    >
      <div
        className={mode === 'suggesting' ? 'manuscript-editor od-suggesting' : 'manuscript-editor'}
        data-testid="manuscript-view"
      >
        <ManuscriptToolbars {...{ readOnly, keyboardOpen, bottomOffset, commands }} />
        <ManuscriptScroll innerRef={scrollContainerRef}>
          <ManuscriptContent {...props} editorFocusRef={scrollContainerRef} />
        </ManuscriptScroll>
        <ReviewSidebarHost
          login={reviewLogin}
          reviewer={reviewReviewer}
          canPush={reviewCanPush}
          saveBarEnabled={(props.reviewSaveBar ?? true) && !readOnly}
          projectKey={props.projectKey}
        />
        <CommentStrip />
        <SuggestingTag />
      </div>
    </ReviewProvider>
  );
}
