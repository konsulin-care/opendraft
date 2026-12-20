/**
 * Restart sync tests: the fork is only synced when the draft branch lives on a
 * fork, never when it already lives on the upstream repository itself.
 */
import { webcrypto } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import { mergeTree, resolveTree } from '@opendraft/manuscript';
import type { BffSession } from '../github/bff-client';
import {
  createConflictSessionStore,
  createMemoryConflictStorage,
} from '../conflicts/session-store';
import { restartSuggestion } from './restart';
import { completeRestart, restartWithMerge } from './restart-merge';
import type { RestartMergeDeps } from './restart-merge';
import type { RestartDeps } from './restart';

vi.stubGlobal('crypto', webcrypto);

const SESSION: BffSession = {
  login: 'octocat',
  id: 42,
  name: 'Mona Lisa',
  expiresAt: '2026-01-01T00:00:00Z',
};

/** Build a GitHub source whose branch already lives on the upstream. */
function source(owner = 'Konsulin-Care'): ProjectSourceGitHub {
  return {
    kind: 'github',
    owner,
    repo: 'Draft',
    branch: 'od-octocat/paper',
    upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
    private: false,
    pushed: true,
    syncedSha: 'pushed-sha',
    digest: {},
    pullNumber: 7,
  };
}

/** Build the project record holding the upstream-hosted source. */
function record(owner?: string): ProjectRecord {
  return {
    id: 'project-1',
    name: 'Draft',
    source: source(owner),
    createdAt: 1,
    lastOpenedAt: 1,
  };
}

/** Build the fake repository used by the restart dependencies. */
function makeRepo() {
  return {
    fs: { name: 'project-fs' },
    dir: '/repo',
    branch: 'od-octocat/paper',
    files: new Map<string, string>(),
  };
}

/** Build a pending restart session for completeRestart tests. */
function restartSession() {
  return {
    kind: 'restart' as const,
    baseSha: 'pushed-sha',
    localSha: 'wip-sha',
    remoteSha: 'remote-sha',
    branch: 'od-octocat/paper',
    merge: { files: [], deleted: [] },
    authors: {},
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

/** Build an observable registry over the given records. */
function makeRegistry(
  records: Map<string, ProjectRecord>,
): RestartDeps['registry'] {
  return {
    get: vi.fn(async (id: string) => records.get(id)),
    setSource: vi.fn(async (id: string, next: ProjectSourceGitHub) => {
      const existing = records.get(id);
      if (!existing) throw new Error(`missing ${id}`);
      records.set(id, { ...existing, source: next });
      return { id, source: next };
    }),
  };
}

/** Build the git and registry operations of a restart dependency set. */
function makeOps(
  workspace: MemoryWorkspace,
  records: Map<string, ProjectRecord>,
  repo: ReturnType<typeof makeRepo>,
): Omit<RestartDeps, 'syncFork' | 'sweepBranches' | 'clone'> {
  return {
    registry: makeRegistry(records),
    getWorkspace: vi.fn(async () => workspace),
    openRepo: vi.fn(async () => repo),
    commitWorkspace: vi.fn(async () => 'wip-sha'),
    checkoutToWorkspace: vi.fn(async () => undefined),
    fetch: vi.fn(async () => undefined),
    remoteHead: vi.fn(async () => 'remote-sha'),
    headSha: vi.fn(async () => 'wip-sha'),
    readWorkingFiles: vi.fn(async () => new Map(repo.files)),
    readCommitFiles: vi.fn(async () => new Map<string, string>()),
    mergeTree: (sides) => mergeTree(sides),
    resolveTree: (merge, decisions) => resolveTree(merge, decisions),
    commitTree: vi.fn(async (_fs, _dir, opts) => {
      for (const [path, content] of opts.files) {
        if (content === null) repo.files.delete(path);
        else repo.files.set(path, content);
      }
      return 'replayed-sha';
    }),
    listPathAuthors: vi.fn(async () => []),
    findMergeBaseDeepening: vi.fn(async () => 'pushed-sha'),
    resetBranch: vi.fn(async () => undefined),
    renameBranch: vi.fn(async (_fs, _dir, _oldName, newName) => {
      repo.branch = newName;
    }),
    relayUrl: vi.fn((owner: string, name: string) => `${owner}/${name}.git`),
    sessionStore: createConflictSessionStore(createMemoryConflictStorage()),
    session: SESSION,
  };
}

/** Build minimal restart dependencies around an in-memory workspace. */
async function makeDeps(owner?: string): Promise<{
  deps: RestartDeps;
  records: Map<string, ProjectRecord>;
  store: ReturnType<typeof createConflictSessionStore>;
}> {
  const workspace = new MemoryWorkspace();
  const records = new Map<string, ProjectRecord>([['project-1', record(owner)]]);
  const repo = makeRepo();
  const store = createConflictSessionStore(createMemoryConflictStorage());
  const deps: RestartDeps = {
    ...makeOps(workspace, records, repo),
    sessionStore: store,
    clone: vi.fn(async () => ({ sha: 'replayed-sha', files: new Map() })),
    syncFork: vi.fn(async () => undefined),
  };
  return { deps, records, store };
}

describe('restartSuggestion upstream target', () => {
  it('does not sync the fork and still completes the restart', async () => {
    const { deps, records } = await makeDeps();

    const result = await restartSuggestion('project-1', deps);

    expect(deps.syncFork).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      kind: 'restarted',
      projectId: 'project-1',
      branch: 'od-octocat/untitled-draft',
      sha: 'replayed-sha',
    });
    expect(records.get('project-1')?.source).toMatchObject({
      branch: 'od-octocat/untitled-draft',
      pushed: false,
      pullNumber: null,
    });
  });
});

