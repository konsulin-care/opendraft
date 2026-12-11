import { describe, expect, it, vi } from 'vitest';
import type { ReaderRoute } from './route';
import { loadPublicSnapshot, NotFoundError } from './github-public';
import type { TreeEntry } from './github-public';
import type { BlobCacheAdapter } from './blob-cache';
import { cloneViaRelay, loadRepo } from './load-repo';
import type { LoadRepoDeps } from './load-repo';

const ROUTE: ReaderRoute = { owner: 'konsulin-care', repo: 'citizen-science' };

/** Build a file map with an opendraft.yml listing the given manuscripts. */
function filesWithManuscripts(entries: { id: string; path: string }[]): Map<string, string> {
  const lines = entries.flatMap((e) => [`  - id: ${e.id}`, `    path: ${e.path}`]);
  const yml = ['protocol:', '  name: opendraft', 'manuscripts:', ...lines, ''].join('\n');
  return new Map([
    ['opendraft.yml', yml],
    ['manuscripts/demo/article.qmd', '---\ntitle: Demo\n---\n'],
  ]);
}

/** Build loadRepo dependencies with inert defaults and spy hooks. */
function makeDeps(overrides: Partial<LoadRepoDeps> = {}): LoadRepoDeps {
  return {
    resolveCommit: vi.fn(async () => ({ sha: 'sha1', treeSha: 'tree1' })),
    loadPublicSnapshot: vi.fn(async () => ({ sha: 'sha1', files: new Map<string, string>() })),
    cache: {
      loadSnapshot: vi.fn(async () => null),
      saveSnapshot: vi.fn(async () => undefined),
      loadLatest: vi.fn(async () => null),
      saveLatest: vi.fn(async () => undefined),
    },
    getSession: vi.fn(async () => null),
    cloneViaRelay: vi.fn(async () => ({ sha: 'sha1', files: new Map<string, string>() })),
    ...overrides,
  };
}

describe('loadRepo phases', () => {
  it('reports checking, downloading, saving and preparing on a public cache miss', async () => {
    const files = filesWithManuscripts([{ id: 'demo', path: 'manuscripts/demo' }]);
    const deps = makeDeps({ loadPublicSnapshot: vi.fn(async () => ({ sha: 'sha1', files })) });
    const onPhase = vi.fn();

    await loadRepo(ROUTE, deps, onPhase);

    expect(deps.resolveCommit).toHaveBeenCalledTimes(1);
    expect(onPhase.mock.calls.map(([phase]) => phase)).toEqual([
      'checking',
      'downloading',
      'saving',
      'preparing',
    ]);
    expect(deps.loadPublicSnapshot).toHaveBeenCalledWith('konsulin-care', 'citizen-science', undefined, {
      sha: 'sha1',
      treeSha: 'tree1',
    });
  });

  it('reports checking then opening on a cache hit without downloading', async () => {
    const cached = filesWithManuscripts([{ id: 'demo', path: 'manuscripts/demo' }]);
    const deps = makeDeps({
      cache: { loadSnapshot: vi.fn(async () => cached), saveSnapshot: vi.fn(async () => undefined) },
    });
    const onPhase = vi.fn();

    await loadRepo(ROUTE, deps, onPhase);

    expect(onPhase.mock.calls.map(([phase]) => phase)).toEqual(['checking', 'opening']);
    expect(deps.loadPublicSnapshot).not.toHaveBeenCalled();
  });
});

describe('loadRepo relay phases', () => {
  it('reports downloading, saving and preparing for the private relay fallback', async () => {
    const files = filesWithManuscripts([{ id: 'demo', path: 'manuscripts/demo' }]);
    const deps = makeDeps({
      resolveCommit: vi.fn(async () => {
        throw new NotFoundError();
      }),
      getSession: vi.fn(async () => ({ login: 'octocat' })),
      cloneViaRelay: vi.fn(async () => ({ sha: 'private-sha', files })),
    });
    const onPhase = vi.fn();

    const result = await loadRepo(ROUTE, deps, onPhase);

    expect(onPhase.mock.calls.map(([phase]) => phase)).toEqual(['downloading', 'saving', 'preparing']);
    expect(deps.cache.saveSnapshot).toHaveBeenCalledWith(
      'konsulin-care',
      'citizen-science',
      'private-sha',
      files,
      { private: true },
    );
    expect(result.sha).toBe('private-sha');
  });
});

