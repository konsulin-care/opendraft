import { lazy, Suspense, useEffect } from 'react';
import type { ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';
import type { ProjectSource, WorkspaceAdapter } from '@opendraft/workspace';
import type { BffSession } from '../github/bff-client';
import type { ReviewerSession } from '../review/author-avatar';
import { useReviewIdentity } from '../hooks/use-review-identity';
import type { ReviewIdentity } from '../review/review-identity';
import type { DraftStorage } from '../review/draft-store';
import { createWorkspaceDraftStorage } from '../review/workspace-draft-storage';
import type { SaveStatus } from './AppHeader';
import { FolderNotice } from './FolderNotice';
import { ManuscriptOverview } from './ManuscriptOverview';
import { ManuscriptView } from './ManuscriptView';
import { EditorErrorBoundary } from './EditorErrorBoundary';
import { useConflictContext, useFileConflict } from '../conflicts/conflict-context';
import { MergeBar } from './conflicts/MergeBar';
import {
  loadConflictFileView,
  preloadConflictFileView,
} from './conflicts/preload-conflict-view';
import { folderView } from '../project/folder-view';

/** Source-only editor chunk, loaded on demand for file paths. */
const ManuscriptEditor = lazy(() =>
  import('./ManuscriptEditor').then((module) => ({ default: module.ManuscriptEditor })),
);

/** Merge-conflict view chunk, loaded on demand and prefetched when a merge appears. */
const ConflictFileView = lazy(() =>
  loadConflictFileView().then((module) => ({ default: module.ConflictFileView })),
);

/**
 * Conflict view behind its lazy boundary.
 *
 * @param props - Repository-relative path of the conflicted file.
 * @returns The merge pane, or a status spinner while its chunk loads.
 */
function LazyConflictFileView({ path }: { path: string }) {
  return (
    <Suspense fallback={<ConflictLoading />}>
      <ConflictFileView path={path} />
    </Suspense>
  );
}

/**
 * Status shown while the conflict view chunk loads. The view is prefetched as
 * soon as a merge is detected, so this only appears on a cold, slow network.
 *
 * @returns The loading status element.
 */
function ConflictLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      data-testid="conflict-loading"
      className="flex h-full items-center justify-center"
    >
      <LoaderCircle
        aria-hidden="true"
        className="h-6 w-6 animate-spin motion-reduce:animate-none"
      />
    </div>
  );
}

/** The manuscripts root folder opened by the folder notice's action. */
const MANUSCRIPTS_ROOT = 'manuscripts';

