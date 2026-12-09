/**
 * Publish round tests: saving a revision through the save pipeline, tagging
 * the pushed commit with the derived round version, listing tag refs for the
 * dialog, and degrading to the untagged commit when tagging or listing fails.
 */
import { describe, expect, it, vi } from 'vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import type { BffSession } from '../github/bff-client';
import type { CreateTagResult } from '../github/bff-review';
import type { TagRef } from '../reader/github-tags';
import { createMemoryDraftStorage, reviewDraftStorageKey } from '../review/draft-store';
import { readSessionMeta, writeSessionMeta } from '../review/session-meta';
import type { SessionMeta } from '../review/session-meta';
import { fileDigest } from './file-diff';
import { publishRound } from './publish-round';
import type { PublishRoundDeps } from './publish-round';
import type { SaveGitHubDeps } from './save';

const SESSION: BffSession = {
  login: 'octocat',
  id: 42,
  name: 'Mona Lisa',
  expiresAt: '2026-01-01T00:00:00Z',
};

const BRANCH = 'od-octocat/paper';
const PUSHED_SHA = '0123456789abcdef0123456789abcdef01234567';
const OLD_SHA = 'fedcba9876543210fedcba9876543210fedcba98';
const DRAFT_KEY = reviewDraftStorageKey('project-1', 'manuscripts/paper');

/** Build a pushed draft source for the tests. */
function source(overrides: Partial<ProjectSourceGitHub> = {}): ProjectSourceGitHub {
  const base: ProjectSourceGitHub = {
    kind: 'github',
    owner: 'octocat',
    repo: 'draft',
    branch: BRANCH,
    upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
    private: false,
    pushed: true,
    syncedSha: 'pushed-sha',
    digest: fileDigest(new Map([['opendraft.yml', 'project: old\n']])),
    pullNumber: null,
  };
  return { ...base, ...overrides };
}

/** Build a project record around a GitHub source. */
function record(value: ProjectSourceGitHub): ProjectRecord {
  return { id: 'project-1', name: 'draft', source: value, createdAt: 1, lastOpenedAt: 1 };
}

/** Workspace that differs from the repository worktree. */
async function editedWorkspace(): Promise<MemoryWorkspace> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile('opendraft.yml', 'project: new\n');
  await workspace.writeFile('manuscripts/paper/article.qmd', '# New\n');
  return workspace;
}

/** Repository worktree matching the edited workspace, so a save is unchanged. */
async function unchangedWorkspace(): Promise<MemoryWorkspace> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile('opendraft.yml', 'project: old\n');
  return workspace;
}

/** Save dependencies around an in-memory repository. */
function saveDeps(workspace: MemoryWorkspace): SaveGitHubDeps {
  const project = record(source());
  return {
    registry: {
      get: vi.fn(async () => project),
      setSource: vi.fn(async (id, next) => ({ id, source: next })),
    },
    getWorkspace: vi.fn(async () => workspace),
    clone: vi.fn(async () => ({ sha: 'pushed-sha', fs: {}, dir: '/' })),
    relayUrl: vi.fn((owner: string, repo: string) => `${owner}/${repo}.git`),
    readWorkingFiles: vi.fn(async () => new Map([['opendraft.yml', 'project: old\n']])),
    commitFilesOnBranch: vi.fn(async () => PUSHED_SHA),
    push: vi.fn(async () => undefined),
    session: SESSION,
    openRepo: vi.fn(async () => ({ fs: {}, dir: '/repo', branch: BRANCH })),
    commitWorkspace: vi.fn(async () => PUSHED_SHA),
    headSha: vi.fn(async () => PUSHED_SHA),
    fetch: vi.fn(async () => undefined),
    remoteHead: vi.fn(async () => null),
    unpushed: vi.fn(async () => []),
    rebaseOnto: vi.fn(async () => ({ tip: PUSHED_SHA, backup: PUSHED_SHA })),
    resolveConflicts: vi.fn(() => ({})),
  };
}

/** Published round dependencies with a scriptable tag API. */
function roundDeps(
  workspace: MemoryWorkspace,
  overrides: Partial<PublishRoundDeps> = {},
): PublishRoundDeps {
  return {
    ...saveDeps(workspace),
    storage: createMemoryDraftStorage(),
    listTagRefs: vi.fn(async () => [] as TagRef[]),
    createTag: vi.fn(async (): Promise<CreateTagResult> => ({ kind: 'created' })),
    ...overrides,
  };
}

describe('publishRound', () => {
  it('saves the revision and tags the pushed commit with the next round version', async () => {
    const createTag = vi.fn(
      async (): Promise<CreateTagResult> => ({ kind: 'created' }),
    );
    const deps = roundDeps(await editedWorkspace(), {
      listTagRefs: vi.fn(async () => [{ name: 'v1.2.3', sha: OLD_SHA }]),
      createTag,
    });

    const result = await publishRound(
      { projectId: 'project-1', manuscriptId: 'paper', roundIndex: 1 },
      deps,
    );

    expect(deps.push).toHaveBeenCalled();
    expect(createTag).toHaveBeenCalledWith('octocat', 'draft', {
      tag: 'v1.3.0',
      sha: PUSHED_SHA,
      message: `Round 1 revision · paper · ${PUSHED_SHA.slice(0, 7)}`,
    });
    expect(result).toEqual({
      kind: 'round',
      sha: PUSHED_SHA,
      tag: 'v1.3.0',
      tags: [
        { name: 'v1.3.0', sha: PUSHED_SHA },
        { name: 'v1.2.3', sha: OLD_SHA },
      ],
      unchanged: false,
    });
  });
});

