// @vitest-environment jsdom
// Draft section tests: split action, header status, send and publish dialogs.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { clearDiffBase, useEditorMode } from '../review/editor-mode';
import '@testing-library/jest-dom/vitest';
import type { ProjectRecord, WorkspaceAdapter } from '@opendraft/workspace';
import { MemoryWorkspace } from '@opendraft/workspace';
import { preflight } from '../publish/preflight';
import { createReviewDraftStore, reviewDraftStorageKey } from '../review/draft-store';
import type { DraftStorage } from '../review/draft-store';
import type { BffSession, Owner } from '../github/bff-client';
import type { SaveGitHubResult } from '../suggest/save';
import type { PublishRoundResult } from '../suggest/publish-round';
import type { SendSuggestionResult } from '../suggest/submit';
import type { DraftSectionDeps, UseDraftSectionInput } from './use-draft-section';
import { useDraftSection } from './use-draft-section';
vi.mock('../publish/preflight', () => ({ preflight: vi.fn() }));
const mockedPreflight = vi.mocked(preflight);
beforeEach(() => {
  mockedPreflight.mockReset(); mockedPreflight.mockResolvedValue({ ok: true, errors: [], warnings: [] });
  window.localStorage.clear(); clearDiffBase();
});
/** Open the submit panel via the primary action and return it. */
async function openPanel(label: string): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: label }));
  return screen.findByRole('complementary', { name: 'Submit changes' });
}
const SESSION: BffSession = { login: 'octocat', id: 42, name: 'Octo Cat', expiresAt: '2030-01-01T00:00:00Z' };
const OWNERS: Owner[] = [{ login: 'octocat', type: 'User', avatarUrl: 'https://example.test/a.png', allRepos: true }];
const DRAFT: ProjectRecord = {
  id: 'project-1', name: 'Draft', createdAt: 1, lastOpenedAt: 1,
  source: {
    kind: 'github', owner: 'octocat', repo: 'draft', branch: 'od-octocat/untitled-draft',
    upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
    private: false, pushed: false, syncedSha: 'sync-sha', digest: {}, pullNumber: null,
  },
};
const LOCAL: ProjectRecord = { id: 'project-2', name: 'Local paper', source: { kind: 'local' }, createdAt: 1, lastOpenedAt: 1 };
/** Build draft dependencies with inert defaults and spy hooks. */
function makeDeps(overrides: Partial<DraftSectionDeps> = {}): DraftSectionDeps {
  return {
    load: vi.fn(async () => ({ status: { state: 'draft' as const }, pendingSaves: 0 })), save: vi.fn(async (): Promise<SaveGitHubResult> => ({ kind: 'unchanged' })),
    send: vi.fn(async (): Promise<SendSuggestionResult> => ({ kind: 'closed', state: 'closed' })), update: vi.fn(async (): Promise<SaveGitHubResult> => ({ kind: 'unchanged' })),
    startNew: vi.fn(async () => ({ projectId: 'project-1' })), publish: vi.fn(async () => ({ repo: 'draft' })),
    checkName: vi.fn(async () => ({ kind: 'free' as const })), runPreflight: vi.fn(async () => ({ ok: true, errors: [], warnings: [] })),
    useChangeTracker: () => tracker(null), ...overrides,
  };
}
/** Build a fake change tracker state. */
const tracker = (sinceBase: boolean | null) => ({ sinceBase, sinceSync: sinceBase, changedPaths: [], recheck: async () => sinceBase });
/** Build hook input for a project. */
function makeInput(project: ProjectRecord, deps: DraftSectionDeps): UseDraftSectionInput {
  return { project, workspace: null, session: SESSION, owners: OWNERS, deps };
}
/** Render the hook output into the document. */
function Section(input: UseDraftSectionInput) {
  const section = useDraftSection(input);
  return (<div>{section.action}
    {section.status !== null ? <span data-testid="draft-label">{section.status.draftLabel}</span> : null}
    {section.status?.notice ? <span data-testid="draft-notice">{section.status.notice}</span> : null}
    {section.dialogs}{section.panel}</div>);
}
const localDeps = (): DraftSectionDeps =>
  makeDeps({ load: vi.fn(async () => ({ status: { state: 'local-only' as const }, pendingSaves: 0 })) });
