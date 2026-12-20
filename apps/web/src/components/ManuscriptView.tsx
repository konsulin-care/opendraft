import { lazy, Suspense, useEffect, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { BlockEditorSkeleton } from '../block-editor/BlockEditorSkeleton';
import { ReadOnlyContext } from '../block-editor/read-only-context';
import { useEditorCommands } from '../hooks/useEditorCommands';
import { useFocusScrollGuard } from '../hooks/useFocusScrollGuard';
import { NARROW_QUERY, useMediaQuery } from '../hooks/use-media-query';
import { useVirtualKeyboard } from '../hooks/useVirtualKeyboard';
import { ReaderMetadata } from '../reader/ReaderMetadata';
import type { DraftStorage } from '../review/draft-store';
import { enterReaderMode, isSuggestionMode, useEditorMode } from '../review/editor-mode';
import type { EditorMode } from '../review/editor-mode';
import type { ReviewerSession } from '../review/author-avatar';
import { ReviewPanel } from '../review/ReviewPanel';
import type { ReviewSaveDeps } from '../review/save-review';
import { ReviewProvider, useReviewContext } from '../review/review-context';
import { openReviewSidebar, REVIEW_SIDEBAR_WIDTH, setReviewSidebarPresence, useReviewSidebar } from '../review/review-sidebar-store';
import { useSidebarLayout } from '../review/sidebar-layout';
import { ReviewSaveBar } from '../review/ReviewSaveBar';
import { SuggestingTag } from '../review/SuggestingTag';
import { TranscribeHost } from '../review/TranscribeHost';
import { countCurrentOpen } from '../review/thread-view';
import type { UseReviewResult } from '../review/use-review';
import '../review/review.css';
import type { EditorCommands } from '../editor-commands/types';
import { CommentStrip } from './CommentStrip';
import { EditorToolbars } from './EditorToolbars';
import { ReadingColumn } from './ReadingColumn';
import { ReviewSidebar } from './ReviewSidebar';
// React.lazy requires a default export; both components are named exports.
const BlockEditor = lazy(() => import('../block-editor/BlockEditor').then((m) => ({ default: m.BlockEditor })));
const MetadataPanel = lazy(() => import('./metadata-panel/MetadataPanel').then((m) => ({ default: m.MetadataPanel })));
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
  /** Called with the folded review round count whenever review state changes. */
  onReviewRoundCountChange?: (count: number) => void;
}
const browserStorage = (): Storage | undefined =>
  typeof window === 'undefined' ? undefined : window.localStorage;
