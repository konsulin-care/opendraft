import { describe, expect, it, vi } from 'vitest';
import type { WorkspaceAdapter } from '@opendraft/workspace';
import { lazyWorkspace } from './lazy-workspace';

const ENTRIES = [
  { path: 'manuscripts/01-intro.qmd', sha: 'sha-intro' },
  { path: 'manuscripts/02-method.qmd', sha: 'sha-method' },
  { path: '_quarto.yml', sha: 'sha-quarto' },
];

function setup(eager: Map<string, string> = new Map()): {
  ws: WorkspaceAdapter;
  fetchBlob: ReturnType<typeof vi.fn>;
} {
  const fetchBlob = vi.fn(async (path: string, sha: string) => `blob:${path}:${sha}`);
  const ws = lazyWorkspace({ entries: ENTRIES, eager, fetchBlob });
  return { ws, fetchBlob };
}

describe('lazyWorkspace', () => {
  it('listFiles lists entries of a directory without fetching any blob', async () => {
    const { ws, fetchBlob } = setup();

    expect(await ws.listFiles('manuscripts')).toEqual(['01-intro.qmd', '02-method.qmd']);
    expect(await ws.listFiles('')).toEqual(['_quarto.yml']);
    expect(await ws.listAll()).toEqual([
      '_quarto.yml',
      'manuscripts/01-intro.qmd',
      'manuscripts/02-method.qmd',
    ]);
    expect(fetchBlob).not.toHaveBeenCalled();
  });

  it('readFile fetches a non-eager file once and serves repeated reads from memory', async () => {
    const { ws, fetchBlob } = setup();

    expect(await ws.readFile('manuscripts/01-intro.qmd')).toBe(
      'blob:manuscripts/01-intro.qmd:sha-intro',
    );
    expect(await ws.readFile('manuscripts/01-intro.qmd')).toBe(
      'blob:manuscripts/01-intro.qmd:sha-intro',
    );
    expect(fetchBlob).toHaveBeenCalledTimes(1);
    expect(fetchBlob).toHaveBeenCalledWith('manuscripts/01-intro.qmd', 'sha-intro');
  });

  it('readFile returns eager content without fetching', async () => {
    const eager = new Map([['manuscripts/02-method.qmd', 'eager text']]);
    const { ws, fetchBlob } = setup(eager);

    expect(await ws.readFile('manuscripts/02-method.qmd')).toBe('eager text');
    expect(await ws.readFile('unknown.qmd')).toBeNull();
    expect(fetchBlob).not.toHaveBeenCalled();
  });

  it('writeFile rejects with the read-only error', async () => {
    const { ws } = setup();

    await expect(ws.writeFile('manuscripts/01-intro.qmd', 'changed')).rejects.toThrow(
      'read-only workspace',
    );
    await expect(ws.deleteFile('manuscripts/01-intro.qmd')).rejects.toThrow('read-only workspace');
  });
});
