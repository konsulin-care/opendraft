import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { MemoryWorkspace } from '@opendraft/workspace';
import { validateOpendraft } from '@opendraft/schema';
import {
  OPENDRAFT_CONFIG_PATH,
  addManuscript,
  removeManuscript,
  scaffoldProject,
} from '../src/index';

/** Protocol block the scaffold writes into opendraft.yml. */
const PROTOCOL = {
  name: 'opendraft',
  version: 'f192c95d750b6a71b49134819b08aec509790c84',
  repository: 'https://github.com/konsulin-care/opendraft',
  commit: 'f192c95d750b6a71b49134819b08aec509790c84',
};

/**
 * Mark a manuscript as published by adding a concept DOI to its entry.
 *
 * @param ws - Workspace holding the project.
 * @param id - Manuscript id to mark as published.
 */
async function markPublished(ws: MemoryWorkspace, id: string): Promise<void> {
  const config = parse((await ws.readFile(OPENDRAFT_CONFIG_PATH)) as string);
  const manuscripts = (config.manuscripts as Array<Record<string, unknown>>).map((entry) =>
    entry.id === id ? { ...entry, 'concept-doi': '10.5555/od.published' } : entry,
  );
  await ws.writeFile(OPENDRAFT_CONFIG_PATH, stringify({ ...config, manuscripts }));
}

describe('removeManuscript — folder and config cleanup', () => {
  it('removes the manuscript files and only its config entry, keeping protocol and other entries', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'first-paper', protocol: PROTOCOL });
    await addManuscript(ws, 'second-paper');
    await ws.writeFile('manuscripts/second-paper/blocks/_intro.qmd', '# Intro\n');

    await removeManuscript(ws, 'second-paper');

    const files = await ws.listAll();
    expect(files.filter((file) => file.startsWith('manuscripts/second-paper/'))).toEqual([]);
    expect(files).toContain('manuscripts/first-paper/article.qmd');

    const config = parse((await ws.readFile(OPENDRAFT_CONFIG_PATH)) as string);
    expect(config.protocol).toEqual(PROTOCOL);
    expect(config.manuscripts).toEqual([
      { id: 'first-paper', path: 'manuscripts/first-paper' },
    ]);

    const result = validateOpendraft(config);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });
});

describe('removeManuscript — rejections', () => {
  it('rejects a published manuscript (concept-doi) without writing anything', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'published-paper', protocol: PROTOCOL });
    await markPublished(ws, 'published-paper');
    const before = await ws.listAll();
    const configBefore = await ws.readFile(OPENDRAFT_CONFIG_PATH);

    await expect(removeManuscript(ws, 'published-paper')).rejects.toThrow();
    expect(await ws.listAll()).toEqual(before);
    expect(await ws.readFile(OPENDRAFT_CONFIG_PATH)).toEqual(configBefore);
  });

  it('rejects an id that is not listed in opendraft.yml without writing anything', async () => {
    const ws = new MemoryWorkspace();
    await scaffoldProject(ws, { manuscriptId: 'my-paper', protocol: PROTOCOL });
    const before = await ws.listAll();
    const configBefore = await ws.readFile(OPENDRAFT_CONFIG_PATH);

    await expect(removeManuscript(ws, 'not-listed')).rejects.toThrow();
    expect(await ws.listAll()).toEqual(before);
    expect(await ws.readFile(OPENDRAFT_CONFIG_PATH)).toEqual(configBefore);
  });
});
