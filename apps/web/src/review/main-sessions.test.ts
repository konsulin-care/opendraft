import { describe, expect, it, vi } from 'vitest';

import { loadDefaultBranchSessions } from './main-sessions';

/** Commit sha the fake default branch is pinned to. */
const SHA = 'b'.repeat(40);

/** Lead review session content on the default branch. */
const SESSION = [
  'schema: opendraft/review@1',
  `base: ${'c'.repeat(40)}`,
  'items:',
  '  - id: budi-7k2f',
  '    comment: "A main-branch thread."',
  '    at: 2026-11-27T10:15:00Z',
  '',
].join('\n');

/** Build a JSON response for the fake fetch. */
function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 });
}

interface RawFile {
  path: string;
  content: string;
}

/**
 * Build a fetch implementation serving one commit, its tree and raw blobs.
 *
 * @param files - Blobs available at the commit.
 * @returns A fetch double routed by URL.
 */
function fakeFetch(files: readonly RawFile[]): typeof fetch {
  const tree = files.map((file) => ({
    type: 'blob',
    path: file.path,
    size: file.content.length,
  }));
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/commits/')) {
      return json({ sha: SHA, commit: { tree: { sha: 'tree-sha' } } });
    }
    if (url.includes('/git/trees/')) {
      return json({ tree });
    }
    const file = files.find((entry) => url.endsWith(`/${SHA}/${entry.path}`));
    if (file === undefined) {
      return new Response('not found', { status: 404 });
    }
    return new Response(file.content, { status: 200 });
  }) as unknown as typeof fetch;
}

describe('loadDefaultBranchSessions', () => {
  it('returns only _review session files from the default branch', async () => {
    const fetchFn = fakeFetch([
      { path: 'opendraft.yml', content: 'title: Paper\n' },
      { path: 'manuscripts/paper/_review/20261127-101500-budi.yml', content: SESSION },
      { path: 'manuscripts/paper/blocks/_intro.qmd', content: 'Hello\n' },
      { path: 'manuscripts/paper/_review/notes.md', content: 'not a session\n' },
      { path: 'manuscripts/paper/_review/nested/20261127-101500-ada.yml', content: SESSION },
      { path: 'other/paper/_review/20261127-101500-ada.yml', content: SESSION },
    ]);

    const result = await loadDefaultBranchSessions({
      owner: 'o',
      repo: 'r',
      fetchFn,
    });

    expect(result.sha).toBe(SHA);
    expect([...result.files.keys()]).toEqual([
      'manuscripts/paper/_review/20261127-101500-budi.yml',
    ]);
    expect(result.files.get('manuscripts/paper/_review/20261127-101500-budi.yml')).toBe(SESSION);
  });

  it('reads the requested ref and returns nothing without session files', async () => {
    const fetchFn = fakeFetch([
      { path: 'manuscripts/paper/blocks/_intro.qmd', content: 'Hello\n' },
    ]);

    const result = await loadDefaultBranchSessions({
      owner: 'o',
      repo: 'r',
      ref: 'main',
      fetchFn,
    });

    expect(vi.mocked(fetchFn).mock.calls[0]?.[0]).toContain('/commits/main');
    expect(result.sha).toBe(SHA);
    expect(result.files.size).toBe(0);
  });
});
