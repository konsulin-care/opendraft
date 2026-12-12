/** Pull-latest tests: the branch head is synced through the project repository. */
import { describe, expect, it, vi } from 'vitest';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import type { BffSession } from '../github/bff-client';
import { fileDigest } from './file-diff';
import { pullLatest } from './restart';
import type { RestartDeps } from './restart';

const SESSION: BffSession = {
  login: 'octocat',
  id: 42,
  name: 'Mona Lisa',
  expiresAt: '2026-01-01T00:00:00Z',
};
const FS = { name: 'project-fs' };
const BRANCH = 'od-octocat/paper';
const HEAD = 'branch-head-sha';
const FILES = new Map([
  ['opendraft.yml', 'project: pulled\n'],
  ['manuscripts/paper/article.qmd', '# Pulled\n'],
  ['README.md', '# Readme\n'],
]);

/** Build the stored GitHub source of a pushed suggestion. */
function source(): ProjectSourceGitHub {
  return {
    kind: 'github',
    owner: 'octocat',
    repo: 'draft',
    branch: BRANCH,
    upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
    private: false,
    pushed: true,
    syncedSha: 'old-sha',
    digest: {},
    pullNumber: 7,
  };
}

/** Build pull-latest dependencies over an already fetched branch head. */
function makeDeps(files: Map<string, string> = FILES): RestartDeps {
  const record: ProjectRecord = {
    id: 'project-1',
    name: 'draft',
    source: source(),
    createdAt: 1,
    lastOpenedAt: 1,
  };
  return {
    registry: {
      get: vi.fn(async () => record),
      setSource: vi.fn(async (id: string, next: ProjectSourceGitHub) => ({
        id,
        source: next,
      })),
    },
    getWorkspace: vi.fn(),
    openRepo: vi.fn(async () => ({ fs: FS, dir: '/repo', branch: BRANCH })),
    commitWorkspace: vi.fn(async () => null),
    checkoutToWorkspace: vi.fn(async () => undefined),
    clone: vi.fn(),
    syncFork: vi.fn(),
    fetch: vi.fn(async () => undefined),
    headSha: vi.fn(async () => 'local-sha'),
    remoteHead: vi.fn(async () => HEAD),
    readWorkingFiles: vi.fn(async () => new Map(files)),
    resetBranch: vi.fn(async () => undefined),
    renameBranch: vi.fn(async () => undefined),
    relayUrl: vi.fn((owner: string, repo: string) => `${owner}/${repo}.git`),
    session: SESSION,
  };
}

describe('pullLatest repository sync', () => {
  it('fetches the suggestion branch and resets the local branch to its head', async () => {
    const deps = makeDeps();

    await pullLatest('project-1', deps);

    expect(deps.fetch).toHaveBeenCalledWith(FS, '/repo', 'octocat/draft.git', BRANCH);
    expect(deps.resetBranch).toHaveBeenCalledWith(FS, '/repo', BRANCH, HEAD);
  });

  it('stores the fetched head with the digest of the fetched files', async () => {
    const deps = makeDeps();

    await pullLatest('project-1', deps);

    expect(deps.registry.setSource).toHaveBeenCalledWith(
      'project-1',
      expect.objectContaining({ syncedSha: HEAD, digest: fileDigest(FILES) }),
    );
  });

  it('keeps the draft branch and its pull request number', async () => {
    const deps = makeDeps();

    const result = await pullLatest('project-1', deps);

    expect(result).toEqual({
      kind: 'restarted',
      projectId: 'project-1',
      branch: BRANCH,
      sha: HEAD,
    });
    expect(deps.registry.setSource).toHaveBeenCalledWith(
      'project-1',
      expect.objectContaining({ branch: BRANCH, pullNumber: 7 }),
    );
  });
});