describe('loadRepo cache', () => {
  it('returns cached files for the resolved SHA without loading a public snapshot', async () => {
    const cached = filesWithManuscripts([{ id: 'demo', path: 'manuscripts/demo' }]);
    const cache = { loadSnapshot: vi.fn(async () => cached), saveSnapshot: vi.fn(async () => undefined) };
    const deps = makeDeps({ cache });

    const result = await loadRepo(ROUTE, deps);

    expect(cache.loadSnapshot).toHaveBeenCalledWith('konsulin-care', 'citizen-science', 'sha1');
    expect(deps.loadPublicSnapshot).not.toHaveBeenCalled();
    expect(deps.cache.saveSnapshot).not.toHaveBeenCalled();
    expect(result.sha).toBe('sha1');
    expect(await result.workspace.readFile('manuscripts/demo/article.qmd')).toContain('title: Demo');
    expect(result.isOpenDraft).toBe(true);
  });

  it('loads a public snapshot and saves it on a cache miss', async () => {
    const files = filesWithManuscripts([{ id: 'demo', path: 'manuscripts/demo' }]);
    const deps = makeDeps({ loadPublicSnapshot: vi.fn(async () => ({ sha: 'sha1', files })) });

    const result = await loadRepo(ROUTE, deps);

    expect(deps.loadPublicSnapshot).toHaveBeenCalled();
    expect(deps.cache.saveSnapshot).toHaveBeenCalledWith('konsulin-care', 'citizen-science', 'sha1', files);
    expect(result.isOpenDraft).toBe(true);
  });
});

describe('loadRepo fallback', () => {
  it('rethrows NotFoundError for an anonymous viewer', async () => {
    const deps = makeDeps({
      resolveCommit: vi.fn(async () => {
        throw new NotFoundError();
      }),
      getSession: vi.fn(async () => null),
    });

    await expect(loadRepo(ROUTE, deps)).rejects.toBeInstanceOf(NotFoundError);
    expect(deps.cloneViaRelay).not.toHaveBeenCalled();
  });

  it('falls back to the relay clone for a signed-in viewer', async () => {
    const files = filesWithManuscripts([{ id: 'demo', path: 'manuscripts/demo' }]);
    const deps = makeDeps({
      loadPublicSnapshot: vi.fn(async () => {
        throw new NotFoundError();
      }),
      getSession: vi.fn(async () => ({ login: 'octocat' })),
      cloneViaRelay: vi.fn(async () => ({ sha: 'private-sha', files })),
    });

    const result = await loadRepo(ROUTE, deps);

    expect(deps.cloneViaRelay).toHaveBeenCalledWith('konsulin-care', 'citizen-science', undefined);
    expect(result.sha).toBe('private-sha');
    expect(result.isOpenDraft).toBe(true);
    expect(result.manuscripts).toEqual([{ id: 'demo', path: 'manuscripts/demo' }]);
  });
});

describe('loadRepo metadata', () => {
  it('reports no OpenDraft config and no manuscripts without opendraft.yml', async () => {
    const files = new Map([['manuscripts/demo/article.qmd', 'text']]);
    const deps = makeDeps({ loadPublicSnapshot: vi.fn(async () => ({ sha: 'sha1', files })) });

    const result = await loadRepo(ROUTE, deps);

    expect(result.isOpenDraft).toBe(false);
    expect(result.manuscripts).toEqual([]);
  });

  it('exposes a workspace that rejects writes', async () => {
    const deps = makeDeps({
      loadPublicSnapshot: vi.fn(async () => ({
        sha: 'sha1',
        files: new Map([['opendraft.yml', 'manuscripts: []\n']]),
      })),
    });

    const result = await loadRepo(ROUTE, deps);

    await expect(result.workspace.writeFile('x.md', 'x')).rejects.toThrow();
    await expect(result.workspace.deleteFile('opendraft.yml')).rejects.toThrow();
  });
});

describe('cloneViaRelay', () => {
  it('is exported as a lazy default clone', () => {
    expect(typeof cloneViaRelay).toBe('function');
  });
});

/** JSON response double for the GitHub API. */
function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, headers: new Headers(), json: async () => body } as unknown as Response;
}

