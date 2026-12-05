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
import { ReviewPanel } from '../review/ReviewPanel';
import type { ReviewSaveDeps } from '../review/save-review';
import { ReviewProvider, useReviewContext } from '../review/review-context';
import { ReviewSaveBar } from '../review/ReviewSaveBar';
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
  /** Workspace holding the manuscript files. */
  workspace: WorkspaceAdapter;
  /** Manuscript directory, e.g. `manuscripts/<id>`. */
  dir: string;
  /** Project key scoping the persisted block-editor state. */
  projectKey: string;
  /** Render the reader view: no toolbars, read-only blocks and metadata. */
  readOnly?: boolean;
  /** GitHub login of the viewer; empty for anonymous readers. */
  reviewLogin?: string;
  /** Whether the viewer may decide on and save review threads. */
  reviewCanPush?: boolean;
  /** Draft storage for local review work; defaults to browser localStorage. */
  reviewStorage?: DraftStorage;
  /** Repository or project key scoping the review draft; defaults to `projectKey`. */
  reviewScope?: string;
  /** Base commit SHA for newly created review items. */
  reviewBase?: string;
  /** Delivery dependencies of the reader save; absent when saving is unavailable. */
  reviewSaveDeps?: ReviewSaveDeps;
  /** Render the reader save bar; the editor hides it because its header saves. */
  reviewSaveBar?: boolean;
  /** Called with the unsaved review count whenever staged work changes. */
  onReviewUnsavedChange?: (count: number) => void;
}

/** Local draft storage backed by `window.localStorage`. */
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

/** Props of {@link ManuscriptContent}. */
interface ManuscriptContentProps extends ManuscriptViewProps {
  /** Scroll container shared with the metadata panel's collapse driver. */
  editorFocusRef: RefObject<HTMLDivElement | null>;
}

/** The reading column: metadata panel above the block editor. */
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

/** Props of {@link ReviewDock}. */
interface ReviewDockProps {
  /** Whether the viewport uses the narrow-screen bottom sheet. */
  narrow: boolean;
  /** Whether the bottom sheet is open. */
  open: boolean;
  /** Toggle the bottom sheet. */
  onToggle: (open: boolean) => void;
  /** Thread list panel. */
  panel: ReactNode;
  /** Optional save bar, absent for anonymous readers. */
  saveBar: ReactNode;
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

/** Side review column on wide screens, bottom sheet on narrow ones. */
function ReviewDock({ narrow, open, onToggle, panel, saveBar }: ReviewDockProps): ReactNode {
  if (narrow) {
    return (
      <>
        <button
          type="button"
          data-testid="review-sheet-trigger"
          className="fixed bottom-4 right-4 z-20 rounded-full bg-black px-4 py-2 text-sm font-medium text-white shadow-lg"
          onClick={() => onToggle(true)}
        >
          Comments
        </button>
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
    <aside
      data-testid="review-sidebar"
      className="sticky top-0 hidden max-h-[calc(100dvh-4rem)] w-80 shrink-0 flex-col gap-3 overflow-y-auto py-4 lg:flex"
    >
      {panel}
      {saveBar}
    </aside>
  );
}

/** Side review column, narrow-screen sheet trigger and the manuscript body. */
function ManuscriptContent(props: ManuscriptContentProps): ReactNode {
  const {
    reviewLogin = '',
    reviewCanPush = false,
    reviewSaveBar = true,
    onReviewUnsavedChange,
  } = props;
  const review = useReviewContext();
  const narrow = useMediaQuery(NARROW_QUERY);
  const [sheetOpen, setSheetOpen] = useState(false);
  useEffect(() => {
    onReviewUnsavedChange?.(review.unsavedCount);
  }, [onReviewUnsavedChange, review.unsavedCount]);
  const panel = (
    <ReviewPanel
      threads={review.threads}
      me={reviewLogin}
      canPush={reviewCanPush}
      blockOrder={[]}
      onDecide={review.stageDecision}
    />
  );
  const saveBar = !reviewSaveBar ? null : (
    <ReviewSaveBar
      login={reviewLogin}
      unsavedCount={review.unsavedCount}
      canPush={reviewCanPush}
      saving={review.saving}
      onSave={() => review.save()}
    />
  );
  return (
    <div className="flex min-h-full items-start gap-6">
      <ManuscriptBody {...props} />
      <ReviewDock
        narrow={narrow}
        open={sheetOpen}
        onToggle={setSheetOpen}
        panel={panel}
        saveBar={saveBar}
      />
    </div>
  );
}

/**
 * Reading view for a manuscript directory: the editor toolbars whose
 * formatting commands dispatch to the focused block editor rendered as the
 * surface's first child — outside the one scroll container (the panel's
 * scroll-collapse driver) so scrolling never hides them — and one shared
 * ReadingColumn holding the metadata panel on top of the block list inside
 * that overflow-auto scrollport, so the title block and the blocks share
 * one display configuration, all guarded against focus-scroll jumps.
 *
 * In read-only mode the editor toolbars are omitted, the editable metadata
 * panel is replaced by the presentational reader metadata and the block
 * editor is wrapped in {@link ReadOnlyContext} so no add-block controls
 * render. Review threads live under the same provider as the content.
 *
 * @param props - See {@link ManuscriptViewProps}.
 * @returns The manuscript-view surface: toolbars first, then one scroll container.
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
