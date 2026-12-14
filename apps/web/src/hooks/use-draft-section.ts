/** Header draft section: split action and workflow dialogs. */
import { Fragment, Suspense, createElement, lazy, useCallback, useEffect, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import type { ProjectRecord, WorkspaceAdapter } from '@opendraft/workspace';
import type { BffSession, Owner } from '../github/bff-client';
import { DraftAction, type DraftActionItem } from '../components/draft/DraftAction';
import { ReviewLinkDialog } from '../components/draft/ReviewLinkDialog';
import { SubmitPanel } from '../components/draft/SubmitPanel';
import { useSubmitPanel, type SubmitPanel as SubmitPanelState, type SubmitPanelMode } from './use-submit-panel';
import { PublishDialog, type PublishDialogDraft, type PublishDialogInput } from '../components/publish/PublishDialog';
import { PublishRepoForm, type PublishRepoInput } from '../components/publish/PublishRepoForm';
import { ConflictProvider } from '../conflicts/conflict-context';
import { EditPopover } from '../reader/EditPopover';
import type { PreflightResult } from '../publish/preflight';
import { reviewDraftStorageKey, type DraftStorage } from '../review/draft-store';
import { flushReviewDraft } from '../review/flush-review-draft';
import { LOCAL_HANDLE } from '../review/review-identity';
import type { DraftNameStatus } from '../suggest/branches';
import type { PublishRoundInput, PublishRoundResult } from '../suggest/publish-round';
import { DRAFT_NOTICE_TIMEOUT_MS, useDraft, type UseDraftDeps, type UseDraftResult } from './use-draft';
import { headerStatus, type HeaderStatus } from './draft-header-status';
import { useChangeTracker } from './use-change-tracker';
import { runAction } from './draft-section-actions';

type DialogMode = 'send' | 'update' | 'publish';
type Gate = 'sign-in' | 'install';
const h = createElement;
/** Conflict list chunk: mounts only while a merge is pending, so it stays off the editor route. */
const ConflictList = lazy(() =>
  import('../components/conflicts/ConflictList').then((m) => ({ default: m.ConflictList })),
);
export interface DraftSectionDeps extends UseDraftDeps {
  openFile?: (path: string) => void;
  runPreflight?: (workspace: WorkspaceAdapter | null) => Promise<PreflightResult>;
  checkName?: (name: string) => Promise<DraftNameStatus>;
  /** Publish a revision round; the browser builds the real deps when omitted. */
  runPublishRound?: (input: PublishRoundInput) => Promise<PublishRoundResult>;
  useChangeTracker?: typeof useChangeTracker; // injectable for tests
}
export interface UseDraftSectionInput {
  project: ProjectRecord | null; workspace: WorkspaceAdapter | null; session: BffSession | null;
  owners: readonly Owner[]; pendingReview?: number; deps: DraftSectionDeps;
  manuscriptDir?: string | null; reviewRoundCount?: number; upstreamAhead?: boolean;
  onUpdateFromMain?: () => unknown;
}
export interface DraftSection { action: ReactNode; status: HeaderStatus | null; dialogs: ReactNode; panel: ReactNode }
interface RoundState { result: PublishRoundResult | null; busy: boolean; pendingSaves: number }
interface SectionContext {
  project: ProjectRecord; workspace: WorkspaceAdapter | null; session: BffSession | null;
  owners: readonly Owner[]; draft: UseDraftResult; deps: DraftSectionDeps;
  startPreview: (mode: SubmitPanelMode) => void; openDialog: (mode: DialogMode) => void;
  openGate: (gate: Gate) => void; round: RoundState | null; roundIndex: number; manuscript: string | undefined;
  startRound: () => void; closeRound: () => void; reportCopy: (url: string) => void;
  reportFailure: (error: unknown) => void; onUpdateFromMain?: () => unknown;
}
interface DialogNodesProps {
  context: SectionContext; mode: DialogMode | null; gate: Gate | null; running: boolean;
  result: PreflightResult | null; closeDialog: () => void; closeGate: () => void;
}
const MODAL = 'fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-4 sm:items-center';
const PANEL = 'max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:max-w-lg sm:rounded-2xl';
const CANCEL = 'mt-2 min-h-11 rounded-md px-3 py-1 text-sm text-gray-600 hover:bg-gray-100';

const BROWSER_DRAFT_STORAGE: DraftStorage = {
  get: async (key) => (typeof window === 'undefined' ? null : window.localStorage.getItem(key)),
  set: async (key, value) => { if (typeof window !== 'undefined') window.localStorage.setItem(key, value); },
  delete: async (key) => { if (typeof window !== 'undefined') window.localStorage.removeItem(key); },
};
async function manuscriptDirs(workspace: WorkspaceAdapter): Promise<string[]> {
  const dirs = new Set<string>();
  for (const path of await workspace.listAll()) {
    const match = /^manuscripts\/([^/]+)\//.exec(path);
    if (match !== null) dirs.add(`manuscripts/${match[1]}`); }
  return [...dirs];
}

function withReviewFlush(project: ProjectRecord, workspace: WorkspaceAdapter | null, session: BffSession | null, deps: DraftSectionDeps): DraftSectionDeps {
  const flush = async (): Promise<void> => {
    if (project.source.kind !== 'github' || workspace === null) return;
    const login = session?.login ?? LOCAL_HANDLE;
    const base = project.source.syncedSha;
    for (const manuscriptDir of await manuscriptDirs(workspace)) {
      const key = reviewDraftStorageKey(project.id, manuscriptDir);
      await flushReviewDraft({ workspace, storage: BROWSER_DRAFT_STORAGE, key, manuscriptDir, login, base });
    }
  };
  return {
    ...deps,
    save: async (context) => (await flush(), deps.save(context)),
    send: async (context, input) => (await flush(), deps.send(context, input)),
    update: async (context, input) => (await flush(), deps.update(context, input)),
  };
}
function messageOf(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function manuscriptId(dir: string | null | undefined): string | undefined {
  if (!dir) return undefined;
  const parts = dir.replace(/\/+$/, '').split('/');
  return parts[0] === 'manuscripts' ? parts[1] : parts[parts.length - 1];
}

async function browserPublishRound(session: BffSession, input: PublishRoundInput): Promise<PublishRoundResult> {
  const [round, save, bff, tags] = await Promise.all([import('../suggest/publish-round'), import('../suggest/browser-deps'),
    import('../github/bff-review'), import('../reader/github-tags')]);
  return round.publishRound(input, { ...(await save.createSaveDeps(session)), storage: BROWSER_DRAFT_STORAGE,
    createTag: bff.createTag, listTagRefs: tags.listTagRefs });
}
/** Wrap a node in the conflict context of the active draft. */
function withConflicts(context: SectionContext, node: ReactNode): ReactNode {
  const { session, decisions, resolveHunk } = context.draft;
  return h(ConflictProvider, { session, decisions, resolveHunk, children: node });
}

function actionNode(context: SectionContext | null): ReactNode {
  if (context === null) return null;
  const { view, busy } = context.draft;
  const roundBusy = context.round?.busy === true;
  const items = roundBusy ? view.menu.map((entry) =>
    typeof entry !== 'string' && entry.id === 'copy-review-link' ? { ...entry, disabled: true } : entry) : view.menu;
  const onMenu = (item: DraftActionItem): void => runAction(context, typeof item === 'string' ? item : item.label);
  return h(DraftAction, {
    label: view.primary, items, busy: busy || roundBusy, kind: view.kind, disabled: view.primaryDisabled === true,
    onPrimary: () => runAction(context, view.primary), onMenu,
  });
}

function dialogDraft(project: ProjectRecord, session: BffSession | null): PublishDialogDraft {
  const source = project.source;
  if (source.kind !== 'github') return { owner: '', repo: '', login: session?.login ?? '', branch: '', pushed: false };
  return { owner: source.owner, repo: source.repo, login: session?.login ?? source.owner, branch: source.branch, pushed: source.pushed };
}
async function submitDialog(mode: 'send' | 'update', draft: UseDraftResult, input: PublishDialogInput): Promise<void> {
  if (mode === 'send') await draft.send({ name: input.draftName, note: input.note, title: input.change });
  else await draft.update({ message: input.note });
}
function sendDialog(context: SectionContext, mode: 'send' | 'update', close: () => void) {
  const { deps, workspace } = context;
  const runner = deps.runPreflight;
  return h(PublishDialog, { variant: mode, draft: dialogDraft(context.project, context.session),
    runPreflight: runner ? () => runner(workspace) : undefined, checkName: deps.checkName, onOpenFile: deps.openFile,
    onSubmit: (input: PublishDialogInput) => submitDialog(mode, context.draft, input), onClose: close });
}
function publishForm(context: SectionContext, props: Pick<DialogNodesProps, 'running' | 'result' | 'closeDialog'>) {
  const { running, result, closeDialog } = props;
  const publish = async (input: PublishRepoInput): Promise<void> => {
    await context.draft.publish({ owner: input.owner, repo: input.name, private: input.visibility === 'private' });
    closeDialog();
  };
  return h(PublishRepoForm, { projectName: context.project.name, owners: [...context.owners], returnTo: window.location.pathname,
    running, result, onOpenFile: context.deps.openFile ?? (() => undefined), onPublish: publish });
}
function publishDialog(context: SectionContext, props: Pick<DialogNodesProps, 'running' | 'result' | 'closeDialog'>) {
  const panel = h('div', { className: PANEL }, h('h2', { className: 'mb-3 text-base font-semibold text-gray-900' }, 'Publish to GitHub'),
    publishForm(context, props), h('button', { type: 'button', onClick: props.closeDialog, className: CANCEL }, 'Cancel'));
  return h('div', { role: 'dialog', 'aria-label': 'Publish to GitHub', className: MODAL }, panel);
}

function gatePopover(gate: Gate, context: SectionContext, close: () => void) {
  const source = context.project.source;
  const route = source.kind === 'github'
    ? { owner: source.upstream.owner, repo: source.upstream.repo } : { owner: '', repo: '' };
  return h(EditPopover, { variant: gate, route, onClose: close });
}
function copyReviewLink(event: ReactMouseEvent<HTMLDivElement>, context: SectionContext): void {
  if ((event.target as HTMLElement | null)?.closest('button')?.textContent !== 'Copy link') return;
  event.preventDefault(); event.stopPropagation();
  const url = event.currentTarget.querySelector('[data-testid="review-link-url"]')?.textContent ?? '';
  navigator.clipboard?.writeText(url).then(
    () => context.reportCopy(url), (error: unknown) => context.reportFailure(error));
}
function reviewLinkDialog(context: SectionContext): ReactNode {
  const { project, round } = context;
  if (project.source.kind !== 'github' || round === null) return null;
  const source = project.source;
  const result = round.result?.kind === 'round' ? round.result : null;
  return h('div', { key: 'review-link', onClickCapture: (event: ReactMouseEvent<HTMLDivElement>) => copyReviewLink(event, context) },
    h(ReviewLinkDialog, {
      origin: window.location.origin, owner: source.owner, repo: source.repo, manuscript: context.manuscript,
      round: context.roundIndex, tags: result?.tags ?? [], tag: result?.tag ?? null, sha: result?.sha,
      unchanged: result?.unchanged, pending: round.busy || round.pendingSaves > 0,
      pendingSaves: round.pendingSaves, onClose: context.closeRound,
    }));
}
function dialogNodes(props: DialogNodesProps): ReactNode {
  const { context, mode, gate, running, result, closeDialog, closeGate } = props;
  const source = context.project.source;
  const children: ReactNode[] = [];
  if (mode === 'publish') children.push(publishDialog(context, { running, result, closeDialog }));
  else if (mode !== null && source.kind === 'github') children.push(sendDialog(context, mode, closeDialog));
  const link = reviewLinkDialog(context);
  if (link !== null) children.push(link);
  if (gate !== null) children.push(gatePopover(gate, context, closeGate));
  return children.length === 0 ? null : h(Fragment, null, ...children);
}
function panelNode(context: SectionContext | null, panel: SubmitPanelState): ReactNode {
  const mode = panel.mode;
  if (context === null || mode === null || context.project.source.kind !== 'github') return null;
  const { deps, workspace } = context;
  const runner = deps.runPreflight;
  const onSubmit = async (input: PublishDialogInput): Promise<void> => {
    await submitDialog(mode, context.draft, input);
    panel.submitted();
  };
  return h(SubmitPanel, {
    mode, changedPaths: panel.changedPaths, checking: panel.checking, noChanges: panel.noChanges,
    onOpenFile: deps.openFile ?? (() => undefined), onCancel: panel.close,
    form: { draft: dialogDraft(context.project, context.session), runPreflight: runner ? () => runner(workspace) : undefined,
      checkName: deps.checkName, onOpenFile: deps.openFile, onSubmit },
  });
}
function useLocalPreflight(enabled: boolean, workspace: WorkspaceAdapter | null, runner: DraftSectionDeps['runPreflight']): {
  running: boolean; result: PreflightResult | null;
} {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PreflightResult | null>(null);
  const run = useCallback(async (): Promise<PreflightResult> => {
    if (runner) return runner(workspace);
    if (!workspace) return { ok: true, errors: [], warnings: [] };
    const { preflight } = await import('../publish/preflight');
    return preflight(workspace);
  }, [runner, workspace]);
  useEffect(() => {
    if (!enabled) { setRunning(false); setResult(null); return undefined; }
    let active = true; setRunning(true); setResult(null);
    run().then((next) => active && setResult(next)).catch((thrown: unknown) => {
      if (!active) return;
      const message = messageOf(thrown);
      setResult({ ok: false, errors: [{ level: 'error', location: 'preflight', path: 'preflight', message }], warnings: [] });
    }).finally(() => active && setRunning(false));
    return () => { active = false; };
  }, [enabled, run]);
  return { running, result };
}
interface RoundController { round: RoundState | null; notice: string | null; showNotice: (message: string) => void }
function useRoundController(input: {
  project: ProjectRecord | null; session: BffSession | null; manuscript: string | undefined;
  roundIndex: number; deps: DraftSectionDeps;
}): RoundController & { startRound: () => void; closeRound: () => void } {
  const { project, session, manuscript, roundIndex, deps } = input;
  const [round, setRound] = useState<RoundState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (notice === null) return undefined;
    const timer = setTimeout(() => setNotice(null), DRAFT_NOTICE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  const closeRound = useCallback(() => setRound(null), []);
  const startRound = useCallback((): void => {
    if (project === null || session === null) return;
    setRound({ result: null, busy: true, pendingSaves: 0 });
    const run = deps.runPublishRound ?? ((roundInput: PublishRoundInput) => browserPublishRound(session, roundInput));
    run({ projectId: project.id, manuscriptId: manuscript, roundIndex }).then(
      (result) => setRound((current) => current === null ? null : {
        result, busy: false, pendingSaves: result.kind === 'pending' ? result.pendingSaves : 0,
      }),
      (error: unknown) => { closeRound(); setNotice(`Could not copy review link: ${messageOf(error)}`); });
  }, [closeRound, deps.runPublishRound, manuscript, project, roundIndex, session]);
  return { round, notice, startRound, closeRound, showNotice: setNotice };
}
export function useDraftSection({
  project, workspace, session, owners, pendingReview = 0, deps, manuscriptDir, reviewRoundCount = 0, upstreamAhead, onUpdateFromMain,
}: UseDraftSectionInput): DraftSection {
  const draftDeps = project === null ? deps : withReviewFlush(project, workspace, session, deps);
  const tracker = (deps.useChangeTracker ?? useChangeTracker)({ project, workspace });
  const draft = useDraft(project, draftDeps, pendingReview, { changes: { sinceBase: tracker.sinceBase, sinceSync: tracker.sinceSync }, upstreamAhead });
  const [mode, setMode] = useState<DialogMode | null>(null);
  const [gate, setGate] = useState<Gate | null>(null);
  const manuscript = manuscriptId(manuscriptDir);
  const roundIndex = reviewRoundCount + 1;
  const { round, notice, startRound, closeRound, showNotice } = useRoundController({ project, session, manuscript, roundIndex, deps });
  const panel = useSubmitPanel({
    hasForkBase: project !== null && project.source.kind === 'github' && project.source.forkBase !== undefined,
    showingChanges: draft.showingChanges, showChanges: draft.showChanges,
    recheck: tracker.recheck, changedPaths: tracker.changedPaths,
  });
  const local = useLocalPreflight(mode === 'publish', workspace, deps.runPreflight);
  const closeDialog = useCallback(() => setMode(null), []);
  const closeGate = useCallback(() => setGate(null), []);
  const reportCopy = useCallback((url: string): void => { showNotice(`Copied review link: ${url}`); closeRound(); }, [closeRound, showNotice]);
  const reportFailure = useCallback((error: unknown): void => {
    showNotice(`Could not copy review link: ${messageOf(error)}`);
  }, [showNotice]);
  const context: SectionContext | null = project === null ? null : {
    project, workspace, session, owners, draft, deps, startPreview: panel.open, openDialog: setMode, openGate: setGate,
    round, roundIndex, manuscript, startRound, closeRound, reportCopy, reportFailure, onUpdateFromMain,
  };
  return {
    action: context === null ? null : withConflicts(context, actionNode(context)),
    status: context === null ? null : headerStatus({
      source: context.project.source, draftLabel: context.draft.view.chip, status: context.draft.status,
      error: context.draft.error, notice: notice ?? context.draft.notice,
    }),
    dialogs: context === null ? null : withConflicts(context, h(Fragment, null, h(Suspense, { fallback: null }, h(ConflictList)),
      dialogNodes({ context, mode, gate, running: local.running, result: local.result, closeDialog, closeGate }),
    )),
    panel: context === null ? null : withConflicts(context, panelNode(context, panel)),
  };
}
export default useDraftSection;
