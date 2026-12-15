// @vitest-environment jsdom
/** ReaderPage tests: manuscript view, banners, review proposals and load errors. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryWorkspace, readOnlyWorkspace } from '@opendraft/workspace';
import { stringify } from 'yaml';
import { PROTOCOL } from '../project/scaffold';
import type { BffSession, RepoPermissions } from '../github/bff-client';
import { listProposals } from '../github/bff-review';
import type { Proposal } from '../github/bff-review';
import { RateLimitedError, NotFoundError } from './github-public';
import { clearDiffBase, useEditorMode } from '../review/editor-mode';
import type { LoadedRepo, LoadPhase } from './load-repo';
import { parseManuscripts } from './load-repo';
import type { ReaderPageDeps } from './ReaderPage';
import { ReaderPage } from './ReaderPage';
import type { ReaderRoute } from './route';
/** Captured props of the mocked manuscript view, for workspace inspections. */
const captured = vi.hoisted(() => ({ view: null as unknown }));
vi.mock('../components/ManuscriptView', () => ({
  ManuscriptView: (props: Record<string, unknown>) => {
    captured.view = props;
    return (
      <div data-testid="manuscript-view" data-dir={props.dir as string}
        data-project-key={props.projectKey as string} data-readonly={String(props.readOnly)}
        data-review-base={(props.reviewBase as string) ?? ''} />
    );
  },
}));
vi.mock('../github/bff-review', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../github/bff-review')>();
  return { ...actual, listProposals: vi.fn() };
});
const ROUTE: ReaderRoute = { owner: 'konsulin-care', repo: 'citizen-science' };
const SESSION: BffSession = { login: 'octocat', id: 1, name: 'The Octocat', expiresAt: '2030-01-01T00:00:00Z' };
const PUSH_INSTALLED: RepoPermissions = { push: true, installed: true, defaultBranch: 'main' };
const HEAD_SHA = 'b'.repeat(40);
const BASE_SHA = 'e'.repeat(40);
const PROPOSAL: Proposal = { number: 7, title: 'Review session for intro', author: 'ada',
  headRef: 'od-ada/review-20260101-120000', headLabel: 'ada:od-ada/review-20260101-120000',
  headSha: HEAD_SHA, url: 'https://github.example/konsulin-care/citizen-science/pull/7' };
