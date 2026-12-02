// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

/** Open the kebab menu of the row with the given title. */
function openRowMenu(title: string): void {
  fireEvent.click(
    screen.getByRole('button', { name: `Manuscript actions for ${title}` }),
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe('ProjectSidebar delete', () => {
  it('removes the files and config entry then opens the remaining manuscript', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'paper-a' });
    await addManuscript(ws, 'paper-b');
    const { onOpen } = renderSidebar(ws);

    await screen.findByRole('button', { name: 'Manuscript actions for paper-a' });
    openRowMenu('paper-a');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    const input = screen.getByRole('textbox', { name: 'Confirm manuscript id' });
    fireEvent.change(input, { target: { value: 'paper-a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete manuscript' }));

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

    await screen.findByRole('button', { name: 'Manuscript actions for paper-a' });
    openRowMenu('paper-a');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));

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
