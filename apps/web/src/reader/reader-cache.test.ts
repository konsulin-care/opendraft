import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { IndexedDBWorkspace } from '@opendraft/workspace';
import { lazyWorkspace } from './lazy-workspace';
import { loadRepo } from './load-repo';
import type { LoadRepoDeps } from './load-repo';
import type { ReaderRoute } from './route';
import {
  COMPLETE_MARKER,
  loadLatest,
  loadSnapshot,
  purgePrivateSnapshots,
  READER_TREE,
  readerWorkspaceId,
  saveLatest,
  saveSnapshot,
} from './reader-cache';

const OWNER = 'Konsulin-Care';
const REPO = 'Citizen-Science';
const SHA = 'ABC123DEF';
const ID = 'reader-konsulin-care-citizen-science-abc123def';

const FILES = new Map<string, string>([
  ['opendraft.yml', 'title: Demo'],
  ['manuscripts/chapter one.qmd', '---\ntitle: One\n---\n'],
  ['README.md', '# Demo'],
]);

describe('readerWorkspaceId', () => {
  it('builds a lowercased reader workspace id', () => {
    expect(readerWorkspaceId(OWNER, REPO, SHA)).toBe(ID);
  });
});

describe('saveSnapshot / loadSnapshot', () => {
  it('returns a saved snapshot without the marker file', async () => {
    await saveSnapshot(OWNER, REPO, SHA, FILES);

    const loaded = await loadSnapshot(OWNER, REPO, SHA);

    expect(loaded).not.toBeNull();
    expect([...(loaded as Map<string, string>).entries()].sort()).toEqual(
      [...FILES.entries()].sort(),
    );
    expect(loaded?.has(COMPLETE_MARKER)).toBe(false);
  });

  it('returns null for an unknown sha', async () => {
    await saveSnapshot(OWNER, REPO, SHA, FILES);

    await expect(loadSnapshot(OWNER, REPO, 'othersha')).resolves.toBeNull();
  });

  it('returns null for a snapshot written without the completion marker', async () => {
    const partialSha = 'NOMARKER';
    const workspace = new IndexedDBWorkspace(readerWorkspaceId(OWNER, REPO, partialSha));
    await workspace.writeFile('opendraft.yml', 'title: Broken');
    await workspace.close();

    await expect(loadSnapshot(OWNER, REPO, partialSha)).resolves.toBeNull();
  });
});

describe('snapshot tree manifest', () => {
  it('stores the tree and lets a cached open list blocks without downloads', async () => {
    const tree = [
      { path: 'opendraft.yml', sha: 'sha-yml' },
      { path: 'manuscripts/chapter one.qmd', sha: 'sha-chapter' },
      { path: 'manuscripts/demo/blocks/001-intro.md', sha: 'sha-block' },
    ];
    await saveSnapshot(OWNER, REPO, SHA, FILES, { tree });

    const loaded = await loadSnapshot(OWNER, REPO, SHA);
    const workspace = new IndexedDBWorkspace(readerWorkspaceId(OWNER, REPO, SHA));
    await expect(workspace.readFile(READER_TREE)).resolves.toBe(JSON.stringify(tree));
    await workspace.close();

    expect(loaded?.tree).toEqual(tree);
    expect(loaded?.has('manuscripts/demo/blocks/001-intro.md')).toBe(false);

    const fetchBlob = vi.fn(async () => 'block');
    const lazy = lazyWorkspace({ entries: tree, eager: loaded ?? new Map(), fetchBlob });
    await expect(lazy.listFiles('manuscripts/demo/blocks')).resolves.toEqual(['001-intro.md']);
    expect(fetchBlob).not.toHaveBeenCalled();
  });
});

describe('saveLatest / loadLatest', () => {
  it('returns the saved sha regardless of owner, repo and ref letter case', async () => {
    const sha = 'LATESTSHA1';
    await saveSnapshot(OWNER, REPO, sha, FILES);
    await saveLatest('Konsulin-Care', 'Citizen-Science', 'Main', sha);

    await expect(loadLatest('konsulin-care', 'citizen-science', 'MAIN')).resolves.toBe(sha);
  });

  it('uses HEAD for an undefined ref', async () => {
    const sha = 'LATESTSHA2';
    await saveSnapshot(OWNER, REPO, sha, FILES);
    await saveLatest(OWNER, REPO, undefined, sha);

    await expect(loadLatest(OWNER, REPO, 'head')).resolves.toBe(sha);
  });

  it('returns null when no pointer exists', async () => {
    await expect(loadLatest(OWNER, REPO, 'missing')).resolves.toBeNull();
  });

  it('returns null when the pointed snapshot is incomplete', async () => {
    const partialSha = 'LATESTNOMARKER';
    const workspace = new IndexedDBWorkspace(readerWorkspaceId(OWNER, REPO, partialSha));
    await workspace.writeFile('opendraft.yml', 'title: Broken');
    await workspace.close();
    await saveLatest(OWNER, REPO, 'broken', partialSha);

    await expect(loadLatest(OWNER, REPO, 'broken')).resolves.toBeNull();
  });
});

