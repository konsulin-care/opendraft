/**
 * Restart sweep tests: the remote branch sweep runs last, sees the stored new
 * draft source, and can never fail or preempt a restart.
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
import type { RestartDeps } from './restart';

vi.stubGlobal('crypto', webcrypto);

const SESSION: BffSession = {
  login: 'octocat',
  id: 42,
  name: 'Mona Lisa',
  expiresAt: '2026-01-01T00:00:00Z',
};

const OLD_BRANCH = 'od-octocat/paper';
const NEW_BRANCH = 'od-octocat/untitled-draft';

/** Build the pushed GitHub source of the draft before the restart. */
function source(): ProjectSourceGitHub {
  return {
    kind: 'github',
    owner: 'konsulin-care',
    repo: 'draft',
    branch: OLD_BRANCH,
    upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
    private: false,
    pushed: true,
    syncedSha: 'pushed-sha',
    digest: {},
    pullNumber: 7,
  };
}

/** Build the project record holding the draft source. */
function record(): ProjectRecord {
  return {
    id: 'project-1',
    name: 'Draft',
    source: source(),
    createdAt: 1,
    lastOpenedAt: 1,
  };
}

/** Build the fake repository used by the restart dependencies. */
function makeRepo() {
  return {
    fs: { name: 'project-fs' },
    dir: '/repo',
    branch: OLD_BRANCH,
    files: new Map<string, string>(),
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
async function makeDeps(): Promise<{
  deps: RestartDeps;
  records: Map<string, ProjectRecord>;
}> {
  const workspace = new MemoryWorkspace();
  const records = new Map<string, ProjectRecord>([['project-1', record()]]);
  const deps: RestartDeps = {
    ...makeOps(workspace, records, makeRepo()),
    clone: vi.fn(async () => ({ sha: 'replayed-sha', files: new Map() })),
    syncFork: vi.fn(async () => undefined),
  };
  return { deps, records };
}

describe('restartSuggestion sweep ordering', () => {
  it('calls the sweep only after the new draft source has been stored', async () => {
    const { deps, records } = await makeDeps();
    const seen: Array<{
      stored: ProjectSourceGitHub | undefined;
      source: ProjectSourceGitHub;
    }> = [];
    deps.sweepBranches = vi.fn(async (next: ProjectSourceGitHub) => {
      const stored = records.get('project-1')?.source;
      seen.push({
        stored: stored?.kind === 'github' ? stored : undefined,
        source: next,
      });
    });

    await restartSuggestion('project-1', deps);

    expect(deps.sweepBranches).toHaveBeenCalledTimes(1);
    expect(seen[0]?.source).toMatchObject({
      branch: NEW_BRANCH,
      pushed: false,
      pullNumber: null,
    });
    expect(seen[0]?.stored).toBe(seen[0]?.source);
  });
});

describe('restartSuggestion sweep failures', () => {
  it('does not fail the restart when the sweep rejects', async () => {
    const { deps } = await makeDeps();
    deps.sweepBranches = vi.fn(async () => {
      throw new Error('sweep failed');
    });

    await expect(restartSuggestion('project-1', deps)).resolves.toMatchObject({
      kind: 'restarted',
      projectId: 'project-1',
      branch: NEW_BRANCH,
    });
  });
});

describe('restartSuggestion failed merge', () => {
  it('leaves the stored source unchanged and never calls the sweep', async () => {
    const { deps, records } = await makeDeps();
    deps.commitTree = vi.fn(async () => {
      throw new Error('merge failure');
    });
    deps.sweepBranches = vi.fn(async () => undefined);

    await expect(restartSuggestion('project-1', deps)).rejects.toThrow(
      'merge failure',
    );

    expect(records.get('project-1')?.source).toMatchObject({
      branch: OLD_BRANCH,
      pushed: true,
      pullNumber: 7,
    });
    expect(deps.sweepBranches).not.toHaveBeenCalled();
  });
});
