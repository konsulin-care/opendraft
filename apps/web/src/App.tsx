import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { ProjectRecord, ProjectSource, WorkspaceAdapter } from '@opendraft/workspace';
import type { BffSession, Owner } from './github/bff-client';
import { listOwners } from './github/bff-client';
import { AppHeader } from './components/AppHeader';
import type { SaveStatus } from './components/AppHeader';
import { EditorArea } from './components/EditorArea';
import { ConflictProvider } from './conflicts/conflict-context';
import { useDraftSection } from './hooks/use-draft-section';
import type { HeaderStatus } from './hooks/draft-header-status';
import { createDraftSectionDeps } from './suggest/draft-deps';
import { DraftFreshness, useDraftFreshness } from './suggest/freshness-deps';
import { ProjectDrawer, useDrawerState } from './components/project-drawer/ProjectDrawer';
import { ProjectSwitcher } from './components/project-drawer/ProjectSwitcher';
import { ProjectSidebar } from './components/project-drawer/ProjectSidebar';
import { useProjects, projectRegistry } from './hooks/useProjects';
import { useActiveFile } from './hooks/useActiveFile';
import { useSession } from './hooks/use-session';
import { useMediaQuery, NARROW_QUERY } from './hooks/use-media-query';
import { useHorizontalSwipe } from './hooks/use-horizontal-swipe';
import { swipeAction } from './hooks/swipe-gesture';
import { useVirtualKeyboard } from './hooks/useVirtualKeyboard';
import { useReviewSidebar } from './review/review-sidebar-store';
import { loadFile } from './persistence';
import { createOpenManuscriptRenamer } from './project/rename-manuscript';

/** Window event announcing a block mutation so the shell re-lists workspace files. */
const FILES_CHANGED_EVENT = 'opendraft:files-changed';

/** Extract the manuscript directory segment from a repo-relative path, or null. */
function manuscriptDirName(path: string): string | null {
  const [root, dir] = path.split('/');
  return root === 'manuscripts' && dir ? dir : null;
}

/** Resolve whether the active path is a directory and which file to render. */
function resolveContentPath(
  activePath: string | null,
  paths: string[],
): { isDir: boolean; contentPath: string | null } {
  const isDir = activePath !== null && paths.some((p) => p.startsWith(`${activePath}/`));
  const contentPath = activePath !== null && paths.length > 0 && !isDir ? activePath : null;
  return { isDir, contentPath };
}

/** Load the GitHub accounts the signed-in viewer can publish to. */
function useOwners(session: BffSession | null): Owner[] {
  const [owners, setOwners] = useState<Owner[]>([]);
  useEffect(() => {
    if (session === null) { setOwners([]); return; }
    void listOwners().then(setOwners, () => undefined);
  }, [session]);
  return owners;
}
function useActiveFileContent(
  workspace: WorkspaceAdapter | null,
  activePath: string | null,
): { path: string; text: string } | null {
  const [file, setFile] = useState<{ path: string; text: string } | null>(null);

  useEffect(() => {
    if (!workspace || !activePath) {
      setFile(null);
      return undefined;
    }
    let cancelled = false;
    setFile(null);
    loadFile(workspace, activePath).then(
      (text) => {
        if (!cancelled) setFile({ path: activePath, text });
      },
      (err: unknown) => console.error('active file load failed:', err),
    );
    return () => {
      cancelled = true;
    };
  }, [workspace, activePath]);

  return file;
}
function useWorkspacePaths(workspace: WorkspaceAdapter | null, active: ProjectRecord | null): string[] {
  const [paths, setPaths] = useState<string[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener(FILES_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(FILES_CHANGED_EVENT, refresh);
  }, []);

  useEffect(() => {
    if (!workspace) { setPaths([]); return undefined; }
    let cancelled = false;
    workspace.listAll().then(
      (list) => {
        if (!cancelled) setPaths(list);
      },
      (err: unknown) => console.error('workspace file listing failed:', err),
    );
    return () => { cancelled = true; };
  }, [workspace, active, version]);

  return paths;
}

/**
 * Wire narrow-viewport horizontal swipes to the project drawer and review sidebar.
 *
 * @param drawer - Drawer state and its open/close handlers.
 * @param review - Review-sidebar state and its open/close handlers.
 * @returns Nothing.
 */
function useSwipeNavigation(
  drawer: ReturnType<typeof useDrawerState>,
  review: ReturnType<typeof useReviewSidebar>,
): void {
  const narrow = useMediaQuery(NARROW_QUERY);
  const { open: keyboardOpen } = useVirtualKeyboard();
  useHorizontalSwipe({
    enabled: narrow,
    keyboardOpen,
    onSwipe: (direction) => {
      const action = swipeAction({ direction, leftOpen: drawer.open, rightOpen: review.open });
      if (action === 'open-left' && !drawer.open) drawer.toggle();
      else if (action === 'close-left') drawer.close();
      else if (action === 'open-right') review.openReviewSidebar();
      else review.closeReviewSidebar();
    },
  });
}

/** Props for {@link HeaderSection}. */
interface HeaderSectionProps {
  active: ProjectRecord | null;
  source?: ProjectSource;
  dirName: string | null;
  workspace: WorkspaceAdapter;
  openFile: (path: string) => Promise<void>;
  activePath: string;
  switchTo: (id: string) => Promise<void>;
  saveStatus: SaveStatus;
  status: HeaderStatus | null;
  session: BffSession | null;
  loginEnabled: boolean;
  onLogout: () => void;
  returnTo: string;
  action?: ReactNode;
  drawer: ReturnType<typeof useDrawerState>;
}