describe('publishRound tag refs', () => {
  it('returns the tag refs with the new tag first', async () => {
    const deps = roundDeps(await editedWorkspace(), {
      listTagRefs: vi.fn(async () => [
        { name: 'v1.3.0', sha: OLD_SHA },
        { name: 'v1.2.3', sha: OLD_SHA },
      ]),
    });

    const result = await publishRound(
      { projectId: 'project-1', manuscriptId: 'paper', roundIndex: 2 },
      deps,
    );

    expect(result.kind).toBe('round');
    if (result.kind !== 'round') return;
    expect(result.tags.map((ref) => ref.name)).toEqual(['v1.3.1', 'v1.3.0', 'v1.2.3']);
    expect(result.tags[0]).toEqual({ name: 'v1.3.1', sha: PUSHED_SHA });
  });
});

describe('publishRound tag fallbacks', () => {
  it('falls back to the untagged commit when tagging fails', async () => {
    const deps = roundDeps(await editedWorkspace(), {
      listTagRefs: vi.fn(async () => [{ name: 'v1.2.3', sha: OLD_SHA }]),
      createTag: vi.fn(async () => Promise.reject(new Error('tag failed'))),
    });

    const result = await publishRound(
      { projectId: 'project-1', manuscriptId: 'paper', roundIndex: 1 },
      deps,
    );

    expect(result).toEqual({
      kind: 'round',
      sha: PUSHED_SHA,
      tag: null,
      tags: [{ name: 'v1.2.3', sha: OLD_SHA }],
      unchanged: false,
    });
  });

  it('falls back to the untagged commit when tag listing fails', async () => {
    const createTag = vi.fn(async (): Promise<CreateTagResult> => ({ kind: 'created' }));
    const deps = roundDeps(await editedWorkspace(), {
      listTagRefs: vi.fn(async () => Promise.reject(new Error('listing failed'))),
      createTag,
    });

    const result = await publishRound(
      { projectId: 'project-1', manuscriptId: 'paper', roundIndex: 1 },
      deps,
    );

    expect(createTag).not.toHaveBeenCalled();
    expect(result).toEqual({
      kind: 'round',
      sha: PUSHED_SHA,
      tag: null,
      tags: [],
      unchanged: false,
    });
  });
});

describe('publishRound unchanged picker', () => {
  it('creates no tag when the save has nothing new but still lists tag refs', async () => {
    const createTag = vi.fn(async (): Promise<CreateTagResult> => ({ kind: 'created' }));
    const deps = roundDeps(await unchangedWorkspace(), {
      listTagRefs: vi.fn(async () => [{ name: 'v1.2.3', sha: OLD_SHA }]),
      createTag,
    });

    const result = await publishRound(
      { projectId: 'project-1', manuscriptId: 'paper', roundIndex: 2 },
      deps,
    );

    expect(createTag).not.toHaveBeenCalled();
    expect(result).toEqual({
      kind: 'round',
      sha: PUSHED_SHA,
      tag: null,
      tags: [{ name: 'v1.2.3', sha: OLD_SHA }],
      unchanged: true,
    });
  });
});

describe('publishRound review round request', () => {
  it('writes an empty round request for the active manuscript before saving', async () => {
    const storage = createMemoryDraftStorage();
    let stagedBeforeSave: SessionMeta | undefined;
    const base = saveDeps(await editedWorkspace());
    const deps = roundDeps(await editedWorkspace(), {
      ...base,
      storage,
      openRepo: vi.fn(async () => {
        stagedBeforeSave = await readSessionMeta(storage, DRAFT_KEY);
        return { fs: {}, dir: '/repo', branch: BRANCH };
      }),
    });

    await publishRound(
      { projectId: 'project-1', manuscriptId: 'paper', roundIndex: 1 },
      deps,
    );

    expect(stagedBeforeSave?.request).toEqual({});
    expect((await readSessionMeta(storage, DRAFT_KEY)).request).toEqual({});
  });

  it('leaves the staged round request untouched when the save has nothing new', async () => {
    const storage = createMemoryDraftStorage();
    const request = { reviewers: ['sari'], message: 'Please review' };
    await writeSessionMeta(storage, DRAFT_KEY, { request });
    const set = vi.spyOn(storage, 'set');
    const deps = roundDeps(await unchangedWorkspace(), { storage });

    const result = await publishRound(
      { projectId: 'project-1', manuscriptId: 'paper', roundIndex: 2 },
      deps,
    );

    expect(result.kind).toBe('round');
    if (result.kind !== 'round') return;
    expect(result.unchanged).toBe(true);
    expect(set).not.toHaveBeenCalled();
    expect((await readSessionMeta(storage, DRAFT_KEY)).request).toEqual(request);
  });
});