/** Props for {@link EditorArea}. */
export interface EditorAreaProps {
  /** Workspace of the active project. */
  workspace: WorkspaceAdapter;
  /** Repo-relative path of the active file or directory. */
  activePath: string;
  /** True when the active path is a directory (per the workspace listing). */
  isDir: boolean;
  /** Loaded content of the active file, or null while loading or stale. */
  file: { path: string; text: string } | null;
  /** Id of the active project, scoping the block-editor state. */
  projectId: string;
  /** Report save-status changes from the source editor. */
  onSaveStatusChange: (status: SaveStatus) => void;
  /** Whether the formatting toolbar preference is on. */
  formattingToolbar: boolean;
  /** Open a path (used by the folder notice's manuscripts action). */
  openFile: (path: string) => void;
  /** Source of the active project; local when omitted. */
  source?: ProjectSource;
  /** Signed-in session, or null for an anonymous viewer. */
  session?: BffSession | null;
  /** Called with the unsaved review count whenever staged work changes. */
  onReviewUnsavedChange?: (count: number) => void;
  /** Called with the folded review round count whenever review state changes. */
  onReviewRoundCountChange?: (count: number) => void;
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

/**
 * Map the signed-in session to the reviewer profile shown on review surfaces.
 *
 * The display name falls back to the login and the avatar is resolved from the
 * session's numeric user id by the review panel.
 *
 * @param session - Signed-in session, or null for an anonymous viewer.
 * @returns The reviewer profile, or null when anonymous.
 */
function reviewerOf(session: BffSession | null | undefined): ReviewerSession | null {
  if (session === null || session === undefined) return null;
  return { login: session.login, id: session.id, name: session.name ?? session.login };
}

/**
 * Pick the draft storage of a manuscript: the workspace for local projects
 * (never committed) and browser storage for GitHub projects.
 *
 * @param source - Active project source, or undefined.
 * @param workspace - Workspace of the active project.
 * @param dir - Manuscript directory owning the draft.
 * @returns Storage the review draft is persisted in.
 */
function draftStorageFor(
  source: ProjectSource | undefined,
  workspace: WorkspaceAdapter,
  dir: string,
): DraftStorage {
  return source?.kind === 'github'
    ? BROWSER_DRAFT_STORAGE
    : createWorkspaceDraftStorage(workspace, dir);
}

/**
 * Render the region body for the active path: directories route through
 * {@link folderView} — manuscript roots and their subfolders open the
 * block editor, the `manuscripts` root opens the overview, every other
 * folder shows the folder notice — and files open the source-only editor
 * while loaded.
 *
 * @param props - See {@link EditorAreaProps}.
 * @returns The body element, or null while a file is loading.
 */
function editorBody(
  {
    workspace, activePath, isDir, file, projectId,
    onSaveStatusChange, formattingToolbar, openFile, source,
    onReviewUnsavedChange, onReviewRoundCountChange,
  }: EditorAreaProps,
  identity: ReviewIdentity,
  reviewer: ReviewerSession | null,
  merging: boolean,
): ReactNode {
  if (isDir) {
    const view = folderView(activePath);
    if (view.kind === 'manuscript') {
      return (
        <ManuscriptView
          workspace={workspace}
          dir={view.root}
          projectKey={projectId}
          reviewLogin={identity.login}
          reviewReviewer={reviewer}
          reviewCanPush={identity.canPush}
          reviewBase={identity.base}
          reviewScope={projectId}
          reviewStorage={draftStorageFor(source, workspace, view.root)}
          reviewSaveBar={false}
          {...(onReviewUnsavedChange !== undefined ? { onReviewUnsavedChange } : {})}
          {...(onReviewRoundCountChange !== undefined ? { onReviewRoundCountChange } : {})}
        />
      );
    }
    if (view.kind === 'overview') {
      return <ManuscriptOverview workspace={workspace} openFile={openFile} />;
    }
    return <FolderNotice onGoToManuscripts={() => openFile(MANUSCRIPTS_ROOT)} />;
  }
  if (file === null) return null;
  if (merging) return <LazyConflictFileView path={file.path} />;
  return (
    <Suspense fallback={null}>
      <ManuscriptEditor
        workspace={workspace}
        defaultValue={file.text}
        path={file.path}
        onSaveStatusChange={onSaveStatusChange}
        formattingToolbar={formattingToolbar}
      />
    </Suspense>
  );
}

/**
 * Always-present editor region: directories route to the manuscript view
 * (block editor reading column), the manuscripts overview or the folder
 * notice, every file routes to the source-only editor. `file` is null
 * while loading or stale for the active path.
 *
 * @param props - See {@link EditorAreaProps}.
 * @returns The `<main>` region holding the routed body.
 */
export function EditorArea(props: EditorAreaProps) {
  const identity = useReviewIdentity({ source: props.source, session: props.session ?? null });
  const reviewer = reviewerOf(props.session);
  const { session } = useConflictContext();
  const merging = useFileConflict(props.activePath).file !== null;
  // Prefetch the conflict view as soon as a merge appears, so opening a
  // conflicted file renders the merge pane without a fallback frame.
  useEffect(() => {
    if (merging) void preloadConflictFileView();
  }, [merging]);
  return (
    <main style={{ flex: 1, overflow: 'hidden' }}>
      {session !== null && (
        <MergeBar activePath={props.activePath} openFile={props.openFile} />
      )}
      <EditorErrorBoundary resetKey={props.activePath}>
        {editorBody(props, identity, reviewer, merging)}
      </EditorErrorBoundary>
    </main>
  );
}
