/**
 * Save integration tests: a moved remote draft is either merged into a
 * two-parent commit and pushed, or saved as a conflict session for later.
 */
import { webcrypto } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import { mergeTree, resolveTree } from '@opendraft/manuscript';
import type { ConflictHunk, TreeMerge } from '@opendraft/manuscript';
import { integrateRemote } from './integrate';
import type { IntegrateDeps } from './integrate';
import {
  createConflictSessionStore,
  createMemoryConflictStorage,
} from './session-store';

// The jsdom test environment lacks Web Crypto's subtle API used by hunk ids.
vi.stubGlobal('crypto', webcrypto);

const BRANCH = 'od-octocat/paper';
const PATH = 'manuscripts/paper/article.qmd';
const BASE = `# Paper

Original first paragraph.

Original second paragraph.
`;
const REMOTE_CLEAN = `# Paper

Remote first paragraph.

Original second paragraph.
`;
const LOCAL_CLEAN = `# Paper

Original first paragraph.

Local second paragraph.
`;
const REMOTE_CONFLICT = `# Paper

Remote first paragraph.

Original second paragraph.
`;
const LOCAL_CONFLICT = `# Paper

Local first paragraph.

Original second paragraph.
`;

/** Build a pushed draft source. */
function source(): ProjectSourceGitHub {
  return {
    kind: 'github',
    owner: 'octocat',
    repo: 'draft',
    branch: BRANCH,
    upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
    private: false,
    pushed: true,
    syncedSha: 'synced-sha',
    digest: {},
    pullNumber: null,
  };
}

/** Build a project record around the draft source. */
function record(): ProjectRecord {
  return {
    id: 'project-1',
    name: 'draft',
    source: source(),
    createdAt: 1,
    lastOpenedAt: 1,
  };
}

/** Collect the conflict hunks of a merge. */
function hunks(merge: TreeMerge): ConflictHunk[] {
  return merge.files.flatMap((file) =>
    file.segments.flatMap((segment) =>
      segment.kind === 'conflict' ? [segment.hunk] : [],
    ),
  );
}

interface DepsResult {
  deps: IntegrateDeps;
  store: ReturnType<typeof createConflictSessionStore>;
  saveSession: ReturnType<typeof vi.spyOn>;
}

/** Build integration dependencies around actual merge functions. */
function makeDeps(remoteText: string, localText: string): DepsResult {
  const project = record();
  const store = createConflictSessionStore(createMemoryConflictStorage());
  const saveSession = vi.spyOn(store, 'saveSession');
  const trees = new Map<string, Map<string, string>>([
    ['base-sha', new Map([[PATH, BASE]])],
    ['remote-sha', new Map([[PATH, remoteText]])],
  ]);
  const deps: IntegrateDeps = {
    registry: {
      get: vi.fn(async () => project),
      setSource: vi.fn(async () => project),
    },
    openRepo: vi.fn(async () => ({ fs: {}, dir: '/repo', branch: BRANCH })),
    fetch: vi.fn(async () => undefined),
    remoteHead: vi.fn(async () => 'remote-sha'),
    headSha: vi.fn(async () => 'local-sha'),
    findMergeBaseDeepening: vi.fn(async () => 'base-sha'),
    readCommitFiles: vi.fn(async (_fs, _dir, oid) => trees.get(oid) ?? new Map()),
    readWorkingFiles: vi.fn(async () => new Map([[PATH, localText]])),
    mergeTree: (sides) => mergeTree(sides),
    resolveTree: (merge, decisions) => resolveTree(merge, decisions),
    commitTree: vi.fn(async () => 'merge-sha'),
    push: vi.fn(async () => undefined),
    listPathAuthors: vi.fn(async () => [
      { name: 'Ava', timestamp: 1_700_000_000 },
      { name: 'Ben', timestamp: 1_700_000_100 },
    ]),
    checkoutToWorkspace: vi.fn(async () => undefined),
    relayUrl: vi.fn((owner: string, repo: string) => `${owner}/${repo}.git`),
    sessionStore: store,
    author: { name: 'Mona Lisa', email: 'mona@example.com' },
  };
  return { deps, store, saveSession };
}

