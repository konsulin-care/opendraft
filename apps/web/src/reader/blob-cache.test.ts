import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { BlobCache, type BlobCacheAdapter } from './blob-cache';
import { loadPublicSnapshot, type TreeEntry } from './github-public';

const OWNER = 'konsulin-care';
const REPO = 'citizen-science';

let nextDb = 0;

/** Create a cache backed by a database unique to one test. */
function createCache(): BlobCache {
  nextDb += 1;
  return new BlobCache(`opendraft-test-blobs-${nextDb}`);
}

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => body,
  } as unknown as Response;
}

function textResponse(text: string): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    text: async () => text,
  } as unknown as Response;
}

/** Tree used by the cache integration test. */
const TREE: { tree: TreeEntry[] } = {
  tree: [
    { type: 'blob', path: 'opendraft.yml', sha: 'sha-opendraft', size: 12 },
    { type: 'blob', path: 'manuscripts/chapter one.qmd', sha: 'sha-chapter', size: 20 },
    { type: 'tree', path: 'manuscripts/sub', sha: 'sha-sub-tree', size: 0 },
    { type: 'blob', path: 'manuscripts/sub/notes.md', sha: 'sha-notes', size: 5 },
  ],
};

/** Later commit where only `notes.md` changed its blob SHA. */
const SECOND_TREE: { tree: TreeEntry[] } = {
  tree: TREE.tree.map((entry) =>
    entry.path === 'manuscripts/sub/notes.md' ? { ...entry, sha: 'sha-notes-v2' } : entry,
  ),
};

/** Fetch double serving both commits and their blobs. */
function blobCacheFetch(): ReturnType<typeof vi.fn> {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/git/trees/tree1')) return jsonResponse(TREE);
    if (url.includes('/git/trees/tree2')) return jsonResponse(SECOND_TREE);
    if (url.includes('/manuscripts/sub/notes.md')) {
      return textResponse(url.includes('/sha2/') ? 'new notes\n' : 'notes\n');
    }
    if (url.endsWith('/opendraft.yml')) return textResponse('schema: 1\n');
    if (url.endsWith('/manuscripts/chapter%20one.qmd')) return textResponse('# Chapter\n');
    throw new Error(`unexpected URL ${url}`);
  });
}

/** In-memory blob cache double shared across two loads. */
function memoryBlobs(): BlobCacheAdapter {
  const stored = new Map<string, string>();
  return {
    get: vi.fn(async (sha: string) => stored.get(sha) ?? null),
    set: vi.fn(async (sha: string, text: string) => {
      stored.set(sha, text);
    }),
  };
}

describe('BlobCache', () => {
  it('returns stored text by blob sha and null for an unknown sha', async () => {
    const cache = createCache();

    await cache.set('blob-sha-1', 'hello world');
    await cache.set('blob-sha-2', 'second blob');

    await expect(cache.get('blob-sha-1')).resolves.toBe('hello world');
    await expect(cache.get('blob-sha-2')).resolves.toBe('second blob');
    await expect(cache.get('unknown-sha')).resolves.toBeNull();
  });

  it('shares stored blobs across cache instances on the same database', async () => {
    nextDb += 1;
    const dbName = `opendraft-test-blobs-${nextDb}`;
    const first = new BlobCache(dbName);
    const second = new BlobCache(dbName);

    await first.set('shared-sha', 'shared text');

    await expect(second.get('shared-sha')).resolves.toBe('shared text');
  });
});

describe('loadPublicSnapshot blob cache', () => {
  it('downloads only blobs missing from the cache on a later snapshot', async () => {
    const fetchFn = blobCacheFetch();
    const blobs = memoryBlobs();

    await loadPublicSnapshot(OWNER, REPO, 'sha1', fetchFn as unknown as typeof fetch, {
      commit: { sha: 'sha1', treeSha: 'tree1' },
      blobs,
    });
    const snapshot = await loadPublicSnapshot(OWNER, REPO, 'sha2', fetchFn as unknown as typeof fetch, {
      commit: { sha: 'sha2', treeSha: 'tree2' },
      blobs,
    });

    const rawCalls = fetchFn.mock.calls
      .map(([input]) => String(input))
      .filter((url) => url.startsWith('https://raw.githubusercontent.com/'));

    expect(rawCalls).toEqual([
      `https://raw.githubusercontent.com/${OWNER}/${REPO}/sha1/opendraft.yml`,
      `https://raw.githubusercontent.com/${OWNER}/${REPO}/sha1/manuscripts/chapter%20one.qmd`,
      `https://raw.githubusercontent.com/${OWNER}/${REPO}/sha1/manuscripts/sub/notes.md`,
      `https://raw.githubusercontent.com/${OWNER}/${REPO}/sha2/manuscripts/sub/notes.md`,
    ]);
    expect([...snapshot.files.entries()]).toEqual([
      ['opendraft.yml', 'schema: 1\n'],
      ['manuscripts/chapter one.qmd', '# Chapter\n'],
      ['manuscripts/sub/notes.md', 'new notes\n'],
    ]);
    expect(blobs.set).toHaveBeenCalledTimes(4);
    expect(blobs.set).toHaveBeenLastCalledWith('sha-notes-v2', 'new notes\n');
  });
});
