/**
 * Reader page: reads a GitHub repository, renders the shared header and body,
 * and owns the conversion dialog. All GitHub, git and session work is injected.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { InitDecisions, ProjectDiscovery } from '@opendraft/manuscript';
import { normalizeManuscriptId } from '@opendraft/manuscript';
import { ProjectRegistry } from '@opendraft/workspace';
import type { BffSession, RepoPermissions, SessionState } from '../github/bff-client';
import { createPullRequest, forkRepo, getRepoPermissions, getSession as fetchSession, getSessionState, logout as signOut } from '../github/bff-client';
import { listProposals, type Proposal } from '../github/bff-review';
import { loadDefaultBranchSessions, type DefaultBranchSessions } from '../review/main-sessions';
import { loadProposalContextAnyViewer, type ProposalContext } from '../review/public-proposal';
import { ReaderHeader } from './ReaderHeader';
import { ReaderProposalsProvider, useReaderProposals } from './ReaderDetailsPanel';
import { loadPublicSnapshot, resolveCommit } from './github-public';
import { cloneViaRelay, loadRepo as loadReaderRepo, type LoadedRepo, type OnLoadPhase } from './load-repo';
import { loadSnapshot, saveSnapshot } from './reader-cache';
import type { ReaderRoute } from './route';
import { ReaderContent, readerPath, useDiscovery, useEditIntentAutoStart, useReaderNavigation } from './ReaderContent';
import { useReaderState, type ReaderState } from './use-reader-state';
import { NARROW_QUERY, useMediaQuery } from '../hooks/use-media-query';
import { useHorizontalSwipe } from '../hooks/use-horizontal-swipe';
import { swipeAction } from '../hooks/swipe-gesture';
import { useVirtualKeyboard } from '../hooks/useVirtualKeyboard';
import { useReviewSidebar } from '../review/review-sidebar-store';
import { ConvertDialog } from './ConvertDialog';
import { convertRepository, type ConvertDeps, type ConvertInput, type ConvertResult } from './convert';
import { registerManuscripts, type RegisterManuscriptsInput } from './register';
import { ReaderAction } from './ReaderAction';
import type { EditIntent } from '../suggest/edit-intent';
import { useRepoAccess } from './use-repo-access';
import { useSuggestEdit, type SuggestEditController } from './use-suggest-edit';
import { PROTOCOL } from '../project/scaffold';
import { purgePrivateProjects } from '../suggest/purge';
import type { StartSuggestionInput, StartSuggestionResult } from '../suggest/start';
export interface ReaderPageDeps {
  loadRepo: (
    route: ReaderRoute,
    onPhase: OnLoadPhase,
    options: { fresh?: boolean },
  ) => Promise<LoadedRepo>;
  getSessionState: () => Promise<SessionState>;
  logout: () => Promise<void>;
  convert: (input: ConvertInput) => Promise<ConvertResult>;
  register: (ids: string[]) => Promise<ConvertResult>;
  getAccess?: (owner: string, repo: string) => Promise<RepoPermissions>;
  start?: (input: StartSuggestionInput) => Promise<StartSuggestionResult>;
  navigate?: (path: string) => void;
  listProposals?: (owner: string, repo: string) => Promise<Proposal[]>;
  loadProposalContext?: (owner: string, repo: string, number: number) => Promise<ProposalContext>;
  loadDefaultBranchSessions?: (owner: string, repo: string) => Promise<DefaultBranchSessions>;
}

type ReaderPageBaseDeps = Omit<ReaderPageDeps, 'register'>;
export interface ReaderPageProps {
  route: ReaderRoute;
  deps?: ReaderPageDeps;
  action?: ReactNode;
}
type GitModule = typeof import('@opendraft/git');
type GitFs = Parameters<GitModule['commitFilesOnBranch']>[0];
type GitRemoteOptions = ConstructorParameters<GitModule['RemoteGit']>[0];
async function browserConvertDeps(): Promise<ConvertDeps> {
  await import('../github/buffer-polyfill');
  const git = await import('@opendraft/git');
  const http = (await import('../../../../packages/git/node_modules/isomorphic-git/http/web/index.js')).default;
  return {
    getRepoPermissions: (owner, repo) => getRepoPermissions(owner, repo),
    forkRepo: (owner, repo) => forkRepo(owner, repo),
    createPullRequest: (owner, repo, pullRequest) => createPullRequest(owner, repo, pullRequest),
    cloneRepo: async (url) => {
      const remote = new git.RemoteGit({ http });
      await remote.clone(url);
      return { fs: remote.fs, dir: remote.dir };
    },
    relayUrl: (owner, repo) => git.relayUrl(window.location.origin, owner, repo),
    push: async (fs, dir, url, branch) => {
      const remote = new git.RemoteGit({ http, fs: fs as GitRemoteOptions['fs'], dir });
      await remote.push(url, branch);
    },
    protocol: PROTOCOL,
    commitFilesOnBranch: (fs, dir, opts) => git.commitFilesOnBranch(fs as GitFs, dir, opts),
    readWorkingFiles: (fs, dir) => git.readWorkingFiles(fs as GitFs, dir),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}
async function convertWithGit(input: ConvertInput): Promise<ConvertResult> {
  return convertRepository(input, await browserConvertDeps());
}
async function registerWithGit(input: RegisterManuscriptsInput): Promise<ConvertResult> {
  return registerManuscripts(input, await browserConvertDeps());
}
const defaultProposalContext = (owner: string, repo: string, number: number): Promise<ProposalContext> =>
  loadProposalContextAnyViewer(owner, repo, number);
const defaultBranchSessions = (owner: string, repo: string): Promise<DefaultBranchSessions> =>
  loadDefaultBranchSessions({ owner, repo });
const defaultDeps: ReaderPageBaseDeps = {
  loadRepo: (route, onPhase, options) => loadReaderRepo(route, {
    resolveCommit, loadPublicSnapshot, cache: { loadSnapshot, saveSnapshot },
    getSession: () => fetchSession(), cloneViaRelay,
  }, onPhase, options),
  getSessionState: () => getSessionState(),
  logout: async () => {
    await signOut();
    await purgePrivateProjects(new ProjectRegistry());
  },
  convert: convertWithGit,
  listProposals: (owner, repo) => listProposals(owner, repo),
  loadProposalContext: defaultProposalContext,
  loadDefaultBranchSessions: defaultBranchSessions,
};
function useReaderHandlers(
  route: ReaderRoute,
  deps: ReaderPageDeps | undefined,
  baseDeps: ReaderPageBaseDeps,
  session: BffSession | null,
): { handleConvert: (decisions: InitDecisions) => Promise<ConvertResult>; handleRegister: (ids: string[]) => Promise<ConvertResult> } {
  const handleConvert = async (decisions: InitDecisions): Promise<ConvertResult> => {
    if (session === null) throw new Error('Sign in to convert this repository.');
    return baseDeps.convert({ owner: route.owner, repo: route.repo, session, decisions });
  };
  const handleRegister = async (ids: string[]): Promise<ConvertResult> => {
    if (session === null) throw new Error('Sign in to register manuscripts.');
    if (deps !== undefined) return deps.register(ids);
    return registerWithGit({ owner: route.owner, repo: route.repo, session, ids });
  };
  return { handleConvert, handleRegister };
}
/** Props of the conversion dialog controller. */
interface ConvertActionState {
  open: boolean;
  intent: EditIntent | null;
  trigger: () => void;
  closeDialog: () => void;
  closeIntent: () => void;
}
function useConvertAction(
  route: ReaderRoute,
  session: BffSession | null,
  loginEnabled: boolean,
): ConvertActionState {
  const [open, setOpen] = useState(false);
  const [intent, setIntent] = useState<EditIntent | null>(null);
  useEffect(() => { setOpen(false); setIntent(null); }, [route.owner, route.repo]);
  const trigger = (): void => {
    if (!loginEnabled) setIntent({ kind: 'blocked', reason: 'login_disabled' });
    else if (session === null) setIntent({ kind: 'sign-in' });
    else { setIntent(null); setOpen(true); }
  };
  return { open, intent, trigger, closeDialog: () => setOpen(false), closeIntent: () => setIntent(null) };
}
function buildHeaderAction(props: {
  repo: LoadedRepo | null;
  action: ReactNode;
  access: RepoPermissions | null;
  suggest: SuggestEditController;
  convert: ConvertActionState;
  route: ReaderRoute;
  manuscriptId: string | undefined;
}): ReactNode {
  const { repo, action, access, suggest, convert, route, manuscriptId } = props;
  if (repo === null) return action;
  if (!repo.isOpenDraft) {
    return (
      <ReaderAction kind="non-compliant" access={access} status="idle" intent={convert.intent}
        error={null} route={route} manuscriptId={manuscriptId}
        onTrigger={() => undefined} onConvert={convert.trigger} onClose={convert.closeIntent} />
    );
  }
  return (
    <ReaderAction kind="opendraft" access={access} status={suggest.status}
      intent={suggest.intent} error={suggest.error} route={route}
      manuscriptId={manuscriptId} onTrigger={() => void suggest.trigger()}
      onConvert={() => undefined} onClose={suggest.reset} />
  );
}
/** Props shared by the reader page shell and its header/content split. */
interface ReaderLayoutProps {
  route: ReaderRoute;
  state: ReaderState;
  current: LoadedRepo['manuscripts'][number] | undefined;
  manuscripts: LoadedRepo['manuscripts'];
  navigateTo: (id: string | null) => void;
  headerAction: ReactNode;
  contentRoute: ReaderRoute;
  handlers: ReturnType<typeof useReaderHandlers>;
  discovery: ProjectDiscovery | null;
  discoveryError: unknown;
  canWrite: boolean;
  convert: ConvertActionState;
  proposals: readonly Proposal[] | null;
}
/** Render the page shell: header, content and optional conversion dialog. */
function ReaderLayout(props: ReaderLayoutProps) {
  const { route, state, current, manuscripts, navigateTo, headerAction } = props;
  const { contentRoute, handlers, discovery, discoveryError, canWrite, convert } = props;
  return (
    <ReaderProposalsProvider proposals={props.proposals}>
      <div className="relative flex h-dvh flex-col" data-testid="reader-shell">
      <ReaderHeader
        session={state.session}
        returnTo={readerPath(route)}
        onLogout={state.logout}
        loginEnabled={state.loginEnabled}
        title={current?.id ?? 'All manuscripts'}
        manuscripts={manuscripts.map((manuscript) => ({ id: manuscript.id, title: manuscript.id }))}
        selectedId={current?.id}
        onSelect={(id) => navigateTo(id)}
        onSelectAll={() => navigateTo(null)}
        action={headerAction}
        canWrite={canWrite}
      />
      <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4" data-testid="reader-main">
        <ReaderContent route={contentRoute} state={state} register={handlers.handleRegister}
          discovery={discovery} discoveryError={discoveryError} canWrite={canWrite} />
      </main>
      {convert.open && discovery !== null && state.repo?.isOpenDraft === false ? (
        <ConvertDialog discovery={discovery} defaultId={normalizeManuscriptId(route.repo)}
          convert={handlers.handleConvert} onClose={convert.closeDialog} />
      ) : null}
      </div>
    </ReaderProposalsProvider>
  );
}