describe('integrateRemote clean divergence', () => {
  it('commits [HEAD, remote], pushes and returns the merged authors', async () => {
    const { deps } = makeDeps(REMOTE_CLEAN, LOCAL_CLEAN);

    const result = await integrateRemote('project-1', deps);

    expect(deps.fetch).toHaveBeenCalledWith({}, '/repo', 'octocat/draft.git', BRANCH);
    expect(deps.commitTree).toHaveBeenCalledWith(
      {},
      '/repo',
      expect.objectContaining({
        branch: BRANCH,
        parents: ['local-sha', 'remote-sha'],
        baseTree: 'remote-sha',
      }),
    );
    const options = vi.mocked(deps.commitTree).mock.calls[0][2];
    expect(options.files.get(PATH)).toBe(
      `# Paper

Remote first paragraph.

Local second paragraph.
`,
    );
    expect(deps.push).toHaveBeenCalledWith({}, '/repo', 'octocat/draft.git', BRANCH);
    expect(deps.registry.setSource).toHaveBeenCalledWith(
      'project-1',
      expect.objectContaining({ pushed: true, syncedSha: 'merge-sha' }),
    );
    expect(result).toEqual({
      kind: 'merged',
      sha: 'merge-sha',
      authors: ['Ava', 'Ben'],
    });
  });
});

describe('integrateRemote overlapping edits', () => {
  it('saves a conflict session and leaves the branch and remote untouched', async () => {
    const { deps, store } = makeDeps(REMOTE_CONFLICT, LOCAL_CONFLICT);

    const result = await integrateRemote('project-1', deps);

    expect(result).toEqual({ kind: 'conflicted', count: 1 });
    expect(deps.commitTree).not.toHaveBeenCalled();
    expect(deps.push).not.toHaveBeenCalled();
    expect(deps.registry.setSource).not.toHaveBeenCalled();

    const session = await store.loadSession();
    expect(session).toMatchObject({
      kind: 'save',
      baseSha: 'base-sha',
      localSha: 'local-sha',
      remoteSha: 'remote-sha',
      branch: BRANCH,
    });
    expect(hunks(session!.merge)).toHaveLength(1);
    expect(session!.authors[PATH]).toEqual([
      { name: 'Ava', timestamp: new Date(1_700_000_000_000).toISOString() },
      { name: 'Ben', timestamp: new Date(1_700_000_100_000).toISOString() },
    ]);
  });
});

describe('integrateRemote stored decisions', () => {
  it('completes the merge without saving another session', async () => {
    const { deps, store, saveSession } = makeDeps(
      REMOTE_CONFLICT,
      LOCAL_CONFLICT,
    );
    await integrateRemote('project-1', deps);
    const session = await store.loadSession();
    const [hunk] = hunks(session!.merge);
    await store.abortSession();
    await store.setDecision(hunk.id, { kind: 'local' });
    saveSession.mockClear();
    vi.mocked(deps.commitTree).mockClear();
    vi.mocked(deps.push).mockClear();

    const result = await integrateRemote('project-1', deps);

    expect(saveSession).not.toHaveBeenCalled();
    expect(deps.commitTree).toHaveBeenCalledTimes(1);
    const options = vi.mocked(deps.commitTree).mock.calls[0][2];
    expect(options.parents).toEqual(['local-sha', 'remote-sha']);
    expect(options.baseTree).toBe('remote-sha');
    expect(options.files.get(PATH)).toBe(LOCAL_CONFLICT);
    expect(deps.push).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      kind: 'merged',
      sha: 'merge-sha',
      authors: ['Ava', 'Ben'],
    });
  });
});

describe('integrateRemote binary files', () => {
  it('keeps the repo bytes of a binary under manuscripts/ when the workspace copy differs', async () => {
    const { deps } = makeDeps(REMOTE_CLEAN, LOCAL_CLEAN);
    const img = 'manuscripts/paper/fig.png';
    vi.mocked(deps.readWorkingFiles).mockResolvedValue(
      new Map([[PATH, LOCAL_CLEAN], [img, 'corrupt\uFFFD']]),
    );

    await integrateRemote('project-1', deps);

    const options = vi.mocked(deps.commitTree).mock.calls[0][2];
    expect(options.baseTree).toBe('remote-sha');
    expect(options.files.has(img)).toBe(false);
  });
});

describe('integrateRemote already current', () => {
  it('reports current when the remote head matches the synced commit', async () => {
    const { deps } = makeDeps(REMOTE_CLEAN, LOCAL_CLEAN);
    vi.mocked(deps.remoteHead).mockResolvedValue('synced-sha');

    const result = await integrateRemote('project-1', deps);

    expect(result).toEqual({ kind: 'current' });
    expect(deps.commitTree).not.toHaveBeenCalled();
    expect(deps.push).not.toHaveBeenCalled();
  });
});

describe('integrateRemote unpushed draft', () => {
  it('reports current and never fetches a draft branch that was never pushed', async () => {
    const { deps } = makeDeps(REMOTE_CLEAN, LOCAL_CLEAN);
    vi.mocked(deps.registry.get).mockResolvedValue({
      ...record(),
      source: { ...source(), pushed: false },
    });

    const result = await integrateRemote('project-1', deps);

    expect(result).toEqual({ kind: 'current' });
    expect(deps.fetch).not.toHaveBeenCalled();
    expect(deps.commitTree).not.toHaveBeenCalled();
  });
});