/** Text response double for raw blob downloads. */
function textResponse(text: string): Response {
  return { ok: true, status: 200, headers: new Headers(), text: async () => text } as unknown as Response;
}

/** Public tree containing a config, an article and one lazy block. */
const PUBLIC_TREE: TreeEntry[] = [
  { type: 'blob', path: 'opendraft.yml', sha: 'sha-yml', size: 10 },
  { type: 'blob', path: 'manuscripts/demo/article.qmd', sha: 'sha-article', size: 10 },
  { type: 'blob', path: 'manuscripts/demo/blocks/001-intro.md', sha: 'sha-block', size: 10 },
];

/** Build a fetch double that serves the given tree and raw blobs. */
function publicFetch(tree: TreeEntry[], sha: string): ReturnType<typeof vi.fn> {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/git/trees/')) return jsonResponse({ tree });
    if (url.endsWith('/opendraft.yml')) return textResponse('manuscripts: []\n');
    if (url.includes('/article.qmd')) return textResponse(`article:${sha}`);
    if (url.includes('/blocks/001-intro.md')) return textResponse(`block:${sha}`);
    throw new Error(`unexpected URL ${url}`);
  });
}

/** In-memory blob cache double shared across snapshot loads. */
function memoryBlobs(): BlobCacheAdapter {
  const stored = new Map<string, string>();
  return {
    get: vi.fn(async (blobSha: string) => stored.get(blobSha) ?? null),
    set: vi.fn(async (blobSha: string, text: string) => {
      stored.set(blobSha, text);
    }),
  };
}

/** Build loadRepo deps wired to the real public loader and a fake fetch. */
function publicDeps(
  fetchFn: ReturnType<typeof vi.fn>,
  blobs: BlobCacheAdapter,
  commit: { sha: string; treeSha: string },
): LoadRepoDeps {
  return makeDeps({
    resolveCommit: vi.fn(async () => commit),
    loadPublicSnapshot: (owner, repo, ref, resolved) =>
      loadPublicSnapshot(owner, repo, ref, fetchFn as unknown as typeof fetch, { commit: resolved, blobs }),
  });
}

/** Count raw.githubusercontent.com calls whose URL contains `fragment`. */
function rawCalls(fetchFn: ReturnType<typeof vi.fn>, fragment: string): unknown[][] {
  return fetchFn.mock.calls.filter(
    ([input]) => String(input).startsWith('https://raw.githubusercontent.com/') && String(input).includes(fragment),
  );
}

describe('loadRepo lazy public blocks', () => {
  it('downloads no block file before one is read', async () => {
    const fetchFn = publicFetch(PUBLIC_TREE, 'sha1');
    const deps = publicDeps(fetchFn, memoryBlobs(), { sha: 'sha1', treeSha: 'tree1' });

    const result = await loadRepo(ROUTE, deps);

    expect(rawCalls(fetchFn, '/blocks/')).toHaveLength(0);
    await expect(result.workspace.listFiles('manuscripts/demo/blocks')).resolves.toEqual(['001-intro.md']);
    expect(rawCalls(fetchFn, '/blocks/')).toHaveLength(0);
    expect(deps.cache.saveSnapshot).toHaveBeenCalledWith(
      'konsulin-care',
      'citizen-science',
      'sha1',
      expect.any(Map),
      { tree: PUBLIC_TREE.map(({ path, sha }) => ({ path, sha })) },
    );
  });

  it('reads a block once and reuses its blob SHA on another commit', async () => {
    const blobs = memoryBlobs();
    const firstFetch = publicFetch(PUBLIC_TREE, 'sha1');
    const first = await loadRepo(ROUTE, publicDeps(firstFetch, blobs, { sha: 'sha1', treeSha: 'tree1' }));
    await expect(first.workspace.readFile('manuscripts/demo/blocks/001-intro.md')).resolves.toBe('block:sha1');
    expect(rawCalls(firstFetch, '/blocks/')).toHaveLength(1);

    const secondFetch = publicFetch(PUBLIC_TREE, 'sha2');
    const second = await loadRepo(ROUTE, publicDeps(secondFetch, blobs, { sha: 'sha2', treeSha: 'tree2' }));
    await expect(second.workspace.readFile('manuscripts/demo/blocks/001-intro.md')).resolves.toBe('block:sha1');
    expect(rawCalls(secondFetch, '/blocks/')).toHaveLength(0);
  });
});
