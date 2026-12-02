import { describe, expect, it, vi } from 'vitest';
import { parse, parseDocument } from 'yaml';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { ProjectRegistry } from '@opendraft/workspace';
import { OPENDRAFT_CONFIG_PATH, scaffoldProject } from './scaffold';
import { createManuscriptFromTitle } from './create-manuscript';

/** Stub registry recording the display names it is asked to store. */
function stubRegistry(): Pick<ProjectRegistry, 'setManuscriptDisplayName'> & {
  calls: Array<[string, string, string]>;
} {
  const calls: Array<[string, string, string]> = [];
  return {
    calls,
    setManuscriptDisplayName: vi.fn(async (projectId: string, dirName: string, name: string) => {
      calls.push([projectId, dirName, name]);
      return {} as never;
    }),
  };
}

/** Read the manuscript ids listed in opendraft.yml. */
async function listedIds(ws: MemoryWorkspace): Promise<string[]> {
  const raw = await ws.readFile(OPENDRAFT_CONFIG_PATH);
  const config = parse(raw as string) as { manuscripts?: Array<{ id?: string }> };
  return (config.manuscripts ?? []).map((entry) => entry.id as string);
}

/** Read a manuscript's `_frontmatter.yml` into a plain object. */
async function frontmatter(ws: MemoryWorkspace, id: string): Promise<Record<string, unknown>> {
  const raw = await ws.readFile(`manuscripts/${id}/_frontmatter.yml`);
  return parse(raw as string) as Record<string, unknown>;
}

describe('createManuscriptFromTitle', () => {
  it('creates the manuscript, registers it, stores the title and returns the id', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'my-paper' });
    const registry = stubRegistry();

    const id = await createManuscriptFromTitle(
      { workspace: ws, registry, projectId: 'proj-1' },
      '  Second Paper  ',
    );

    expect(id).toBe('second-paper');
    expect(await ws.readFile('manuscripts/second-paper/article.qmd')).not.toBeNull();
    expect(await listedIds(ws)).toEqual(['my-paper', 'second-paper']);
    expect((await frontmatter(ws, id)).title).toBe('Second Paper');
    expect(registry.calls).toEqual([['proj-1', 'second-paper', 'Second Paper']]);
  });

  it('keeps the other frontmatter keys when writing the title', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'my-paper' });

    const id = await createManuscriptFromTitle(
      { workspace: ws, registry: stubRegistry(), projectId: 'proj-1' },
      'Second Paper',
    );

    const doc = parseDocument((await ws.readFile(`manuscripts/${id}/_frontmatter.yml`)) as string);
    const data = doc.toJS() as Record<string, unknown>;
    expect(data.title).toBe('Second Paper');
    expect(data.license).toBe('CC BY 4.0');
    expect(data.date).toBeDefined();
  });
});

describe('createManuscriptFromTitle id de-duplication and validation', () => {
  it('picks a numeric suffix when the id is already taken', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'my-paper' });

    const id = await createManuscriptFromTitle(
      { workspace: ws, registry: stubRegistry(), projectId: 'proj-1' },
      'My Paper',
    );

    expect(id).toBe('my-paper-2');
    expect(await ws.readFile('manuscripts/my-paper-2/article.qmd')).not.toBeNull();
    expect(await listedIds(ws)).toEqual(['my-paper', 'my-paper-2']);
  });

  it('skips an unregistered directory that already holds files', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'my-paper' });
    await ws.writeFile('manuscripts/my-paper-2/stray.qmd', '# Stray\n');

    const id = await createManuscriptFromTitle(
      { workspace: ws, registry: stubRegistry(), projectId: 'proj-1' },
      'My Paper',
    );

    expect(id).toBe('my-paper-3');
  });

  it('rejects a blank title without writing any file', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'my-paper' });
    const before = await ws.listAll();
    const registry = stubRegistry();

    await expect(
      createManuscriptFromTitle({ workspace: ws, registry, projectId: 'proj-1' }, '   '),
    ).rejects.toThrow();

    expect(await ws.listAll()).toEqual(before);
    expect(registry.calls).toEqual([]);
  });
});
