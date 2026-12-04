// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { parse, stringify } from 'yaml';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { ProjectRecord } from '@opendraft/workspace';
import { addManuscript } from '@opendraft/manuscript';
import { OPENDRAFT_CONFIG_PATH, scaffoldProject } from '../../project/scaffold';
import type { ManuscriptRegistry } from './use-manuscript-actions';
import { ProjectSidebar } from './ProjectSidebar';

/** Project record used by every test; display names stay empty. */
const RECORD: ProjectRecord = {
  id: 'proj-1',
  name: 'Paper',
  source: { kind: 'local' },
  createdAt: 0,
  lastOpenedAt: 0,
};

/** Read the manuscript ids listed in opendraft.yml. */
async function listedIds(ws: MemoryWorkspace): Promise<string[]> {
  const raw = await ws.readFile(OPENDRAFT_CONFIG_PATH);
  const config = parse(raw as string) as { manuscripts?: Array<{ id?: string }> };
  return (config.manuscripts ?? []).map((entry) => entry.id as string);
}

/**
 * Drop one manuscript entry from opendraft.yml, leaving its folder in place.
 *
 * @param ws - Workspace holding the config.
 * @param id - Id of the entry to drop.
 */
async function unlist(ws: MemoryWorkspace, id: string): Promise<void> {
  const raw = await ws.readFile(OPENDRAFT_CONFIG_PATH);
  const config = parse(raw as string) as { manuscripts?: Array<{ id?: string }> };
  config.manuscripts = (config.manuscripts ?? []).filter((entry) => entry.id !== id);
  await ws.writeFile(OPENDRAFT_CONFIG_PATH, stringify(config));
}

/** Stub registry recording manuscript key moves and display-name writes. */
function stubRegistry(): ManuscriptRegistry {
  return {
    moveManuscriptKey: vi.fn(async () => RECORD),
    setManuscriptDisplayName: vi.fn(async () => RECORD),
  };
}

/**
 * Render the sidebar over a workspace.
 *
 * @param ws - Workspace holding the project.
 * @param activePath - Active path; defaults to the first manuscript's article.
 * @param onOpen - Spy receiving opened paths.
 * @param registry - Registry stub; a fresh one is created by default.
 */
function renderSidebar(
  ws: MemoryWorkspace,
  activePath: string | null = 'manuscripts/paper-a/article.qmd',
  onOpen = vi.fn<(path: string) => void>(),
  registry: ManuscriptRegistry = stubRegistry(),
) {
  render(
    <ProjectSidebar
      paths={[]}
      workspace={ws}
      activePath={activePath}
      active={RECORD}
      onOpen={onOpen}
      registry={registry}
    />,
  );
  return { onOpen, registry };
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe('ProjectSidebar sections', () => {
  it('mounts with the Manuscripts section expanded and the Files section collapsed', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'paper-a' });
    render(
      <ProjectSidebar
        paths={await ws.listAll()}
        workspace={ws}
        activePath="manuscripts/paper-a/article.qmd"
        active={RECORD}
        onOpen={vi.fn<(path: string) => void>()}
        registry={stubRegistry()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Manuscripts' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Files' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('tree')).toBeNull();
    expect(await screen.findByRole('button', { name: 'paper-a' })).toBeInTheDocument();
  });

  it('reveals the scoped file tree rows when the Files heading is clicked', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'paper-a' });
    render(
      <ProjectSidebar
        paths={await ws.listAll()}
        workspace={ws}
        activePath="manuscripts/paper-a/article.qmd"
        active={RECORD}
        onOpen={vi.fn<(path: string) => void>()}
        registry={stubRegistry()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Files' }));

    expect(await screen.findByRole('treeitem', { name: 'article.qmd' })).toBeInTheDocument();
  });
});

describe('ProjectSidebar delete', () => {
  it('removes the files and config entry then opens the remaining manuscript', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'paper-a' });
    await addManuscript(ws, 'paper-b');
    const { onOpen } = renderSidebar(ws);

    await screen.findByRole('button', { name: 'Delete paper-a' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete paper-a' }));

    const dialog = screen.getByRole('dialog', { name: 'Delete manuscript' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('manuscripts/paper-b'));
    expect(await ws.readFile('manuscripts/paper-a/article.qmd')).toBeNull();
    expect(await listedIds(ws)).toEqual(['paper-b']);
    await waitFor(() => expect(screen.queryAllByText('paper-a')).toHaveLength(0));
  });
});

describe('ProjectSidebar register', () => {
  it('registers an unlisted folder and drops its Not registered badge', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'paper-a' });
    await addManuscript(ws, 'paper-b');
    await unlist(ws, 'paper-b');
    renderSidebar(ws);

    expect(await screen.findByText('Not registered')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Register' }));

    await waitFor(async () => {
      expect(await listedIds(ws)).toEqual(['paper-a', 'paper-b']);
    });
    await waitFor(() =>
      expect(screen.queryByText('Not registered')).toBeNull(),
    );
  });
});

describe('ProjectSidebar rename', () => {
  it('moves the folder to the slug of the new name and updates opendraft.yml', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'paper-a' });
    renderSidebar(ws);

    await screen.findByRole('button', { name: 'Rename paper-a' });
    fireEvent.click(screen.getByRole('button', { name: 'Rename paper-a' }));

    const field = screen.getByRole('textbox', { name: 'Manuscript name' });
    fireEvent.change(field, { target: { value: 'Renamed Paper' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    await waitFor(async () => {
      expect(await listedIds(ws)).toEqual(['renamed-paper']);
    });
    expect(await ws.readFile('manuscripts/renamed-paper/article.qmd')).not.toBeNull();
    expect(await ws.readFile('manuscripts/paper-a/article.qmd')).toBeNull();
  });
});