const FLUSH_DIRS = ['manuscripts/paper', 'manuscripts/book'];
/** Create a promise with an externally callable resolve. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

describe('useDraftSection action and status', () => {
  it('labels the action for an unsent draft and exposes the draft status', async () => {
    render(<Section {...makeInput(DRAFT, makeDeps())} />);
    expect(screen.getByRole('button', { name: 'Submit' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Draft' })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('draft-label')).toHaveTextContent('Draft'));
  });
  it('shows the Send icon on the unsent draft action', () => {
    const { container } = render(<Section {...makeInput(DRAFT, makeDeps())} />); expect(container.querySelector('.lucide-send')).toBeInTheDocument();
  });
  it('labels the action for a local project with Publish to GitHub', () => {
    render(<Section {...makeInput(LOCAL, localDeps())} />); expect(screen.getByRole('button', { name: 'Publish to GitHub' })).toBeInTheDocument();
  });
  it('shows Update from main when upstream is ahead and nothing changed', async () => {
    render(<Section {...makeInput(DRAFT, makeDeps({ useChangeTracker: () => tracker(false) }))} upstreamAhead />);
    expect(await screen.findByRole('button', { name: 'Update from main' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument();
  });
  it('calls onUpdateFromMain once when the primary action is clicked', async () => {
    const onUpdateFromMain = vi.fn();
    render(<Section {...makeInput(DRAFT, makeDeps({ useChangeTracker: () => tracker(false) }))} upstreamAhead onUpdateFromMain={onUpdateFromMain} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Update from main' })); expect(onUpdateFromMain).toHaveBeenCalledTimes(1);
  });
  it('disables Submit when the tracker reports no changes since base', async () => {
    render(<Section {...makeInput(DRAFT, makeDeps({ useChangeTracker: () => tracker(false) }))} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Submit' })).toBeDisabled());
  });
  it('enables Submit when the tracker reports changes or unknown', async () => {
    for (const state of [true, null]) {
      const { unmount } = render(<Section {...makeInput(DRAFT, makeDeps({ useChangeTracker: () => tracker(state) }))} />);
      await waitFor(() => expect(screen.getByTestId('draft-label')).toHaveTextContent('Draft'));
      expect(screen.getByRole('button', { name: 'Submit' })).toBeEnabled(); unmount();
    }
  });
});
describe('useDraftSection local preflight', () => {
  it('calls the preflight module with the workspace when no runner is injected', async () => {
    const deps = makeDeps({ ...localDeps(), runPreflight: undefined });
    const workspace = {} as WorkspaceAdapter;
    mockedPreflight.mockResolvedValue({ ok: false, warnings: [],
      errors: [{ level: 'error', location: 'preflight', path: 'index.qmd', message: 'Broken cite' }] });
    render(<Section {...makeInput(LOCAL, deps)} workspace={workspace} />);
    fireEvent.click(screen.getByRole('button', { name: 'Publish to GitHub' }));
    expect(await screen.findByText('index.qmd — Broken cite')).toBeInTheDocument(); expect(mockedPreflight).toHaveBeenCalledWith(workspace);
  });
  it('uses an injected runner and never calls the preflight module', async () => {
    const deps = localDeps(); render(<Section {...makeInput(LOCAL, deps)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Publish to GitHub' }));
    await waitFor(() => expect(deps.runPreflight).toHaveBeenCalled()); expect(mockedPreflight).not.toHaveBeenCalled();
  });
  it('carries the draft error in the status when an action fails', async () => {
    const deps = makeDeps({ save: vi.fn(async () => { throw new Error('Could not save'); }) });
    render(<Section {...makeInput(DRAFT, deps)} />);
    await waitFor(() => expect(screen.getByTestId('draft-label')).toHaveTextContent('Draft')); saveToGitHub();
    await waitFor(() => expect(screen.getByTestId('draft-notice')).toHaveTextContent('Could not save'));
  });
  it('carries the regular notice in the status when there is no draft error', async () => {
    const deps = makeDeps({ save: vi.fn(async (): Promise<SaveGitHubResult> => ({ kind: 'saved' as const, sha: 'next-sha' })) });
    render(<Section {...makeInput(DRAFT, deps)} />);
    await waitFor(() => expect(screen.getByTestId('draft-label')).toHaveTextContent('Draft')); saveToGitHub();
    await waitFor(() => expect(screen.getByTestId('draft-notice')).toHaveTextContent('Saved to GitHub'));
  });
});
/** Dialog behavior for draft workflow actions. */
describe('useDraftSection dialogs', () => {
  it('opens the submit panel from the primary action of a draft', async () => {
    render(<Section {...makeInput(DRAFT, makeDeps())} />);
    const panel = await openPanel('Submit');
    expect(within(panel).getByText('What did you change?')).toBeInTheDocument();
    expect(screen.queryByTestId('submit-preview-bar')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Submit' })).not.toBeInTheDocument();
  });
  it('closes the panel and clears the diff base on Cancel', async () => {
    const source = DRAFT.source.kind === 'github' ? DRAFT.source : null;
    const project = { ...DRAFT, source: { ...source!, forkBase: 'fork-sha' } };
    const base = new Map([['manuscripts/p/blocks/intro.qmd', 'Base.']]);
    const deps = makeDeps({ readForkBase: vi.fn(async () => base) });
    const mode = renderHook(() => useEditorMode());
    render(<Section {...makeInput(project, deps)} />);
    const panel = await openPanel('Submit');
    await waitFor(() => expect(mode.result.current.diffBase).toEqual(base));
    fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(mode.result.current.diffBase).toBeNull());
    expect(screen.queryByRole('complementary', { name: 'Submit changes' })).not.toBeInTheDocument();
    expect(deps.send).not.toHaveBeenCalled();
  });
  it('opens the publish form from the primary action of a local project', async () => {
    render(<Section {...makeInput(LOCAL, localDeps())} />);
    fireEvent.click(screen.getByRole('button', { name: 'Publish to GitHub' }));
    expect(await screen.findByRole('dialog', { name: 'Publish to GitHub' })).toBeInTheDocument();
    expect(screen.getByText('Who can see it')).toBeInTheDocument();
  });
});
/** Build a pending conflict session with one hunk. */
function pendingSession() {
  const hunk = { id: 'hunk-1', path: 'manuscripts/paper/index.qmd', base: 'Base.', local: 'Mine.', remote: 'Theirs.' };
  return {
    kind: 'save' as const, baseSha: 'base-sha', localSha: 'local-sha', remoteSha: 'remote-sha', branch: 'od-octocat/untitled-draft',
    merge: { files: [{ path: hunk.path, segments: [{ kind: 'conflict' as const, hunk }] }], deleted: [] },
    authors: { [hunk.path]: [{ name: 'Ava', timestamp: '2026-01-01T00:00:00.000Z' }] }, createdAt: '2026-01-01T00:00:00.000Z',
  };
}
describe('useDraftSection conflicts', () => {
  it('exposes the pending merge session and its decisions on conflicts', async () => {
    const pending = pendingSession();
    const decisions = { 'hunk-1': { kind: 'local' as const } };
    const deps = makeDeps({ loadSession: vi.fn(async () => pending), loadDecisions: vi.fn(async () => decisions) });
    const { result } = renderHook(() => useDraftSection(makeInput(DRAFT, deps)));
    await waitFor(() => expect(result.current.conflicts.session).toEqual(pending));
    expect(result.current.conflicts.decisions).toEqual(decisions);
  });
  it('renders no conflict-list element while a conflict session is pending', async () => {
    const pending = pendingSession();
    render(<Section {...makeInput(DRAFT, makeDeps({ loadSession: vi.fn(async () => pending) }))} />);
    await waitFor(() => expect(screen.getByTestId('draft-label')).toHaveTextContent('Draft'));
    expect(screen.queryByRole('dialog', { name: 'Resolve conflicts' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('conflict-list')).not.toBeInTheDocument();
  });
});
/** Open Copy review link from the action menu. */
const copyLinkMenu = (): void => { fireEvent.click(screen.getByRole('button', { name: 'More actions' })); fireEvent.click(screen.getByRole('menuitem', { name: 'Copy review link' })); };
describe('useDraftSection review link', () => {
  const SHA = '1234567890abcdef1234567890abcdef12345678';
  it('publishes the active manuscript round and opens the review link dialog', async () => {
    const { promise, resolve } = deferred<PublishRoundResult>();
    const runPublishRound = vi.fn(() => promise);
    render(<Section {...makeInput(DRAFT, makeDeps({ runPublishRound }))} manuscriptDir="paper" reviewRoundCount={1} />);
    await waitFor(() => expect(screen.getByTestId('draft-label')).toHaveTextContent('Draft')); copyLinkMenu();
    expect(runPublishRound).toHaveBeenCalledWith({ projectId: 'project-1', manuscriptId: 'paper', roundIndex: 2 });
    expect(screen.getByRole('dialog', { name: 'Copy review link' })).toBeInTheDocument();
    expect(screen.getByTestId('review-link-pending')).toBeInTheDocument();
    resolve({ kind: 'round', sha: SHA, tag: 'v1.2.1', tags: [{ name: 'v1.2.1', sha: SHA }], unchanged: false });
    await waitFor(() => expect(screen.getByTestId('review-link-title')).toHaveTextContent('Round 2 revision'));
  });
  it('closes the dialog and reports the copied link in the header notice', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const runPublishRound = vi.fn(async (): Promise<PublishRoundResult> => ({ kind: 'round', sha: SHA, tag: 'v1.2.0', tags: [{ name: 'v1.2.0', sha: SHA }], unchanged: false }));
    render(<Section {...makeInput(DRAFT, makeDeps({ runPublishRound }))} manuscriptDir="paper" reviewRoundCount={0} />);
    await waitFor(() => expect(screen.getByTestId('draft-label')).toHaveTextContent('Draft')); copyLinkMenu();
    const dialog = await screen.findByRole('dialog', { name: 'Copy review link' });
    const copy = within(dialog).getByRole('button', { name: 'Copy link' });
    await waitFor(() => expect(copy).toBeEnabled()); fireEvent.click(copy);
    const url = `${window.location.origin}/octocat/draft/compare/HEAD...${SHA}?manuscript=paper`; await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Copy review link' })).not.toBeInTheDocument());
    expect(writeText).toHaveBeenCalledWith(url); expect(screen.getByTestId('draft-notice')).toHaveTextContent(`Copied review link: ${url}`);
  });
});
describe('useDraftSection send title', () => {
  it('submits name, title and note from the panel and closes it', async () => {
    const deps = makeDeps(); render(<Section {...makeInput(DRAFT, deps)} />);
    const panel = await openPanel('Submit');
    fireEvent.change(within(panel).getByLabelText('Draft name'), { target: { value: 'abstract-fix' } });
    fireEvent.change(within(panel).getByLabelText('What did you change?'), { target: { value: 'Fix the abstract' } });
    fireEvent.change(within(panel).getByLabelText('Anything reviewers should know? (optional)'), { target: { value: 'Short' } });
    const submit = within(panel).getByRole('button', { name: 'Submit for review' });
    await waitFor(() => expect(submit).toBeEnabled()); fireEvent.click(submit);
    await waitFor(() => expect(deps.send).toHaveBeenCalledWith(expect.anything(),
      expect.objectContaining({ name: 'abstract-fix', title: 'Fix the abstract', note: 'Short' })));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Submit changes' })).not.toBeInTheDocument());
  });
});
/** Browser storage matching the review draft storage of GitHub projects. */
const browserStorage: DraftStorage = { async get(key) { return window.localStorage.getItem(key); },
  async set(key, value) { window.localStorage.setItem(key, value); }, async delete(key) { window.localStorage.removeItem(key); } };
/** Seed one review draft per manuscript. */
async function seedDraft(dir: string): Promise<void> {
  const now = () => new Date('2026-11-27T10:15:00Z');
  const store = createReviewDraftStore(browserStorage, reviewDraftStorageKey('project-1', dir), { login: 'octocat', base: 'sync-sha', now });
  store.addItem({ file: 'blocks/_intro.qmd', start: 0, end: 1, exact: 'A', comment: `Note for ${dir}` });
  await store.flush();
}
/** Seed a review draft for every manuscript and return the workspace. */
async function seededWorkspace(dirs: string[]): Promise<MemoryWorkspace> {
  const workspace = new MemoryWorkspace(); for (const dir of dirs) { await workspace.writeFile(`${dir}/blocks/_intro.qmd`, 'A\n'); await seedDraft(dir); } return workspace;
}
/** Assert that every manuscript received a flushed session file. */
async function expectSessions(workspace: MemoryWorkspace, dirs: string[]): Promise<void> {
  const files = await workspace.listAll();
  for (const dir of dirs) expect(files.some((path) => path.startsWith(`${dir}/_review/`) && path.endsWith('.yml'))).toBe(true);
}
/** Click Save to GitHub from the draft action menu. */
function saveToGitHub(): void {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' })); fireEvent.click(screen.getByRole('menuitem', { name: 'Save to GitHub' }));
}
describe('useDraftSection review flush on save', () => {
  it('flushes every manuscript before Save to GitHub runs', async () => {
    const workspace = await seededWorkspace(FLUSH_DIRS); const deps = makeDeps({
      save: vi.fn(async () => (await expectSessions(workspace, FLUSH_DIRS), { kind: 'saved' as const, sha: 'next-sha' })) });
    render(<Section {...makeInput(DRAFT, deps)} workspace={workspace} />);
    await waitFor(() => expect(screen.getByTestId('draft-label')).toHaveTextContent('Draft')); saveToGitHub();
    await waitFor(() => expect(deps.save).toHaveBeenCalled());
    await expectSessions(workspace, FLUSH_DIRS);
  });
  it('flushes every manuscript before Submit sends the draft', async () => {
    const workspace = await seededWorkspace(FLUSH_DIRS); const deps = makeDeps({
      send: vi.fn(async () => (await expectSessions(workspace, FLUSH_DIRS), { kind: 'created' as const, number: 7, url: 'https://example.test/pull/7' })) });
    render(<Section {...makeInput(DRAFT, deps)} workspace={workspace} />);
    const dialog = await openPanel('Submit');
    fireEvent.change(within(dialog).getByLabelText('What did you change?'), { target: { value: 'Fix the abstract' } });
    const submit = within(dialog).getByRole('button', { name: 'Submit for review' });
    await waitFor(() => expect(submit).toBeEnabled()); fireEvent.click(submit);
    await waitFor(() => expect(deps.send).toHaveBeenCalled()); await expectSessions(workspace, FLUSH_DIRS);
  });
  it('flushes every manuscript before Send update saves the draft', async () => {
    const workspace = await seededWorkspace(FLUSH_DIRS); const deps = makeDeps({
      load: vi.fn(async () => ({ status: { state: 'open' as const }, pendingSaves: 0 })),
      update: vi.fn(async () => (await expectSessions(workspace, FLUSH_DIRS), { kind: 'saved' as const, sha: 'next-sha' })) });
    render(<Section {...makeInput(DRAFT, deps)} workspace={workspace} />);
    const dialog = await openPanel('Send update');
    const send = within(dialog).getByRole('button', { name: 'Send update' });
    await waitFor(() => expect(send).toBeEnabled()); fireEvent.click(send);
    await waitFor(() => expect(deps.update).toHaveBeenCalled()); await expectSessions(workspace, FLUSH_DIRS);
  });
});