describe('purgePrivateSnapshots', () => {
  it('deletes snapshots saved with the private flag', async () => {
    const privateSha = 'PRIVATE1';
    await saveSnapshot(OWNER, REPO, privateSha, FILES, { private: true });

    await purgePrivateSnapshots();

    await expect(loadSnapshot(OWNER, REPO, privateSha)).resolves.toBeNull();
  });

  it('keeps snapshots saved without the private flag', async () => {
    const publicSha = 'PUBLIC1';
    await saveSnapshot(OWNER, REPO, publicSha, FILES);

    await purgePrivateSnapshots();

    await expect(loadSnapshot(OWNER, REPO, publicSha)).resolves.not.toBeNull();
  });
});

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

/** Build loadRepo deps whose cache points at `sha` and returns `cached`. */
function latestDeps(
  cached: Map<string, string>,
  sha: string,
  overrides: Partial<LoadRepoDeps> = {},
): LoadRepoDeps {
  return {
    resolveCommit: vi.fn(async () => ({ sha: 'sha1', treeSha: 'tree1' })),
    loadPublicSnapshot: vi.fn(async () => ({ sha, files: new Map<string, string>() })),
    cache: {
      loadSnapshot: vi.fn(async () => cached),
      saveSnapshot: vi.fn(async () => undefined),
      loadLatest: vi.fn(async () => sha),
      saveLatest: vi.fn(async () => undefined),
    },
    getSession: vi.fn(async () => null),
    cloneViaRelay: vi.fn(async () => ({ sha, files: new Map<string, string>() })),
    ...overrides,
  };
}

describe('loadRepo latest snapshot', () => {
  it('opens the stored latest snapshot without resolving or downloading', async () => {
    const cached = filesWithManuscripts([{ id: 'demo', path: 'manuscripts/demo' }]);
    const deps = latestDeps(cached, 'cached-sha');
    const onPhase = vi.fn();

    const result = await loadRepo(ROUTE, deps, onPhase);

    expect(onPhase.mock.calls.map(([phase]) => phase)).toEqual(['opening']);
    expect(deps.resolveCommit).not.toHaveBeenCalled();
    expect(deps.loadPublicSnapshot).not.toHaveBeenCalled();
    expect(result.sha).toBe('cached-sha');
  });

  it('reports the new SHA when the update check sees a different commit', async () => {
    const cached = filesWithManuscripts([{ id: 'demo', path: 'manuscripts/demo' }]);
    const deps = latestDeps(cached, 'cached-sha', {
      resolveCommit: vi.fn(async () => ({ sha: 'new-sha', treeSha: 'tree2' })),
    });

    const result = await loadRepo(ROUTE, deps);

    await expect(result.checkForUpdate?.()).resolves.toBe('new-sha');
  });

  it('reports no update when the update check sees the cached commit', async () => {
    const cached = filesWithManuscripts([{ id: 'demo', path: 'manuscripts/demo' }]);
    const deps = latestDeps(cached, 'cached-sha', {
      resolveCommit: vi.fn(async () => ({ sha: 'cached-sha', treeSha: 'tree1' })),
    });

    const result = await loadRepo(ROUTE, deps);

    await expect(result.checkForUpdate?.()).resolves.toBeNull();
  });
});

describe('loadRepo fresh load', () => {
  it('ignores the pointer with fresh: true and updates it after loading', async () => {
    const files = filesWithManuscripts([{ id: 'demo', path: 'manuscripts/demo' }]);
    const cache = {
      loadSnapshot: vi.fn(async () => null),
      saveSnapshot: vi.fn(async () => undefined),
      loadLatest: vi.fn(async () => 'cached-sha'),
      saveLatest: vi.fn(async () => undefined),
    };
    const deps = latestDeps(files, 'cached-sha', {
      resolveCommit: vi.fn(async () => ({ sha: 'new-sha', treeSha: 'tree2' })),
      loadPublicSnapshot: vi.fn(async () => ({ sha: 'new-sha', files })),
      cache,
    });

    const result = await loadRepo(ROUTE, deps, undefined, { fresh: true });

    expect(cache.loadLatest).not.toHaveBeenCalled();
    expect(result.sha).toBe('new-sha');
    expect(cache.saveLatest).toHaveBeenCalledWith('konsulin-care', 'citizen-science', undefined, 'new-sha');
  });
});