/** Build a loaded repository fixture from an opendraft.yml manuscript list. */
async function makeRepo(manuscripts: { id: string; path: string }[], unlisted: string[] = []): Promise<LoadedRepo> {
  const workspace = new MemoryWorkspace();
  if (manuscripts.length > 0) {
    const yml = stringify({ protocol: PROTOCOL, manuscripts });
    await workspace.writeFile('opendraft.yml', yml);
    for (const entry of manuscripts) await workspace.writeFile(`${entry.path}/article.qmd`, `# ${entry.id}\n`);
    for (const id of unlisted) await workspace.writeFile(`manuscripts/${id}/article.qmd`, `# ${id}\n`);
    return { sha: 'sha1', workspace: readOnlyWorkspace(workspace), isOpenDraft: true, manuscripts: parseManuscripts(yml) };
  }
  await workspace.writeFile('README.md', '# Plain repository\n');
  return { sha: 'sha1', workspace: readOnlyWorkspace(workspace), isOpenDraft: false, manuscripts: [] };
}
/** Build the merge-base snapshot fixture with one manuscript block. */
async function makeBaseRepo(sha: string): Promise<LoadedRepo> {
  const workspace = new MemoryWorkspace();
  const yml = stringify({ protocol: PROTOCOL, manuscripts: [{ id: 'demo', path: 'manuscripts/demo' }] });
  await workspace.writeFile('opendraft.yml', yml);
  await workspace.writeFile('manuscripts/demo/blocks/intro.qmd', '# Introduction\nBase text.\n');
  return { sha, workspace: readOnlyWorkspace(workspace), isOpenDraft: true, manuscripts: parseManuscripts(yml) };
}
/** Build a plain (non-OpenDraft) repository fixture with extra files. */
async function makePlainRepo(files: Record<string, string> = {}): Promise<LoadedRepo> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile('README.md', '# Plain repository\n');
  for (const [path, content] of Object.entries(files)) await workspace.writeFile(path, content);
  return { sha: 'sha1', workspace: readOnlyWorkspace(workspace), isOpenDraft: false, manuscripts: [] };
}
/** Wrap a workspace so its recursive listing never resolves, stalling discovery. */
function stalledWorkspace(workspace: LoadedRepo['workspace']): LoadedRepo['workspace'] {
  return new Proxy(workspace, {
    get(target, property, receiver) {
      if (property === 'listAll') return () => new Promise<string[]>(() => undefined);
      const value = Reflect.get(target, property, receiver) as unknown; return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
/** Build reader dependencies with inert defaults and spy hooks. */
function makeDeps(overrides: Partial<ReaderPageDeps> = {}): ReaderPageDeps {
  const pr = async () => ({ kind: 'pr' as const, url: 'https://example.test/pr/1' });
  return { loadRepo: vi.fn<ReaderPageDeps['loadRepo']>(() => makeRepo([{ id: 'demo', path: 'manuscripts/demo' }])),
    getSessionState: vi.fn(async () => ({ session: null, loginEnabled: true })), logout: vi.fn(async () => undefined),
    convert: vi.fn(pr), register: vi.fn(pr), ...overrides };
}
const TWO = [{ id: 'first', path: 'manuscripts/first' }, { id: 'second', path: 'manuscripts/second' }];
/** Open the compact header panel through its title trigger. */
function openPanel(id = /demo/): void {
  const compact = screen.getByTestId('header-compact-title'); fireEvent.click(within(compact).getByRole('button', { name: id }));
}
describe('ReaderPage OpenDraft repository', () => {
  it('shows the manuscript index and All manuscripts title for several manuscripts', async () => {
    const deps = makeDeps({ loadRepo: vi.fn(async () => makeRepo(TWO)) });
    render(<ReaderPage route={ROUTE} deps={deps} />);
    expect(await screen.findByTestId('manuscript-index')).toBeInTheDocument();
    expect(screen.queryByTestId('manuscript-view')).toBeNull();
    const header = screen.getByTestId('header-shell'); expect(within(header).getByTestId('header-wide-title')).toHaveTextContent('All manuscripts');
    expect(within(header).getByRole('link', { name: /konsulin-care\/citizen-science/ })).toHaveAttribute('href', 'https://github.com/konsulin-care/citizen-science');
    expect(within(header).getByTestId('manuscript-switcher')).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(within(screen.getByRole('main')).queryByText('Edit')).toBeNull();
    const suggest = within(header).getByRole('button', { name: 'Edit' });
    expect(suggest.compareDocumentPosition(within(header).getByRole('button', { name: 'Account' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('shows the manuscript named by ?manuscript without a button-row switcher', async () => {
    const deps = makeDeps({ loadRepo: vi.fn(async () => makeRepo(TWO)) });
    render(<ReaderPage route={{ ...ROUTE, manuscript: 'second' }} deps={deps} />);
    const view = await screen.findByTestId('manuscript-view');
    expect(view).toHaveAttribute('data-dir', 'manuscripts/second');
    expect(view).toHaveAttribute('data-project-key', 'reader:konsulin-care/citizen-science@sha1');
    expect(view).toHaveAttribute('data-readonly', 'true');
    expect(screen.queryByTestId('manuscript-index')).toBeNull();
    expect(screen.queryByRole('button', { name: 'second' })).not.toBeNull();
    const wide = within(screen.getByTestId('header-shell')).getByTestId('header-wide-title'); expect(wide).toHaveTextContent('second');
    expect(within(wide).queryByRole('button', { name: 'second' })).toBeNull();
  });
});
describe('ReaderPage open proposals', () => {
  it('loads proposals for a signed-in viewer and lists them in the details panel', async () => {
    vi.mocked(listProposals).mockResolvedValue([PROPOSAL]);
    const deps = makeDeps({ getSessionState: vi.fn(async () => ({ session: SESSION, loginEnabled: true })) });
    render(<ReaderPage route={ROUTE} deps={deps} />);
    await screen.findByTestId('manuscript-view');
    await waitFor(() => { expect(listProposals).toHaveBeenCalledWith('konsulin-care', 'citizen-science'); });
    openPanel();
    expect(await screen.findByText('Open proposals (1)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review changes' })).toHaveAttribute('href', '/konsulin-care/citizen-science/pull/7');
  });
  it('shows no proposals section for an anonymous reader', async () => {
    render(<ReaderPage route={ROUTE} deps={makeDeps()} />);
    await screen.findByTestId('manuscript-view'); openPanel();
    expect(screen.queryByText(/Open proposals/)).toBeNull();
    expect(listProposals).not.toHaveBeenCalled();
  });
});
describe('ReaderPage review proposal', () => {
  const SESSION_PATH = 'manuscripts/demo/_review/20260101-120000-ada.yml';
  beforeEach(clearDiffBase);
  it('opens the proposal head over default-branch threads and diffs against the base snapshot', async () => {
    const loadProposalContext = vi.fn(async () => ({ headSha: HEAD_SHA, baseSha: BASE_SHA,
      commitShas: new Set([HEAD_SHA]) }));
    const loadDefaultBranchSessions = vi.fn(async () => ({ sha: 'f'.repeat(40), files: new Map([[SESSION_PATH, 'thread: review\n']]) }));
    const loadRepo = vi.fn<ReaderPageDeps['loadRepo']>(async (route) => route.ref === BASE_SHA
      ? makeBaseRepo(BASE_SHA)
      : { ...(await makeRepo([{ id: 'demo', path: 'manuscripts/demo' }])), sha: route.ref ?? 'sha1' });
    const mode = renderHook(() => useEditorMode());
    const deps = makeDeps({ loadRepo, loadProposalContext, loadDefaultBranchSessions });
    render(<ReaderPage route={{ ...ROUTE, pull: 7 }} deps={deps} />);
    const view = await screen.findByTestId('manuscript-view');
    expect(view).toHaveAttribute('data-review-base', HEAD_SHA);
    expect(loadDefaultBranchSessions).toHaveBeenCalledWith('konsulin-care', 'citizen-science');
    await waitFor(() => {
      expect(mode.result.current.diffBase?.get('manuscripts/demo/blocks/intro.qmd')).toBe('# Introduction\nBase text.\n');
    });
    expect(loadRepo).toHaveBeenCalledWith({ ...ROUTE, pull: 7, ref: BASE_SHA }, expect.any(Function), { fresh: false });
    const workspace = (captured.view as { workspace: { readFile: (path: string) => Promise<string | null> } }).workspace;
    expect(await workspace.readFile(SESSION_PATH)).toBe('thread: review\n');
  });
  it('shows an error instead of the manuscript when the proposal is no longer open', async () => {
    const loadProposalContext = vi.fn(async () => { throw new Error('Proposal 7 is not open'); });
    render(<ReaderPage route={{ ...ROUTE, pull: 7 }} deps={makeDeps({ loadProposalContext })} />);
    expect(await screen.findByText('Proposal 7 is not open')).toBeInTheDocument(); expect(screen.queryByTestId('manuscript-view')).toBeNull();
  });
});
describe('ReaderPage edit intent', () => {
  it('auto-starts once for a signed-in viewer and clears the intent from the URL', async () => {
    window.history.replaceState({}, '', `${ROUTE.owner}/${ROUTE.repo}?intent=edit`);
    const replace = vi.spyOn(window.history, 'replaceState');
    const start = vi.fn(async () => ({ projectId: 'project-1', resumed: 'fresh' as const }));
    const deps = makeDeps({ getSessionState: vi.fn(async () => ({ session: SESSION, loginEnabled: true })),
      getAccess: vi.fn(async () => PUSH_INSTALLED), start, navigate: vi.fn() });
    render(<ReaderPage route={ROUTE} deps={deps} />);
    await waitFor(() => { expect(start).toHaveBeenCalledTimes(1); });
    await waitFor(() => { expect(window.location.search).not.toContain('intent=edit'); });
    expect(start).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalled();
    replace.mockRestore(); window.history.replaceState({}, '', '/');
  });
});
describe('ReaderPage single manuscript', () => {
  it('shows a single manuscript directly', async () => {
    render(<ReaderPage route={ROUTE} deps={makeDeps()} />);
    const view = await screen.findByTestId('manuscript-view');
    expect(view).toHaveAttribute('data-dir', 'manuscripts/demo'); expect(screen.queryByTestId('manuscript-index')).toBeNull();
    const header = screen.getByTestId('header-shell'); expect(within(header).getByTestId('header-wide-title')).toHaveTextContent('demo');
    expect(within(header).queryByTestId('manuscript-switcher')).toBeNull(); expect(within(header).getByTestId('header-compact-title')).toHaveTextContent('demo');
  });
});
describe('ReaderPage unlisted manuscripts', () => {
  it('banners unlisted manuscripts and registers the checked ids', async () => {
    const register = vi.fn(async () => ({ kind: 'pr' as const, url: 'https://example.test/pr/2' }));
    const deps = makeDeps({
      loadRepo: vi.fn(async () => makeRepo([{ id: 'intro', path: 'manuscripts/intro' }], ['case-series-review'])),
      getSessionState: vi.fn(async () => ({ session: SESSION, loginEnabled: true })), register,
    });
    render(<ReaderPage route={ROUTE} deps={deps} />);
    expect(await screen.findByText('1 manuscript(s) not listed in opendraft.yml')).toBeInTheDocument(); expect(screen.getByRole('checkbox', { name: 'case-series-review' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Add to opendraft.yml' }));
    await waitFor(() => { expect(register).toHaveBeenCalledWith(['case-series-review']); });
    expect(await screen.findByRole('link', { name: 'View pull request' })).toHaveAttribute('href', 'https://example.test/pr/2');
  });
  it('renders no banner when every manuscript is listed', async () => {
    const deps = makeDeps({ getSessionState: vi.fn(async () => ({ session: SESSION, loginEnabled: true })) });
    render(<ReaderPage route={ROUTE} deps={deps} />);
    await screen.findByTestId('manuscript-view'); expect(screen.queryByText('1 manuscript(s) not listed in opendraft.yml')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add to opendraft.yml' })).toBeNull();
  });
});
describe('ReaderPage non-compliant repository', () => {
  const plain = () => makePlainRepo({ 'manuscripts/case-series-review/article.qmd': '# Case series\n' });
  it('shows the notice body and opens the convert dialog for a signed-in viewer', async () => {
    const deps = makeDeps({ loadRepo: vi.fn(plain),
      getSessionState: vi.fn(async () => ({ session: SESSION, loginEnabled: true })), getAccess: vi.fn(async () => PUSH_INSTALLED) });
    render(<ReaderPage route={ROUTE} deps={deps} />);
    expect(await screen.findByText("This repository isn't an OpenDraft project yet")).toBeInTheDocument();
    expect(screen.getByText('We found these possible manuscripts:')).toBeInTheDocument(); expect(screen.getByText(/case-series-review needs/)).toBeInTheDocument();
    expect(screen.queryByTestId('manuscript-view')).toBeNull();
    const header = screen.getByTestId('header-shell');
    fireEvent.click(within(header).getByRole('button', { name: 'Convert to OpenDraft' }));
    expect(screen.getByRole('dialog', { name: 'Convert to OpenDraft' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /case-series-review/ })).toBeChecked();
  });
  it('shows the sign-in popover for a signed-out viewer', async () => {
    render(<ReaderPage route={ROUTE} deps={makeDeps({ loadRepo: vi.fn(plain) })} />);
    await screen.findByText("This repository isn't an OpenDraft project yet"); const header = screen.getByTestId('header-shell');
    fireEvent.click(within(header).getByRole('button', { name: 'Convert to OpenDraft' }));
    expect(screen.getByText('Sign in to check whether you can convert this repository.')).toBeInTheDocument();
  });
});
describe('ReaderPage login availability', () => {
  it('shows no account menu when login is disabled', async () => {
    const deps = makeDeps({ getSessionState: vi.fn(async () => ({ session: null, loginEnabled: false })) });
    render(<ReaderPage route={ROUTE} deps={deps} />);
    await screen.findByTestId('manuscript-view'); expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
  });
  it('offers sign-in from the account menu when login is enabled without a session', async () => {
    const deps = makeDeps({ getSessionState: vi.fn(async () => ({ session: null, loginEnabled: true })) });
    render(<ReaderPage route={ROUTE} deps={deps} />);
    await screen.findByTestId('manuscript-view'); fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    expect(screen.getByRole('menuitem', { name: 'Sign in with GitHub' })).toHaveAttribute('href', `/@api/auth/login?return_to=${encodeURIComponent('/konsulin-care/citizen-science')}`);
  });
});
describe('ReaderPage loading phases', () => {
  it('shows the latest reported phase while loadRepo is pending', async () => {
    const loaded = await makeRepo([{ id: 'demo', path: 'manuscripts/demo' }]);
    let report: ((phase: LoadPhase) => void) | undefined;
    let resolveLoad: ((repo: LoadedRepo) => void) | undefined;
    const loadRepo = vi.fn<ReaderPageDeps['loadRepo']>((_route, onPhase) => new Promise<LoadedRepo>((resolve) => { report = onPhase; resolveLoad = resolve; }));
    render(<ReaderPage route={ROUTE} deps={makeDeps({ loadRepo })} />);
    await waitFor(() => expect(report).toBeDefined());
    act(() => report?.('downloading')); expect(await screen.findByText('Downloading the manuscript from GitHub…')).toBeInTheDocument();
    act(() => report?.('saving'));
    expect(await screen.findByText('Saving a copy for faster loading next time…')).toBeInTheDocument();
    await act(async () => resolveLoad?.(loaded));
    await screen.findByTestId('manuscript-view');
  });
});
describe('ReaderPage update check', () => {
  it('shows the banner for a newer SHA and refreshes with fresh loading', async () => {
    const checkForUpdate = vi.fn(async () => 'sha2');
    const loadRepo = vi.fn<ReaderPageDeps['loadRepo']>(async () => ({ ...(await makeRepo([{ id: 'demo', path: 'manuscripts/demo' }])), checkForUpdate }));
    render(<ReaderPage route={ROUTE} deps={makeDeps({ loadRepo })} />);
    await screen.findByTestId('manuscript-view'); expect(await screen.findByText('A newer version is available.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => { expect(loadRepo).toHaveBeenCalledWith(ROUTE, expect.any(Function), { fresh: true }); });
  });
});
describe('ReaderPage app frame', () => {
  it('wraps the reading surface in a viewport-height positioned frame', async () => {
    render(<ReaderPage route={ROUTE} deps={makeDeps()} />); const view = await screen.findByTestId('manuscript-view');
    const shell = screen.getByTestId('reader-shell'); const main = screen.getByTestId('reader-main');
    expect(shell.className.split(/\s+/)).toEqual(expect.arrayContaining(['h-dvh', 'relative'])); expect(shell.className).not.toMatch(/min-h-dvh/);
    expect(main.className.split(/\s+/)).toEqual(expect.arrayContaining(['min-h-0', 'flex-1', 'overflow-y-auto'])); expect(main).toContainElement(view);
  });
});
describe('ReaderPage discovery loading', () => {
  it('shows the discovering label while a non-OpenDraft repository is scanned', async () => {
    const plain = await makePlainRepo();
    const workspace = stalledWorkspace(plain.workspace);
    const deps = makeDeps({ loadRepo: vi.fn<ReaderPageDeps['loadRepo']>(async () => ({ ...plain, workspace })) });
    render(<ReaderPage route={ROUTE} deps={deps} />);
    expect(await screen.findByText('Looking for manuscripts in this repository…')).toBeInTheDocument();
  });
});
describe('ReaderPage load errors', () => {
  it('shows the rate-limit message with a sign-in link', async () => {
    const deps = makeDeps({ loadRepo: vi.fn(async () => { throw new RateLimitedError(); }) });
    render(<ReaderPage route={ROUTE} deps={deps} />);
    expect(await screen.findByText('GitHub rate limit reached. Sign in for higher limits.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in for higher limits' })).toHaveAttribute('href', `/@api/auth/login?return_to=${encodeURIComponent('/konsulin-care/citizen-science')}`);
  });
  it('shows the not-found message for a missing or private repository', async () => {
    const deps = makeDeps({ loadRepo: vi.fn(async () => { throw new NotFoundError(); }) });
    render(<ReaderPage route={ROUTE} deps={deps} />);
    expect(await screen.findByText('Repository not found or private.')).toBeInTheDocument();
  });
});
