/**
 * Finish an update session: a pushed draft pushes a two-parent merge commit,
 * while an unpushed draft keeps a single-parent local commit.
 */
import { webcrypto } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ConflictHunk, Decisions, TreeMerge } from '@opendraft/manuscript';
import { mergeTree } from '@opendraft/manuscript';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import { finishMerge } from './finish';
import type { FinishDeps } from './finish';
import {
  createConflictSessionStore,
  createMemoryConflictStorage,
} from './session-store';

vi.stubGlobal('crypto', webcrypto);

const BRANCH = 'od-octocat/paper';
const PATH = 'manuscripts/paper/article.qmd';
const BASE = `# Paper

Original paragraph.
`;
const REMOTE = `# Paper

Remote paragraph.
`;
const LOCAL = `# Paper

Local paragraph.
`;

/** Build a draft source with the requested push state. */
function source(pushed: boolean): ProjectSourceGitHub {
  return {
    kind: 'github',
    owner: 'octocat',
    repo: 'draft',
    branch: BRANCH,
    upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
    private: false,
    pushed,
    syncedSha: 'synced-sha',
    digest: {},
    pullNumber: null,
  };
}

/** Build a project record around the draft source. */
function record(pushed: boolean): ProjectRecord {
  return {
    id: 'project-1',
    name: 'draft',
    source: source(pushed),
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

/** Build a conflicting merge of the fixture file. */
async function conflictingMerge(): Promise<TreeMerge> {
  return mergeTree({
    base: new Map([[PATH, BASE]]),
    remote: new Map([[PATH, REMOTE]]),
    local: new Map([[PATH, LOCAL]]),
  });
}

/** Decisions that pick the local side for every hunk. */
function localDecisions(merge: TreeMerge): Decisions {
  return Object.fromEntries(hunks(merge).map((hunk) => [hunk.id, { kind: 'local' }]));
}

/** Build finish dependencies over the real session store. */
function makeDeps(pushed: boolean): FinishDeps {
  const project = record(pushed);
  const store = createConflictSessionStore(createMemoryConflictStorage());
  return {
    registry: {
      get: vi.fn(async () => project),
      setSource: vi.fn(async () => project),
    },
    openRepo: vi.fn(async () => ({ fs: {}, dir: '/repo', branch: BRANCH })),
    resolveTree: vi.fn((merge: TreeMerge, decisions: Decisions) => {
      const files = new Map<string, string | null>();
      for (const file of merge.files) {
        for (const segment of file.segments) {
          if (segment.kind === 'conflict' && !decisions[segment.hunk.id]) {
            return null;
          }
        }
        files.set(file.path, LOCAL);
      }
      return files;
    }),
    commitTree: vi.fn(async () => 'merge-sha'),
    push: vi.fn(async () => undefined),
    readWorkingFiles: vi.fn(async () => new Map([[PATH, LOCAL]])),
    checkoutToWorkspace: vi.fn(async () => undefined),
    resetBranch: vi.fn(async () => undefined),
    integrateRemote: vi.fn(async () => ({ kind: 'merged', sha: 'merge-sha' })),
    completeRestart: vi.fn(async () => undefined),
    isNetworkFailure: () => false,
    relayUrl: vi.fn((owner: string, repo: string) => `${owner}/${repo}.git`),
    sessionStore: store,
    author: { name: 'Mona Lisa', email: 'mona@example.com' },
  };
}

/** Persist an update session with decisions for every hunk. */
async function saveUpdateSession(deps: FinishDeps): Promise<void> {
  const merge = await conflictingMerge();
  const decisions = localDecisions(merge);
  for (const [id, resolution] of Object.entries(decisions)) {
    await deps.sessionStore.setDecision(id, resolution);
  }
  await deps.sessionStore.saveSession({
    kind: 'update',
    baseSha: 'base-sha',
    localSha: 'local-sha',
    remoteSha: 'remote-sha',
    branch: BRANCH,
    merge,
    authors: { [PATH]: [{ name: 'Ava', timestamp: new Date(0).toISOString() }] },
    createdAt: new Date(0).toISOString(),
  });
}

describe('finishMerge update session pushed draft', () => {
  it('commits the two-parent merge, pushes and stores the fork base', async () => {
    const deps = makeDeps(true);
    await saveUpdateSession(deps);

    const result = await finishMerge('project-1', deps);

    expect(deps.commitTree).toHaveBeenCalledWith(
      {},
      '/repo',
      expect.objectContaining({
        branch: BRANCH,
        parents: ['local-sha', 'remote-sha'],
        baseTree: 'remote-sha',
        message: 'Merge main into draft',
      }),
    );
    const options = vi.mocked(deps.commitTree).mock.calls[0][2];
    expect(options.files.get(PATH)).toBe(LOCAL);
    expect(deps.push).toHaveBeenCalledWith({}, '/repo', 'octocat/draft.git', BRANCH);
    expect(deps.checkoutToWorkspace).toHaveBeenCalledWith('project-1');
    expect(deps.registry.setSource).toHaveBeenCalledWith(
      'project-1',
      expect.objectContaining({
        pushed: true,
        syncedSha: 'merge-sha',
        forkBase: 'remote-sha',
      }),
    );
    expect(await deps.sessionStore.loadSession()).toBeNull();
    expect(result).toEqual({ kind: 'merged', sha: 'merge-sha' });
  });
});

describe('finishMerge update session unpushed draft', () => {
  it('commits a single-parent merge without pushing and stores the fork base', async () => {
    const deps = makeDeps(false);
    await saveUpdateSession(deps);

    const result = await finishMerge('project-1', deps);

    expect(deps.commitTree).toHaveBeenCalledWith(
      {},
      '/repo',
      expect.objectContaining({
        branch: BRANCH,
        parents: ['remote-sha'],
        baseTree: 'remote-sha',
        message: 'Merge main into draft',
      }),
    );
    expect(deps.push).not.toHaveBeenCalled();
    expect(deps.checkoutToWorkspace).toHaveBeenCalledWith('project-1');
    expect(deps.registry.setSource).toHaveBeenCalledWith(
      'project-1',
      expect.objectContaining({
        pushed: false,
        syncedSha: 'remote-sha',
        forkBase: 'remote-sha',
      }),
    );
    expect(await deps.sessionStore.loadSession()).toBeNull();
    expect(result).toEqual({ kind: 'merged', sha: 'merge-sha' });
  });
});