function HeaderSection({
  active, source, dirName, workspace, openFile, activePath, switchTo,
  saveStatus, status, session, loginEnabled, onLogout, returnTo, action, drawer,
}: HeaderSectionProps) {
  return (
    <AppHeader
      source={source} manuscriptDir={dirName ?? undefined}
      manuscriptName={dirName !== null ? active?.manuscriptNames?.[dirName] : undefined}
      onRenameManuscript={createOpenManuscriptRenamer(active, dirName, { workspace, registry: projectRegistry, openFile, activePath, refresh: () => { if (active) switchTo(active.id); } })}
      saveStatus={saveStatus}
      status={status ?? undefined}
      action={action}
      session={session} loginEnabled={loginEnabled} onLogout={onLogout} returnTo={returnTo}
      sidebarOpen={drawer.open} onToggleSidebar={drawer.toggle} toggleButtonRef={drawer.toggleRef}
    />
  );
}

/** Props for the overlay project drawer section. */
interface DrawerSectionProps {
  projects: ReturnType<typeof useProjects>['projects'];
  active: ReturnType<typeof useProjects>['active'];
  switchTo: (id: string) => void;
  create: (name: string, manuscriptId: string) => void;
  rename: (id: string, name: string) => Promise<void>;
  remove: (id: string) => void;
  drawer: ReturnType<typeof useDrawerState>;
  workspace: WorkspaceAdapter;
  paths: string[];
  activePath: string | null;
  onOpen: (path: string) => void;
}

function DrawerSection({
  projects,
  active,
  switchTo,
  create,
  rename,
  remove,
  drawer,
  workspace,
  paths,
  activePath,
  onOpen,
}: DrawerSectionProps) {
  return (
    <ProjectDrawer
      open={drawer.open}
      onClose={drawer.close}
      toggleRef={drawer.toggleRef}
      title={active?.name}
      onRenameProject={active ? (name) => rename(active.id, name) : undefined}
      header={
        <ProjectSwitcher
          projects={projects}
          active={active}
          switchTo={switchTo}
          create={create}
          onDeleteProject={remove}
        />
      }
    >
      <ProjectSidebar
        paths={paths}
        workspace={workspace}
        activePath={activePath}
        active={active}
        onOpen={onOpen}
      />
    </ProjectDrawer>
  );
}

/**
 * Reload the active project source after a draft action changed it.
 *
 * @param reload - useProjects reload that refreshes the visible project state.
 * @param projectId - Active project id, or null when no project is open.
 * @returns The freshly stored project record, or null.
 */
async function reloadDraftSource(
  reload: () => Promise<void>,
  projectId: string | null,
): Promise<ProjectRecord | null> {
  await reload();
  return projectId === null ? null : (await projectRegistry.get(projectId)) ?? null;
}

export function App() {
  const { workspace, projects, active, loading, error, switchTo, create, rename, remove, reload } = useProjects();
  const { activePath, openFile } = useActiveFile(workspace, active?.id ?? null);
  const paths = useWorkspacePaths(workspace, active);
  const { session, loginEnabled, logout } = useSession(); const owners = useOwners(session);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [pendingReview, setPendingReview] = useState(0); const [reviewRoundCount, setReviewRoundCount] = useState(0);
  const { isDir, contentPath } = resolveContentPath(activePath, paths); const file = useActiveFileContent(workspace, contentPath);
  const drawer = useDrawerState(); const review = useReviewSidebar(); useSwipeNavigation(drawer, review);
  const dirName = activePath === null ? null : manuscriptDirName(activePath); const freshnessState = useDraftFreshness(active, session);
  const draft = useDraftSection({
    project: active, workspace, session, owners, pendingReview, reviewRoundCount,
    upstreamAhead: freshnessState.freshness?.state === 'behind', onUpdateFromMain: freshnessState.update,
    manuscriptDir: dirName,
    deps: createDraftSectionDeps(session, { onSourceChanged: () => reloadDraftSource(reload, active?.id ?? null) }),
  });
  if (loading) return <div>Loading workspace...</div>;
  if (error) return <div>Error: {error.message}</div>;
  if (!workspace || !activePath) return <div>Empty workspace</div>;

  return (
    <div className="relative flex h-dvh flex-col">
      <HeaderSection
        active={active} source={active?.source} dirName={dirName}
        workspace={workspace} openFile={openFile} activePath={activePath}
        switchTo={switchTo} saveStatus={saveStatus} status={draft.status}
        session={session} loginEnabled={loginEnabled} onLogout={logout}
        returnTo={`${window.location.pathname}${window.location.search}`} action={draft.action} drawer={drawer}
      />
      <DraftFreshness project={active} state={freshnessState} />
      <ConflictProvider {...draft.conflicts}>
        <EditorArea
          workspace={workspace} activePath={activePath} isDir={isDir}
          file={file !== null && file.path === contentPath ? file : null}
          projectId={active?.id ?? ''} onSaveStatusChange={setSaveStatus}
          formattingToolbar openFile={openFile} source={active?.source} session={session}
          onReviewUnsavedChange={setPendingReview} onReviewRoundCountChange={setReviewRoundCount}
        />
      </ConflictProvider>
      <DrawerSection
        projects={projects} active={active} switchTo={switchTo}
        create={create} rename={rename} remove={remove} drawer={drawer}
        workspace={workspace} paths={paths} activePath={activePath} onOpen={openFile}
      />
      {draft.panel}{draft.dialogs}
    </div>
  );
}

export default App;
