/**
 * Finish and abort tests: a save session becomes a pushed two-parent commit, a
 * rejected push re-integrates the moved remote, and an abort restores the
 * pre-merge branch while keeping the decisions.
 */
import { webcrypto } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import type { ConflictHunk, Decisions, TreeMerge } from '@opendraft/manuscript';
import { mergeTree } from '@opendraft/manuscript';
import { abortMerge, finishMerge } from './finish';
import type { FinishDeps } from './finish';
import {
  createConflictSessionStore,
  createMemoryConflictStorage,
} from './session-store';

// The jsdom test environment lacks Web Crypto's subtle API used by hunk ids.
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

interface Harness {
  deps: FinishDeps;
  store: ReturnType<typeof createConflictSessionStore>;
}

/** Build finish dependencies over the real session store. */
function makeDeps(): Harness {
  const project = record();
  const store = createConflictSessionStore(createMemoryConflictStorage());
  const deps: FinishDeps = {
    registry: {
      get: vi.fn(async () => project),
      setSource: vi.fn(async () => project),
    },
    openRepo: vi.fn(async () => ({ fs: {}, dir: '/repo', branch: BRANCH })),
    resolveTree: vi.fn((merge: TreeMerge, decisions: Decisions) => {
      const files = new Map<string, string | null>();
      for (const file of merge.files) {
        for (const segment of file.segments) {
          if (segment.kind === 'conflict') {
            const decision = decisions[segment.hunk.id];
            if (!decision) return null;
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
  return { deps, store };
}

/** Persist a save session with decisions for every hunk. */
async function saveDecidedSession(
  store: ReturnType<typeof createConflictSessionStore>,
  kind: 'save' | 'restart' = 'save',
): Promise<{ merge: TreeMerge; decisions: Decisions }> {
  const merge = await conflictingMerge();
  const decisions = localDecisions(merge);
  for (const [id, resolution] of Object.entries(decisions)) {
    await store.setDecision(id, resolution);
  }
  await store.saveSession({
    kind,
    baseSha: 'base-sha',
    localSha: 'local-sha',
    remoteSha: 'remote-sha',
    branch: BRANCH,
    merge,
    authors: { [PATH]: [{ name: 'Ava', timestamp: new Date(0).toISOString() }] },
    createdAt: new Date(0).toISOString(),
  });
  return { merge, decisions };
}

describe('finishMerge save session', () => {
  it('commits the resolved files, pushes and clears the session', async () => {
    const { deps } = makeDeps();
    const { merge } = await saveDecidedSession(deps.sessionStore);
    expect(hunks(merge)).toHaveLength(1);

    const result = await finishMerge('project-1', deps);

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
    expect(options.files.get(PATH)).toBe(LOCAL);
    expect(deps.push).toHaveBeenCalledWith({}, '/repo', 'octocat/draft.git', BRANCH);
    expect(deps.checkoutToWorkspace).toHaveBeenCalledWith('project-1');
    expect(deps.registry.setSource).toHaveBeenCalledWith(
      'project-1',
      expect.objectContaining({ pushed: true, syncedSha: 'merge-sha' }),
    );
    expect(await deps.sessionStore.loadSession()).toBeNull();
    expect(result).toEqual({ kind: 'merged', sha: 'merge-sha' });
  });
});

describe('finishMerge not-fast-forward push', () => {
  it('re-integrates the remote branch and keeps the earlier decisions', async () => {
    const { deps } = makeDeps();
    const { merge } = await saveDecidedSession(deps.sessionStore);
    const [hunk] = hunks(merge);
    const rejection = Object.assign(new Error('push rejected'), {
      code: 'PushRejectedError',
      data: { reason: 'not-fast-forward' },
    });
    vi.mocked(deps.push).mockRejectedValueOnce(rejection);

    const result = await finishMerge('project-1', deps);

    expect(deps.integrateRemote).toHaveBeenCalledWith('project-1');
    expect(deps.registry.setSource).not.toHaveBeenCalled();
    expect(await deps.sessionStore.loadSession()).toBeNull();
    const kept = await deps.sessionStore.decisionsFor(merge);
    expect(kept[hunk.id]).toEqual({ kind: 'local' });
    expect(result).toEqual({ kind: 'reintegrated' });
  });
});

describe('finishMerge restart session', () => {
  it('delegates to completeRestart and purges the session and decisions', async () => {
    const { deps } = makeDeps();
    const { merge } = await saveDecidedSession(deps.sessionStore, 'restart');

    const result = await finishMerge('project-1', deps);

    expect(deps.completeRestart).toHaveBeenCalledWith(
      'project-1',
      expect.any(Map),
    );
    expect(deps.commitTree).not.toHaveBeenCalled();
    expect(await deps.sessionStore.loadSession()).toBeNull();
    expect(await deps.sessionStore.decisionsFor(merge)).toEqual({});
    expect(result).toEqual({ kind: 'restart' });
  });
});

describe('abortMerge', () => {
  it('restores the pre-merge branch and keeps the decisions', async () => {
    const { deps } = makeDeps();
    const { merge } = await saveDecidedSession(deps.sessionStore);
    const [hunk] = hunks(merge);

    const result = await abortMerge('project-1', deps);

    expect(deps.resetBranch).toHaveBeenCalledWith({}, '/repo', BRANCH, 'local-sha');
    expect(deps.checkoutToWorkspace).toHaveBeenCalledWith('project-1');
    expect(await deps.sessionStore.loadSession()).toBeNull();
    expect(await deps.sessionStore.decisionsFor(merge)).toEqual({
      [hunk.id]: { kind: 'local' },
    });
    expect(result).toEqual({ kind: 'aborted' });
  });
});
