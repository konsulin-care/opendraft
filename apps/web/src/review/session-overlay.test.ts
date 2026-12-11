import { describe, expect, it } from 'vitest';
import type { WorkspaceAdapter } from '@opendraft/workspace';

import { overlaySessions, ReadOnlyOverlayError } from './session-overlay';

/** Head session file path. */
const HEAD_SESSION = 'manuscripts/paper/_review/20261127-090000-ada.yml';

/** Default-branch-only session file path. */
const MAIN_SESSION = 'manuscripts/paper/_review/20261127-101500-budi.yml';

/** Head text of a block file. */
const BLOCK = 'manuscripts/paper/blocks/_intro.qmd';

/**
 * Build an in-memory head workspace for the overlay.
 *
 * @returns Adapter with one block file and one session file.
 */
function headWorkspace(): WorkspaceAdapter {
  const files = new Map<string, string>([
    [BLOCK, 'Hello\n'],
    [HEAD_SESSION, 'head session\n'],
  ]);
  return {
    async readFile(path) {
      return files.get(path) ?? null;
    },
    async writeFile(path, content) {
      files.set(path, content);
    },
    async deleteFile(path) {
      files.delete(path);
    },
    async listFiles(dir) {
      return [...files.keys()]
        .filter((path) => path.startsWith(`${dir}/`))
        .map((path) => path.slice(dir.length + 1))
        .filter((name) => !name.includes('/'));
    },
    async listAll() {
      return [...files.keys()].sort();
    },
  };
}

describe('overlaySessions', () => {
  it('lists and reads default-branch session files in addition to head files', async () => {
    const overlay = overlaySessions(
      headWorkspace(),
      new Map([[MAIN_SESSION, 'main session\n']]),
    );

    expect(await overlay.listAll()).toEqual([BLOCK, MAIN_SESSION, HEAD_SESSION].sort());
    expect(await overlay.readFile(MAIN_SESSION)).toBe('main session\n');
    expect(await overlay.readFile(BLOCK)).toBe('Hello\n');
    expect(await overlay.readFile('manuscripts/paper/_review/missing.yml')).toBeNull();
  });

  it('keeps the head content when a path exists on both', async () => {
    const overlay = overlaySessions(
      headWorkspace(),
      new Map([[HEAD_SESSION, 'main session\n']]),
    );

    expect(await overlay.readFile(HEAD_SESSION)).toBe('head session\n');
    expect(await overlay.listAll()).toEqual([BLOCK, HEAD_SESSION].sort());
  });

  it('refuses writes and deletions', async () => {
    const overlay = overlaySessions(headWorkspace(), { sha: 'b'.repeat(40), files: new Map() });

    await expect(overlay.writeFile(BLOCK, 'changed\n')).rejects.toBeInstanceOf(
      ReadOnlyOverlayError,
    );
    await expect(overlay.deleteFile(BLOCK)).rejects.toBeInstanceOf(ReadOnlyOverlayError);
  });
});
