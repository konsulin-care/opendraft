import { describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { MemoryWorkspace } from '@opendraft/workspace';
import { loadManuscriptList } from './manuscript-list';
import { OPENDRAFT_CONFIG_PATH, PROTOCOL } from './scaffold';

/**
 * Write the three metadata files that make a manuscript folder registrable.
 *
 * @param ws - Workspace to write into.
 * @param id - Manuscript directory name.
 */
async function writeManuscript(ws: MemoryWorkspace, id: string): Promise<void> {
  await ws.writeFile(`manuscripts/${id}/article.qmd`, '# article\n');
  await ws.writeFile(`manuscripts/${id}/_author.yml`, 'authors: []\n');
  await ws.writeFile(`manuscripts/${id}/_abstract.yml`, 'abstract: ""\n');
  await ws.writeFile(`manuscripts/${id}/_frontmatter.yml`, 'title: "Article"\n');
}

/** Config block used by fixtures. */
const CONFIG = {
  protocol: PROTOCOL,
  manuscripts: [
    { id: 'second-paper', path: 'manuscripts/second-paper' },
    { id: 'first-paper', path: 'manuscripts/first-paper' },
  ],
};

describe('loadManuscriptList', () => {
  it('returns listed manuscripts in opendraft.yml order with registered true and titles from the display-name map, falling back to the id', async () => {
    const ws = new MemoryWorkspace();
    await writeManuscript(ws, 'first-paper');
    await writeManuscript(ws, 'second-paper');
    await ws.writeFile(OPENDRAFT_CONFIG_PATH, stringify(CONFIG));

    const { config, entries } = await loadManuscriptList(ws, { 'first-paper': 'First Paper' });

    expect(config).toBe('valid');
    expect(entries).toEqual([
      { id: 'second-paper', title: 'second-paper', registered: true, published: false },
      { id: 'first-paper', title: 'First Paper', registered: true, published: false },
    ]);
  });

  it('appends registrable folders missing from opendraft.yml with registered false', async () => {
    const ws = new MemoryWorkspace();
    await writeManuscript(ws, 'first-paper');
    await writeManuscript(ws, 'unlisted-paper');
    await ws.writeFile(
      OPENDRAFT_CONFIG_PATH,
      stringify({ ...CONFIG, manuscripts: [CONFIG.manuscripts[1]] }),
    );

    const { entries } = await loadManuscriptList(ws);

    expect(entries).toEqual([
      { id: 'first-paper', title: 'first-paper', registered: true, published: false },
      { id: 'unlisted-paper', title: 'unlisted-paper', registered: false, published: false },
    ]);
  });
});

describe('loadManuscriptList published state', () => {
  it('marks an entry published when its opendraft.yml entry carries a concept-doi', async () => {
    const ws = new MemoryWorkspace();
    await writeManuscript(ws, 'first-paper');
    await writeManuscript(ws, 'second-paper');
    await ws.writeFile(
      OPENDRAFT_CONFIG_PATH,
      stringify({
        ...CONFIG,
        manuscripts: [
          { ...CONFIG.manuscripts[0], 'concept-doi': '10.5555/od.second' },
          CONFIG.manuscripts[1],
        ],
      }),
    );

    const { entries } = await loadManuscriptList(ws);

    expect(entries[0]).toEqual({
      id: 'second-paper',
      title: 'second-paper',
      registered: true,
      published: true,
    });
    expect(entries[1]?.published).toBe(false);
  });
});
