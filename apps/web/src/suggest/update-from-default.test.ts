/**
 * Update-from-default tests: a draft behind upstream either merges the
 * default branch locally, stores the advanced fork base, or saves an update
 * conflict session for the existing conflict UI.
 */
import { webcrypto } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import { mergeTree, resolveTree } from '@opendraft/manuscript';
import type { TreeMerge } from '@opendraft/manuscript';
import {
  createConflictSessionStore,
  createMemoryConflictStorage,
} from '../conflicts/session-store';
import { updateFromDefault } from './update-from-default';
import type { UpdateDeps } from './update-from-default';

// The jsdom test environment lacks Web Crypto's subtle API used by hunk ids.
vi.stubGlobal('crypto', webcrypto);

const BRANCH = 'od-octocat/paper';
const PATH = 'manuscripts/paper/article.qmd';
const BASE = `# Paper

Original first paragraph.

Original second paragraph.
`;
const UPSTREAM_CLEAN = `# Paper

Upstream first paragraph.

Original second paragraph.
`;
const LOCAL_CLEAN = `# Paper

Original first paragraph.

Local second paragraph.
`;
const UPSTREAM_CONFLICT = `# Paper

Upstream first paragraph.

Original second paragraph.
`;
const LOCAL_CONFLICT = `# Paper

Local first paragraph.

Original second paragraph.
`;

/** Build a GitHub draft source. */
function source(overrides: Partial<ProjectSourceGitHub> = {}): ProjectSourceGitHub {
  return {
    kind: 'github',
    owner: 'octocat',
    repo: 'draft',
    branch: BRANCH,
    upstream: { owner: 'konsulin-care', repo: 'paper', defaultBranch: 'main' },
    private: false,
    pushed: true,
    syncedSha: 'synced-sha',
    digest: {},
    pullNumber: null,
    ...overrides,
  };
}

/** Build a project record around the draft source. */
function record(sourceValue: ProjectSourceGitHub): ProjectRecord {
  return {
    id: 'project-1',
    name: 'draft',
    source: sourceValue,
    createdAt: 1,
    lastOpenedAt: 1,
  };
}

function conflictHunks(merge: TreeMerge) {
  return merge.files.flatMap((file) =>
    file.segments.flatMap((segment) =>
      segment.kind === 'conflict' ? [segment.hunk] : [],
    ),
  );
}

interface DepsResult {
  deps: UpdateDeps;
  store: ReturnType<typeof createConflictSessionStore>;
  saveSession: ReturnType<typeof vi.spyOn>;
}

/** Build update dependencies around actual merge functions. */
function makeDeps(
  sourceValue: ProjectSourceGitHub,
  upstreamText: string,
  localText: string,
): DepsResult {
  const project = record(sourceValue);
  const store = createConflictSessionStore(createMemoryConflictStorage());
  const saveSession = vi.spyOn(store, 'saveSession');
  const trees = new Map<string, Map<string, string>>([
    ['base-sha', new Map([[PATH, BASE]])],
    ['upstream-sha', new Map([[PATH, upstreamText]])],
  ]);
  const deps: UpdateDeps = {
    registry: {
      get: vi.fn(async () => project),
      setSource: vi.fn(async () => project),
    },
    openRepo: vi.fn(async () => ({ fs: {}, dir: '/repo', branch: BRANCH })),
    fetch: vi.fn(async () => undefined),
    remoteHead: vi.fn(async () => 'upstream-sha'),
    headSha: vi.fn(async () => 'local-sha'),
    findMergeBaseDeepening: vi.fn(async () => 'base-sha'),
    readCommitFiles: vi.fn(async (_fs, _dir, oid) => trees.get(oid) ?? new Map()),
    readWorkingFiles: vi.fn(async () => new Map([[PATH, localText]])),
    mergeTree: (sides) => mergeTree(sides),
    resolveTree: (merge, decisions) => resolveTree(merge, decisions),
    commitTree: vi.fn(async () => 'merge-sha'),
    listPathAuthors: vi.fn(async () => [{ name: 'Ava', timestamp: 1_700_000_000 }]),
    checkoutToWorkspace: vi.fn(async () => undefined),
    relayUrl: vi.fn((owner: string, repo: string) => `${owner}/${repo}.git`),
    sessionStore: store,
    author: { name: 'Mona Lisa', email: 'mona@example.com' },
  };
  return { deps, store, saveSession };
}

