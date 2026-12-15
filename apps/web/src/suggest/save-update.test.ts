/**
 * Save-update tests: the save pipeline merges the upstream default branch
 * after the draft remote integration, pushes the resulting merge, and stops
 * without pushing when the update conflicts.
 */
import { describe, expect, it, vi } from 'vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import type { BffSession } from '../github/bff-client';
import { fileDigest } from './file-diff';
import { saveDraft } from './save';
import type { SaveGitHubDeps } from './save';

const SESSION: BffSession = {
  login: 'octocat',
  id: 42,
  name: 'Mona Lisa',
  expiresAt: '2026-01-01T00:00:00Z',
};

const BRANCH = 'od-octocat/paper';
const CONFIG_OLD = 'project: old\n';
const CONFIG_NEW = 'project: new\n';

/** Build a pushed draft source for the tests. */
function source(overrides: Partial<ProjectSourceGitHub> = {}): ProjectSourceGitHub {
  return {
    kind: 'github',
    owner: 'octocat',
    repo: 'draft',
    branch: BRANCH,
    upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
    private: false,
    pushed: true,
    syncedSha: 'pushed-sha',
    digest: fileDigest(new Map([['opendraft.yml', CONFIG_OLD]])),
    pullNumber: null,
    ...overrides,
  };
}

/** Build a project record around a GitHub source. */
function record(value: ProjectSourceGitHub): ProjectRecord {
  return { id: 'project-1', name: 'draft', source: value, createdAt: 1, lastOpenedAt: 1 };
}

/** Workspace whose scoped files differ from the repository worktree. */
async function editedWorkspace(): Promise<MemoryWorkspace> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile('opendraft.yml', CONFIG_NEW);
  return workspace;
}

/** Workspace matching the repository worktree, so a save has nothing to commit. */
async function unchangedWorkspace(): Promise<MemoryWorkspace> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile('opendraft.yml', CONFIG_OLD);
  return workspace;
}

/**
 * Build save dependencies with an in-memory repository and a mutable head.
 *
 * The update dependency advances the head to the merge commit, which is how
 * the save pipeline notices that the update produced a new tip.
 */
async function makeDeps(
  workspace: MemoryWorkspace,
  options: {
    update?: SaveGitHubDeps['updateFromDefault'];
    integrateRemote?: SaveGitHubDeps['integrateRemote'];
  } = {},
): Promise<{ deps: SaveGitHubDeps; push: ReturnType<typeof vi.fn> }> {
  const files = new Map([['opendraft.yml', CONFIG_OLD]]);
  const project = record(source());
  const push = vi.fn(async () => undefined);
  const deps = {
    registry: {
      get: vi.fn(async () => project),
      setSource: vi.fn(async (id, next) => ({ id, source: next })),
    },
    getWorkspace: vi.fn(async () => workspace),
    clone: vi.fn(async () => ({ sha: 'pushed-sha', fs: {}, dir: '/' })),
    relayUrl: vi.fn((owner: string, repo: string) => `${owner}/${repo}.git`),
    readWorkingFiles: vi.fn(async () => new Map(files)),
    commitFilesOnBranch: vi.fn(async () => 'commit-sha'),
    push,
    session: SESSION,
    openRepo: vi.fn(async () => ({ fs: {}, dir: '/repo', branch: BRANCH })),
    commitWorkspace: vi.fn(async () => 'commit-sha'),
    headSha: vi.fn(async () => 'commit-sha'),
    fetch: vi.fn(async () => undefined),
    remoteHead: vi.fn(async () => null),
    unpushed: vi.fn(async () => []),
    integrateRemote: options.integrateRemote ?? vi.fn(async () => ({ kind: 'current' as const })),
    ...(options.update === undefined ? {} : { updateFromDefault: options.update }),
  } as unknown as SaveGitHubDeps;
  return { deps, push };
}

describe('saveDraft upstream update', () => {
  it('runs the update after a current integration and pushes the resulting merge', async () => {
    const workspace = await editedWorkspace();
    const update = vi.fn(async () => ({
      kind: 'updated' as const,
      sha: 'merge-sha',
      upstreamSha: 'upstream-sha',
    }));
    const { deps, push } = await makeDeps(workspace, { update });

    const result = await saveDraft('project-1', deps);

    expect(deps.integrateRemote).toHaveBeenCalledWith('project-1');
    expect(update).toHaveBeenCalledWith('project-1');
    expect(push).toHaveBeenCalledWith({}, '/repo', 'octocat/draft.git', BRANCH);
    expect(result).toEqual({ kind: 'saved', sha: 'commit-sha' });
  });

  it('still runs the update with no local changes and pushes a pushed draft when updated', async () => {
    const workspace = await unchangedWorkspace();
    const update = vi.fn(async () => ({
      kind: 'updated' as const,
      sha: 'merge-sha',
      upstreamSha: 'upstream-sha',
    }));
    const { deps, push } = await makeDeps(workspace, { update });

    const result = await saveDraft('project-1', deps);

    expect(deps.commitWorkspace).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith('project-1');
    expect(push).toHaveBeenCalledWith({}, '/repo', 'octocat/draft.git', BRANCH);
    expect(result).toEqual({ kind: 'saved', sha: 'commit-sha' });
  });
});

describe('saveDraft upstream update conflicts', () => {
  it('returns conflicted without pushing when the update conflicts', async () => {
    const workspace = await editedWorkspace();
    const update = vi.fn(async () => ({ kind: 'conflicted' as const, count: 2 }));
    const { deps, push } = await makeDeps(workspace, { update });

    const result = await saveDraft('project-1', deps);

    expect(update).toHaveBeenCalledWith('project-1');
    expect(push).not.toHaveBeenCalled();
    expect(result).toEqual({ kind: 'conflicted', count: 2 });
  });

  it('skips the update when the draft-remote integration conflicted', async () => {
    const workspace = await editedWorkspace();
    const update = vi.fn(async () => ({ kind: 'current' as const }));
    const integrateRemote = vi.fn(async () => ({ kind: 'conflicted' as const, count: 1 }));
    const { deps, push } = await makeDeps(workspace, { update, integrateRemote });

    const result = await saveDraft('project-1', deps);

    expect(update).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(result).toEqual({ kind: 'conflicted', count: 1 });
  });
});