const BROWSER_DRAFT_STORAGE: DraftStorage = {
  get: async (key) => browserStorage()?.getItem(key) ?? null, set: async (key, value) => void browserStorage()?.setItem(key, value), delete: async (key) => void browserStorage()?.removeItem(key),
};
interface ManuscriptContentProps extends ManuscriptViewProps {
  editorFocusRef: RefObject<HTMLDivElement | null>;
}
function ManuscriptBody({ workspace, dir, projectKey, readOnly = false, editorFocusRef }: ManuscriptContentProps): ReactNode {
  return (
    <ReadingColumn>
      {readOnly ? (
        <ReaderMetadata workspace={workspace} manuscriptRoot={dir} />
      ) : (
        <Suspense fallback={null}>
          <MetadataPanel workspace={workspace} manuscriptRoot={dir} projectKey={projectKey} editorFocusRef={editorFocusRef} />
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
function ScrollContainer({ innerRef, paddingRight, children }: {
  innerRef: RefObject<HTMLDivElement | null>;
  paddingRight?: string;
  children: ReactNode;
}): ReactNode {
  return (
    <div
      ref={innerRef}
      tabIndex={-1}
      style={{ flex: 1, minHeight: 0, overflow: 'auto', paddingRight }}
    >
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
  useEffect(() => {
    setReviewSidebarPresence(true);
    return () => setReviewSidebarPresence(false);
  }, []);
  if (!showComments && !review.readOnly) return null;
  return (
    <ReviewSidebar count={countCurrentOpen(review.threads)} projectKey={projectKey} reviewer={reviewer}>
      {reviewPanelOf(review, { login, reviewer, canPush }, projectKey)}
      {reviewSaveBarOf(review, login, canPush, saveBarEnabled)}
    </ReviewSidebar>
  );
}

function ManuscriptContent(props: ManuscriptContentProps): ReactNode {
  const { onReviewUnsavedChange, onReviewRoundCountChange } = props;
  const review = useReviewContext();
  useEffect(() => {
    onReviewUnsavedChange?.(review.unsavedCount);
  }, [onReviewUnsavedChange, review.unsavedCount]);
  useEffect(() => {
    onReviewRoundCountChange?.(review.rounds.length);
  }, [onReviewRoundCountChange, review.rounds.length]);
  return (
    <div className="flex min-h-full items-start gap-6">
      <ManuscriptBody {...props} />
    </div>
  );
}

/** Render the editor toolbar, or nothing on a read-only reader surface. */
function ManuscriptToolbars({ readOnly, keyboardOpen, bottomOffset, commands }: {
  readOnly: boolean; keyboardOpen: boolean; bottomOffset: number; commands: EditorCommands;
}): ReactNode {
  if (readOnly) return null;
  return <EditorToolbars commands={commands} open={keyboardOpen} bottomOffset={bottomOffset} />;
}

/** Keep a read-only surface in reading mode with comments visible. */
function useReaderSurface(readOnly: boolean, mode: EditorMode, showComments: boolean): void {
  // A reader never writes: keep it in reading mode with comments visible.
  useEffect(() => {
    if (readOnly && (mode !== 'reading' || !showComments)) enterReaderMode();
  }, [readOnly, mode, showComments]);
}

/**
 * Open the review sidebar once per manuscript on a wide viewport, so a manual
 * close is not undone by re-renders. A narrow viewport stays closed.
 */
function useReaderSidebar(readOnly: boolean, manuscriptKey: string): void {
  const narrow = useMediaQuery(NARROW_QUERY);
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!readOnly || narrow) return;
    if (openedFor.current === manuscriptKey) return;
    openedFor.current = manuscriptKey;
    openReviewSidebar();
  }, [readOnly, narrow, manuscriptKey]);
}

/** Wrap the reading column in the scrollport and its positioning context. */
function ManuscriptScroll({ innerRef, paddingRight, children }: {
  innerRef: RefObject<HTMLDivElement | null>;
  paddingRight?: string;
  children: ReactNode;
}): ReactNode {
  return (
    <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex' }}>
      <ScrollContainer innerRef={innerRef} paddingRight={paddingRight}>{children}</ScrollContainer>
    </div>
  );
}

/**
 * Wire the scrollport, editor mode, sidebar padding and toolbar tooling.
 *
 * @param readOnly - Whether the surface is read-only.
 * @param manuscriptKey - Project and directory key opening the reader sidebar.
 * @returns Refs, mode and tooling consumed by {@link ManuscriptView}.
 */
function useManuscriptViewState(readOnly: boolean, manuscriptKey: string) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const { mode, showComments } = useEditorMode();
  const sidebarOpen = useReviewSidebar().open;
  const layout = useSidebarLayout();
  const scrollPaddingRight = sidebarOpen && layout === 'push' ? REVIEW_SIDEBAR_WIDTH : undefined;
  useFocusScrollGuard(scrollContainerRef);
  useReaderSurface(readOnly, mode, showComments);
  useReaderSidebar(readOnly, manuscriptKey);
  const commands = useEditorCommands('wysiwyg', () => null);
  const { open: keyboardOpen, bottomOffset } = useVirtualKeyboard();
  return { scrollContainerRef, mode, scrollPaddingRight, commands, keyboardOpen, bottomOffset };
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
    workspace, dir, readOnly = false, reviewLogin = '', reviewReviewer = null,
    reviewCanPush = false, reviewStorage = BROWSER_DRAFT_STORAGE, reviewScope = props.projectKey, reviewBase = '', reviewSaveDeps,
  } = props;
  const state = useManuscriptViewState(readOnly, `${props.projectKey}:${dir}`);
  const { scrollContainerRef, mode, scrollPaddingRight, commands, keyboardOpen, bottomOffset } = state;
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
        className={isSuggestionMode(mode) ? 'manuscript-editor od-suggesting' : 'manuscript-editor'}
        data-testid="manuscript-view"
      >
        <ManuscriptToolbars {...{ readOnly, keyboardOpen, bottomOffset, commands }} />
        <ManuscriptScroll innerRef={scrollContainerRef} paddingRight={scrollPaddingRight}>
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
        <TranscribeHost />
      </div>
    </ReviewProvider>
  );
}