describe('updateFromDefault on a pushed draft', () => {
  it('commits [local, upstream] with the upstream base tree and no push', async () => {
    const { deps } = makeDeps(
      source({ forkBase: 'base-sha' }),
      UPSTREAM_CLEAN,
      LOCAL_CLEAN,
    );

    const result = await updateFromDefault('project-1', deps);

    expect(deps.fetch).toHaveBeenCalledWith(
      {},
      '/repo',
      'konsulin-care/paper.git',
      'main',
    );
    expect(deps.commitTree).toHaveBeenCalledWith(
      {},
      '/repo',
      expect.objectContaining({
        branch: BRANCH,
        parents: ['local-sha', 'upstream-sha'],
        baseTree: 'upstream-sha',
        message: 'Merge main into draft',
        author: { name: 'Mona Lisa', email: 'mona@example.com' },
      }),
    );
    const options = vi.mocked(deps.commitTree).mock.calls[0][2];
    expect(options.files.get(PATH)).toBe(
      `# Paper

Upstream first paragraph.

Local second paragraph.
`,
    );
    expect(deps.checkoutToWorkspace).toHaveBeenCalledWith('project-1');
    expect(deps.registry.setSource).toHaveBeenCalledWith(
      'project-1',
      expect.objectContaining({ forkBase: 'upstream-sha', syncedSha: 'synced-sha' }),
    );
    expect(result).toEqual({
      kind: 'updated',
      sha: 'merge-sha',
      upstreamSha: 'upstream-sha',
    });
  });
});

describe('updateFromDefault on an unpushed draft', () => {
  it('commits a single parent on upstream and advances synced and fork base', async () => {
    const { deps } = makeDeps(
      source({ pushed: false, syncedSha: 'base-sha' }),
      UPSTREAM_CLEAN,
      LOCAL_CLEAN,
    );

    const result = await updateFromDefault('project-1', deps);

    const options = vi.mocked(deps.commitTree).mock.calls[0][2];
    expect(options.parents).toEqual(['upstream-sha']);
    expect(options.baseTree).toBe('upstream-sha');
    expect(options.message).toBe('Merge main into draft');
    expect(deps.checkoutToWorkspace).toHaveBeenCalledWith('project-1');
    expect(deps.registry.setSource).toHaveBeenCalledWith(
      'project-1',
      expect.objectContaining({
        forkBase: 'upstream-sha',
        syncedSha: 'upstream-sha',
      }),
    );
    expect(result).toEqual({
      kind: 'updated',
      sha: 'merge-sha',
      upstreamSha: 'upstream-sha',
    });
  });
});

describe('updateFromDefault binary files', () => {
  it('keeps the upstream bytes of a binary under manuscripts/ instead of the workspace string', async () => {
    const { deps } = makeDeps(source({ forkBase: 'base-sha' }), UPSTREAM_CLEAN, LOCAL_CLEAN);
    const img = 'manuscripts/paper/fig.png';
    vi.mocked(deps.readWorkingFiles).mockResolvedValue(
      new Map([[PATH, LOCAL_CLEAN], [img, 'corrupt\uFFFD']]),
    );

    await updateFromDefault('project-1', deps);

    const options = vi.mocked(deps.commitTree).mock.calls[0][2];
    expect(options.baseTree).toBe('upstream-sha');
    expect(options.files.has(img)).toBe(false);
  });
});

describe('updateFromDefault already current', () => {
  it('returns current without committing when upstream matches forkBase', async () => {
    const { deps } = makeDeps(
      source({ forkBase: 'upstream-sha' }),
      UPSTREAM_CLEAN,
      LOCAL_CLEAN,
    );

    const result = await updateFromDefault('project-1', deps);

    expect(result).toEqual({ kind: 'current' });
    expect(deps.commitTree).not.toHaveBeenCalled();
    expect(deps.checkoutToWorkspace).not.toHaveBeenCalled();
    expect(deps.registry.setSource).not.toHaveBeenCalled();
  });

  it('returns current when upstream is already the merge base', async () => {
    const { deps } = makeDeps(
      source({ forkBase: 'base-sha' }),
      UPSTREAM_CLEAN,
      LOCAL_CLEAN,
    );
    vi.mocked(deps.findMergeBaseDeepening).mockResolvedValue('upstream-sha');

    const result = await updateFromDefault('project-1', deps);

    expect(result).toEqual({ kind: 'current' });
    expect(deps.commitTree).not.toHaveBeenCalled();
  });
});

describe('updateFromDefault overlapping edits', () => {
  it('saves an update conflict session and leaves the branch untouched', async () => {
    const { deps, store } = makeDeps(
      source({ forkBase: 'base-sha' }),
      UPSTREAM_CONFLICT,
      LOCAL_CONFLICT,
    );

    const result = await updateFromDefault('project-1', deps);

    expect(result).toEqual({ kind: 'conflicted', count: 1 });
    expect(deps.commitTree).not.toHaveBeenCalled();
    expect(deps.checkoutToWorkspace).not.toHaveBeenCalled();
    expect(deps.registry.setSource).not.toHaveBeenCalled();

    const session = await store.loadSession();
    expect(session).toMatchObject({
      kind: 'update',
      baseSha: 'base-sha',
      localSha: 'local-sha',
      remoteSha: 'upstream-sha',
      branch: BRANCH,
    });
    const hunks = conflictHunks(session!.merge as TreeMerge);
    expect(hunks).toHaveLength(1);
    expect(session!.authors[PATH]).toEqual([
      { name: 'Ava', timestamp: new Date(1_700_000_000_000).toISOString() },
    ]);
  });
});