/**
 * Wire narrow-viewport horizontal swipes to the reader's review sidebar.
 * The reader has no project drawer, so left swipes open the sidebar and right
 * swipes close it when it is open.
 *
 * @returns Nothing.
 */
function useReaderSwipe(): void {
  const review = useReviewSidebar();
  const narrow = useMediaQuery(NARROW_QUERY);
  const keyboardOpen = useVirtualKeyboard().open;
  useHorizontalSwipe({ enabled: narrow, keyboardOpen, onSwipe: (direction) => {
    const action = swipeAction({ direction, leftOpen: false, rightOpen: review.open });
    if (action === 'open-right') review.openReviewSidebar();
    else if (action === 'close-right') review.closeReviewSidebar();
  } });
}

/** Compose the reader page state, handlers and header action for a route. */
function useReaderPageModel(route: ReaderRoute, deps: ReaderPageDeps | undefined, action: ReactNode) {
  const baseDeps = deps ?? defaultDeps;
  const stateDeps = useMemo(() => ({
    loadRepo: baseDeps.loadRepo,
    getSessionState: baseDeps.getSessionState,
    logout: baseDeps.logout,
    loadProposalContext: baseDeps.loadProposalContext ?? defaultProposalContext,
    loadDefaultBranchSessions: baseDeps.loadDefaultBranchSessions ?? defaultBranchSessions,
  }), [baseDeps]);
  const state = useReaderState(route, stateDeps);
  const handlers = useReaderHandlers(route, deps, baseDeps, state.session);
  const manuscripts = state.repo?.manuscripts ?? [];
  const { current, contentRoute, navigateTo } = useReaderNavigation(route, manuscripts);
  const access = useRepoAccess({
    owner: route.owner, repo: route.repo, session: state.session,
    loginEnabled: state.loginEnabled, getAccess: baseDeps.getAccess,
  });
  const suggest = useSuggestEdit({
    route, session: state.session, loginEnabled: state.loginEnabled,
    getAccess: baseDeps.getAccess, start: baseDeps.start, navigate: baseDeps.navigate,
  });
  const convert = useConvertAction(route, state.session, state.loginEnabled);
  const proposals = useReaderProposals(
    route,
    state.session,
    state.repo?.isOpenDraft === true,
    baseDeps.listProposals ?? listProposals,
  );
  const { discovery, error: discoveryError } = useDiscovery(state.repo);
  useEditIntentAutoStart(state.repo?.isOpenDraft === true, state.session, suggest.trigger);
  const headerAction = buildHeaderAction({
    repo: state.repo, action, access: access.access, suggest, convert, route, manuscriptId: current?.id,
  });
  return {
    state, handlers, manuscripts, current, contentRoute, navigateTo, headerAction,
    discovery, discoveryError, canWrite: access.access?.push === true, convert, proposals,
  };
}

/** Render the reader page for a repository, with its main action in the header. */
export function ReaderPage({ route, deps, action }: ReaderPageProps) {
  useReaderSwipe();
  const model = useReaderPageModel(route, deps, action);
  return (
    <ReaderLayout route={route} state={model.state} current={model.current}
      manuscripts={model.manuscripts} navigateTo={model.navigateTo}
      headerAction={model.headerAction} contentRoute={model.contentRoute}
      handlers={model.handlers} discovery={model.discovery}
      discoveryError={model.discoveryError} canWrite={model.canWrite}
      convert={model.convert} proposals={model.proposals} />
  );
}

export default ReaderPage;