describe('restartSuggestion fork sync failures', () => {
  it('continues with the new draft when syncing the fork fails', async () => {
    const { deps, records } = await makeDeps('octocat');
    deps.syncFork = vi.fn(async () => {
      throw new Error('conflict');
    });

    await restartSuggestion('project-1', deps);

    expect(records.get('project-1')?.source).toMatchObject({
      branch: 'od-octocat/untitled-draft',
      pushed: false,
    });
  });
});

describe('restartWithMerge binary guard', () => {
  it('leaves a binary under manuscripts/ with its upstream bytes', async () => {
    const { deps } = await makeDeps();
    const repo = makeRepo();
    const png = 'manuscripts/a/fig.png';
    repo.files.set(png, 'upstream-bytes');
    const tree = new Map([[png, 'upstream-bytes'], ['opendraft.yml', 'project: x\n']]);
    deps.readCommitFiles = vi.fn(async () => new Map(tree));
    deps.readWorkingFiles = vi.fn(async () => new Map([
      [png, 'corrupt\uFFFD'],
      ['opendraft.yml', 'project: y\n'],
    ]));
    deps.commitTree = vi.fn(async (_fs, _dir, opts) => {
      for (const [path, content] of opts.files) {
        if (content === null) repo.files.delete(path);
        else repo.files.set(path, content);
      }
      return 'merged-sha';
    });

    await restartWithMerge('project-1', source(), repo, deps as unknown as RestartMergeDeps);

    expect(repo.files.get(png)).toBe('upstream-bytes');
    expect(repo.files.get('opendraft.yml')).toBe('project: y\n');
  });
});

describe('restartWithMerge heading spacing', () => {
  it('keeps one blank line after a block heading when the stale local copy lacks it', async () => {
    const { deps } = await makeDeps();
    const repo = makeRepo();
    const block = 'manuscripts/paper/blocks/_intro.qmd';
    const spaced = '# Intro {#sec-intro .deo-intro}\n\nBody text.\n';
    const stale = '# Intro {#sec-intro .deo-intro}\nBody text.\n';
    const tree = new Map([[block, spaced]]);
    deps.readCommitFiles = vi.fn(async () => new Map(tree));
    deps.readWorkingFiles = vi.fn(async () => new Map([[block, stale]]));
    deps.commitTree = vi.fn(async (_fs, _dir, opts) => {
      for (const [path, content] of opts.files) {
        if (content === null) repo.files.delete(path);
        else repo.files.set(path, content);
      }
      return 'merged-sha';
    });

    await restartWithMerge('project-1', source(), repo, deps as unknown as RestartMergeDeps);

    expect(repo.files.get(block)).toBe(spaced);
  });
});

describe('completeRestart heading spacing', () => {
  it('normalizes block files in the resolved files of completeRestart', async () => {
    const { deps, store } = await makeDeps(); await store.saveSession(restartSession());

    await completeRestart(
      'project-1',
      new Map([
        ['manuscripts/paper/blocks/_intro.qmd', '# Intro {#sec-intro .deo-intro}\nBody text.\n'],
        ['opendraft.yml', 'project: edited'],
      ]),
      deps as unknown as RestartMergeDeps,
    );

    expect(deps.commitTree).toHaveBeenCalledWith(
      { name: 'project-fs' },
      '/repo',
      expect.objectContaining({
        files: new Map([
          ['manuscripts/paper/blocks/_intro.qmd', '# Intro {#sec-intro .deo-intro}\n\nBody text.\n'],
          ['opendraft.yml', 'project: edited'],
        ]),
      }),
    );
  });
});

describe('completeRestart', () => {
  it('moves to the placeholder branch with pushed false and no pull request', async () => {
    const { deps, records, store } = await makeDeps();
    await store.saveSession(restartSession());

    const result = await completeRestart(
      'project-1',
      new Map([['opendraft.yml', 'project: edited\n']]),
      deps as unknown as RestartMergeDeps,
    );

    expect(deps.commitTree).toHaveBeenCalledWith(
      { name: 'project-fs' },
      '/repo',
      expect.objectContaining({
        branch: 'od-octocat/paper',
        parents: ['remote-sha'],
        baseTree: 'remote-sha',
      }),
    );
    expect(result).toEqual({
      kind: 'restarted',
      projectId: 'project-1',
      branch: 'od-octocat/untitled-draft',
      sha: 'replayed-sha',
    });
    expect(records.get('project-1')?.source).toMatchObject({
      branch: 'od-octocat/untitled-draft',
      pushed: false,
      pullNumber: null,
      syncedSha: 'remote-sha',
      forkBase: 'remote-sha',
    });
  });
});
