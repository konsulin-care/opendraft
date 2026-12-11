import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, act, screen, waitFor, fireEvent, within, configure } from '@testing-library/react';
import { App } from './App';
import { projectRegistry } from './hooks/useProjects';
import { workspaceManager } from '@opendraft/workspace';
import { EditorView } from '@codemirror/view';

// @vitest-environment jsdom
// Drawer and workspace data load asynchronously; boot waits 10s, so data queries get 5s.
const QUERY_TIMEOUT = 5000;
configure({ asyncUtilTimeout: QUERY_TIMEOUT });

async function resetProjects(): Promise<void> {
  localStorage.clear();
  for (const record of await projectRegistry.list()) await projectRegistry.remove(record.id);
}
beforeEach(resetProjects);
// Let in-flight boot work (activate/touch) settle before the projects are
// removed, so a stale registry write cannot surface as an unhandled rejection.
afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await resetProjects();
});
function isSelected(el: HTMLElement): boolean { return el.getAttribute('aria-selected') === 'true'; }
async function boot(): Promise<void> {
  render(<App />);
  await waitFor(() => expect(screen.getByTestId('manuscript-view')).toBeDefined(), { timeout: 10000 });
}
function openDrawer(): HTMLElement { fireEvent.click(screen.getByRole('button', { name: 'OpenDraft' })); return screen.getByTestId('project-drawer'); }
function openFilesTab(): HTMLElement { const drawer = openDrawer(); fireEvent.click(within(drawer).getByRole('button', { name: 'Files' })); return drawer; }
/** Expand every folded folder row in the drawer tree through its chevron. */
function expandAllFolders(drawer: HTMLElement): void {
  const folded = () => drawer.querySelectorAll<HTMLElement>('[role="treeitem"][aria-expanded="false"] > [aria-hidden="true"]');
  while (folded().length > 0) fireEvent.click(folded()[0] as HTMLElement);
}
function openAllFiles(): HTMLElement { const drawer = openFilesTab(); fireEvent.click(within(drawer).getByRole('button', { name: 'Show all files' })); expandAllFolders(drawer); return drawer; }
/** Expand the named folder row in the drawer tree through its chevron. */
function expandFolder(drawer: HTMLElement, name: string): void {
  const row = within(drawer).getByRole('treeitem', { name });
  fireEvent.click(row.querySelector('[aria-hidden="true"]') as HTMLElement);
}
async function currentWorkspace(): Promise<{ id: string; ws: Awaited<ReturnType<typeof workspaceManager.get>> }> { const [record] = await projectRegistry.list(); return { id: record.id, ws: await workspaceManager.get(record.id) }; }
describe('App', () => {
  it('boots into the manuscript view, not an article assembly', async () => {
    await boot();
    expect(screen.queryByTestId('article-assembly')).toBeNull();
  });
  it('boots into an auto-created scaffolded project and reopens the last path', async () => {
    const { unmount } = render(<App />);
    await waitFor(() => expect(screen.getByTestId('manuscript-view')).toBeDefined(), { timeout: 10000 });
    const records = await projectRegistry.list();
    expect(records).toHaveLength(1);
    expect(records[0].name).toBe('Untitled project');
    const dbNames = (await indexedDB.databases()).map((db) => db.name);
    expect(dbNames).toContain('od-registry');
    expect(dbNames).toContain(`od-ws-${records[0].id}`);
    const ws = await workspaceManager.get(records[0].id);
    try {
      expect(await ws.readFile('opendraft.yml')).not.toBeNull();
      expect(await ws.readFile('manuscripts/untitled-project/article.qmd')).not.toBeNull();
    } finally {
      workspaceManager.release(records[0].id);
    }
    const drawer = openDrawer();
    await waitFor(() => expect(within(drawer).getByRole('button', { name: 'untitled-project' }).getAttribute('aria-current')).toBe('page'), { timeout: QUERY_TIMEOUT });
    fireEvent.click(screen.getByRole('button', { name: 'OpenDraft' }));
    await projectRegistry.setLastPath(records[0].id, 'manuscripts/references.bib');
    unmount();
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('manuscript-editor')).toBeDefined(), { timeout: 10000 });
    const reopened = openAllFiles();
    await waitFor(() => expect(within(reopened).getAllByRole('treeitem', { name: 'references.bib' }).some(isSelected)).toBe(true), { timeout: QUERY_TIMEOUT });
  });
});
async function expectDrawerTreeOpensFiles(): Promise<void> {
  await boot();
  const drawer = openDrawer();
  expect(within(drawer).queryByRole('tree')).toBeNull();
  fireEvent.click(within(drawer).getByRole('button', { name: 'Files' }));
  expect(within(drawer).getByRole('button', { name: 'Untitled project' })).toBeDefined();
  const { id, ws } = await currentWorkspace();
  let paths: string[];
  try {
    paths = await ws.listAll();
  } finally {
    workspaceManager.release(id);
  }
  expect(paths.length).toBeGreaterThan(0);
  fireEvent.click(within(drawer).getByRole('button', { name: 'Show all files' }));
  expandAllFolders(drawer);
  for (const path of paths) {
    const name = path.split('/').pop() as string;
    expect(within(drawer).getAllByRole('treeitem', { name }).length).toBeGreaterThan(0);
  }
  fireEvent.click(within(drawer).getAllByRole('treeitem', { name: 'article.qmd' })[0]);
  await waitFor(() => expect(within(drawer).getAllByRole('treeitem', { name: 'article.qmd' }).some(isSelected)).toBe(true), { timeout: QUERY_TIMEOUT });
  await waitFor(async () => expect(await projectRegistry.getLastPath(id)).toBe('manuscripts/untitled-project/article.qmd'));
  await screen.findByTestId('manuscript-editor');
}
async function expectManuscriptRowOpensView(): Promise<void> {
  await boot();
  const drawer = openFilesTab();
  fireEvent.click(within(drawer).getByRole('treeitem', { name: 'article.qmd' }));
  await waitFor(() => expect(screen.getByTestId('manuscript-editor')).toBeDefined());
  fireEvent.click(await within(drawer).findByRole('button', { name: 'untitled-project' }));
  await waitFor(() => expect(screen.getByTestId('manuscript-view')).toBeDefined(), { timeout: QUERY_TIMEOUT });
  await waitFor(async () => expect(await projectRegistry.getLastPath((await projectRegistry.list())[0].id)).toBe('manuscripts/untitled-project'));
}
async function expectManuscriptRenameMovesFiles(): Promise<void> {
  await boot();
  const { id, ws } = await currentWorkspace();
  try {
    const drawer = openAllFiles();
    fireEvent.click(within(drawer).getAllByRole('treeitem', { name: 'article.qmd' })[0]);
    await waitFor(async () => expect(await projectRegistry.getLastPath(id)).toBe('manuscripts/untitled-project/article.qmd'));
    fireEvent.click(within(screen.getByTestId('app-header')).getByRole('button', { name: 'untitled-project' }));
    const title = within(screen.getByTestId('app-header')).getByTestId('manuscript-title');
    fireEvent.change(title, { target: { value: 'My Thesis' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    await waitFor(async () => {
      const listing = (await ws.listAll()).join('\n');
      expect(listing).toContain('manuscripts/my-thesis/');
      expect(listing).not.toContain('manuscripts/untitled-project/');
    }, { timeout: 5000 });
    await waitFor(async () => {
      expect(await projectRegistry.getLastPath(id)).toMatch(/^manuscripts\/my-thesis\//);
      expect(await ws.readFile('opendraft.yml')).toContain('manuscripts/my-thesis');
    }, { timeout: QUERY_TIMEOUT });
    await waitFor(() => expect(within(drawer).getByRole('treeitem', { name: 'my-thesis' })).toBeDefined(), { timeout: QUERY_TIMEOUT });
  } finally {
    workspaceManager.release(id);
  }
}
describe('App project drawer', () => {
  it('renders the project selector and a file tree whose files open on click', async () => {
    await expectDrawerTreeOpensFiles();
  });
  it('opens the manuscript view when the manuscript row is clicked', async () => {
    await expectManuscriptRowOpensView();
  });
});
describe('App header', () => {
  it('shows the icon header with the manuscript title and repo subtitle', async () => {
    await boot();
    const logo = screen.getByRole('button', { name: 'OpenDraft' });
    expect(logo.getAttribute('title')).toBe('OpenDraft');
    expect(screen.queryByText('OpenDraft')).toBeNull();
    const header = screen.getByTestId('app-header');
    expect(within(header).getByText('Only on this device')).toBeDefined();
    expect(within(header).queryByTestId('project-name')).toBeNull();
    fireEvent.click(within(header).getByRole('button', { name: 'untitled-project' }));
    const title = within(header).getByTestId('manuscript-title') as HTMLInputElement;
    expect(title.value).toBe('untitled-project');
    expect(within(header).queryByTestId('project-name')).toBeNull();
  });
  it('shows no mode switch in the header', async () => {
    await boot();
    expect(screen.queryByRole('button', { name: /Switch to/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Visual mode is only available for manuscript block files' })).toBeNull();
  });
  it('renders the draft action and panel status in the header without a suggestion banner', async () => {
    await boot();
    const header = screen.getByTestId('app-header');
    await waitFor(() => expect(within(header).getByRole('button', { name: 'Publish to GitHub' })).toBeDefined());
    fireEvent.click(within(header).getByRole('button', { name: 'untitled-project' }));
    const panel = within(header).getByRole('region', { name: 'Manuscript details' });
    expect(within(panel).getByText('Saved · Draft')).toBeDefined();
    expect(screen.queryByTestId('suggestion-banner')).toBeNull();
  });
  it('renaming the manuscript title moves the files and updates the tree and config', async () => {
    await expectManuscriptRenameMovesFiles();
  });
});

describe('App mode and commit', () => {
  it('renders no Formatting toolbar button and no Commit button in the header', async () => {
    await boot();
    const header = screen.getByTestId('app-header');
    expect(within(header).queryByRole('button', { name: 'Formatting toolbar' })).toBeNull();
    expect(within(header).queryByRole('button', { name: 'Commit' })).toBeNull();
    expect(within(header).getByRole('button', { name: 'Account' })).toBeDefined();
  });
  it('leaves the formatting toolbar rendered after Ctrl/Cmd+\\', async () => {
    await boot();
    const drawer = openFilesTab();
    fireEvent.click(within(drawer).getAllByRole('treeitem', { name: 'article.qmd' })[0]);
    await waitFor(() => expect(screen.getByTestId('manuscript-editor')).toBeDefined(), { timeout: 10000 });
    fireEvent.keyDown(window, { key: '\\', ctrlKey: true });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });
    expect(screen.getByRole('toolbar')).not.toBeNull();
  });
  it('does not render the removed commit dialog', async () => {
    await boot();
    expect(screen.queryByText('Commit Changes')).toBeNull();
  });
});

describe('App save status', () => {
  it('shows Saving then Saved after an edit triggers an autosave', async () => {
    await boot();
    const drawer = openAllFiles();
    fireEvent.click(within(drawer).getAllByRole('treeitem', { name: 'references.bib' })[0]);
    await waitFor(() => expect(screen.getByTestId('manuscript-editor')).toBeDefined(), { timeout: 10000 });
    const cm = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('.cm-editor');
      if (!el) throw new Error('editor not ready');
      return el;
    }, { timeout: 5000 });
    const view = EditorView.findFromDOM(cm) as EditorView;
    act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'Edited manuscript text' } }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Saving'), { timeout: 3000 });
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Saved'), { timeout: 5000 });
  });
});

describe('App file tree re-list', () => {
  it('shows blocks/_<short>.qmd immediately after creation', async () => {
    await boot();
    const drawer = openFilesTab();
    expect(within(drawer).queryByRole('treeitem', { name: '_methods.qmd' })).toBeNull();
    const { id, ws } = await currentWorkspace();
    try {
      await ws.writeFile('manuscripts/untitled-project/blocks/_methods.qmd', '## Methods');
    } finally {
      workspaceManager.release(id);
    }
    act(() => window.dispatchEvent(new CustomEvent('opendraft:files-changed')));
    await waitFor(() => expandFolder(drawer, 'blocks'), { timeout: 5000 });
    expect(within(drawer).getByRole('treeitem', { name: '_methods.qmd' })).toBeDefined();
  });
});

describe('App project sidebar', () => {
  it('lists the manuscript as the current row on the Manuscripts tab and opens it on click', async () => {
    await boot();
    const drawer = openFilesTab();
    await waitFor(() => expect(within(drawer).getByRole('button', { name: 'untitled-project' }).getAttribute('aria-current')).toBe('page'), { timeout: QUERY_TIMEOUT });
    fireEvent.click(within(drawer).getByRole('treeitem', { name: 'article.qmd' }));
    await screen.findByTestId('manuscript-editor');
    const row = await within(drawer).findByRole('button', { name: 'untitled-project' });
    expect(row.getAttribute('aria-current')).toBe('page');
    fireEvent.click(row);
    await waitFor(() => expect(screen.getByTestId('manuscript-view')).toBeDefined(), { timeout: QUERY_TIMEOUT });
    await waitFor(async () => expect(await projectRegistry.getLastPath((await projectRegistry.list())[0].id)).toBe('manuscripts/untitled-project'));
  });

  it('creates a manuscript from the New manuscript dialog, registers it and opens it', async () => {
    await boot();
    const { id, ws } = await currentWorkspace();
    try {
      const drawer = openDrawer();
      fireEvent.click(within(drawer).getAllByRole('button', { name: 'New manuscript' })[0]);
      const dialog = await screen.findByRole('dialog', { name: 'New manuscript' });
      fireEvent.change(within(dialog).getByRole('textbox', { name: 'Manuscript title' }), { target: { value: 'Second Paper' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
      await waitFor(async () => expect(await ws.readFile('manuscripts/second-paper/article.qmd')).not.toBeNull(), { timeout: 5000 });
      await waitFor(async () => expect(await ws.readFile('opendraft.yml')).toContain('manuscripts/second-paper'));
      await waitFor(async () => expect(await projectRegistry.getLastPath(id)).toBe('manuscripts/second-paper'));
      await waitFor(() => expect(screen.getByTestId('manuscript-view')).toBeDefined());
    } finally {
      workspaceManager.release(id);
    }
  });

  it('scopes the Files tab to the active manuscript and reveals the repository on toggle', async () => {
    await boot();
    const drawer = openFilesTab();
    await waitFor(() => expect(within(drawer).getByRole('treeitem', { name: 'article.qmd' })).toBeDefined(), { timeout: QUERY_TIMEOUT });
    expect(within(drawer).queryByRole('treeitem', { name: 'references.bib' })).toBeNull();
    fireEvent.click(within(drawer).getByRole('treeitem', { name: 'article.qmd' }));
    await screen.findByTestId('manuscript-editor');
    fireEvent.click(within(drawer).getByRole('button', { name: 'Show all files' }));
    const manuscriptsRow = within(drawer).getByRole('treeitem', { name: 'manuscripts' });
    await waitFor(() => expect(manuscriptsRow.getAttribute('aria-expanded')).toBe('true'));
    expect(within(drawer).getByRole('treeitem', { name: 'references.bib' })).toBeDefined();
  });
});

describe('App folder routing', () => {
  it("shows the folder notice for a non-manuscript folder and routes to 'manuscripts'", async () => {
    await boot();
    const { id, ws } = await currentWorkspace();
    try {
      await ws.writeFile('notes/todo.md', '- [ ] todo');
    } finally {
      workspaceManager.release(id);
    }
    act(() => { window.dispatchEvent(new CustomEvent('opendraft:files-changed')); });
    const drawer = openAllFiles();
    await waitFor(() => expect(within(drawer).getByRole('treeitem', { name: 'notes' })).toBeDefined(), { timeout: QUERY_TIMEOUT });
    fireEvent.click(within(drawer).getByRole('treeitem', { name: 'notes' }));
    await waitFor(() => expect(screen.getByText("Folders can't be opened here")).toBeDefined());
    expect(screen.getByRole('button', { name: 'Go to manuscripts' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Go to manuscripts' }));
    await waitFor(async () => expect(await projectRegistry.getLastPath(id)).toBe('manuscripts'));
  });
});
