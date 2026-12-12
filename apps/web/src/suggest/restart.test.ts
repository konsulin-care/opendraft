/** Restart merge tests: WIP commit, three-way merge, session or branch reset. */
import { webcrypto } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { ProjectRecord, ProjectSourceGitHub } from '@opendraft/workspace';
import { mergeTree, resolveTree } from '@opendraft/manuscript';
import type { TreeMerge } from '@opendraft/manuscript';
import type { BffSession } from '../github/bff-client';
import {
  createConflictSessionStore,
  createMemoryConflictStorage,
} from '../conflicts/session-store';
import type { SessionStore } from '../conflicts/session-store';
import { isSuggestionPath, fileDigest } from './file-diff';
import { RESTART_COMMIT_MESSAGE, restartSuggestion } from './restart';
import type { RestartDeps, RestartRepo } from './restart';

vi.stubGlobal('crypto', webcrypto);
const SESSION: BffSession = {
  login: 'Octocat',
  id: 42,
  name: 'Mona Lisa',
  expiresAt: '2026-01-01T00:00:00Z',
};
const OLD_BRANCH = 'od-octocat/paper';
const NEW_BRANCH = 'od-octocat/untitled-draft';
const LAST_PUSHED = 'pushed-sha';
const REMOTE = 'remote-sha';
const MERGE_BASE = 'merge-base-sha';
const LOCAL_MERGE = 'local-merge-sha';
const ARTICLE = 'manuscripts/paper/article.qmd';
const ADDED = 'manuscripts/paper/upstream.md';
const BASE_ARTICLE = '# Accepted version\n';
const LOCAL_ARTICLE = '# My version\n';
function source(
  overrides: Partial<ProjectSourceGitHub> = {},
): ProjectSourceGitHub {
  return {
    kind: 'github',
    owner: 'octocat',
    repo: 'draft',
    branch: OLD_BRANCH,
    upstream: { owner: 'konsulin-care', repo: 'draft', defaultBranch: 'main' },
    private: false,
    pushed: true,
    syncedSha: LAST_PUSHED,
    digest: fileDigest(new Map([['opendraft.yml', 'project: old\n']])),
    pullNumber: 7,
    ...overrides,
  };
}
function record(value: ProjectSourceGitHub): ProjectRecord {
  return {
    id: 'project-1',
    name: 'draft',
    source: value,
    createdAt: 1,
    lastOpenedAt: 1,
  };
}
interface FakeRepo extends RestartRepo { files: Map<string, string> }
/** Commit trees keyed by sha, as the fake git object database. */
type Trees = Map<string, Map<string, string>>;
function baseFiles(): Map<string, string> {
  return new Map([
    ['opendraft.yml', 'project: old\n'], [ARTICLE, BASE_ARTICLE],
    ['manuscripts/paper/remove.md', '# Remove\n'], ['README.md', '# Old readme\n'],
  ]);
}
async function editedWorkspace(): Promise<MemoryWorkspace> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile('opendraft.yml', 'project: edited\n');
  await workspace.writeFile(ARTICLE, LOCAL_ARTICLE);
  await workspace.writeFile('README.md', '# Local readme\n');
  return workspace;
}
async function checkout(workspace: MemoryWorkspace, files: ReadonlyMap<string, string>): Promise<void> {
  const scoped = new Map([...files].filter(([path]) => isSuggestionPath(path)));
  const stale = (await workspace.listAll()).filter((path) => isSuggestionPath(path) && !scoped.has(path));
  for (const path of stale) await workspace.deleteFile(path);
  for (const [path, content] of scoped) await workspace.writeFile(path, content);
}
/** Flatten the conflict segments of every merged file. */
function conflictsOf(merge: TreeMerge) {
  return merge.files.flatMap((file) => file.segments.filter((s) => s.kind === 'conflict'));
}
interface MakeDepsOptions { conflict?: boolean }
type CommitTree = NonNullable<RestartDeps['commitTree']>;
function makeRegistry(records: Map<string, ProjectRecord>): RestartDeps['registry'] {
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

function makeCommitWorkspace(workspace: MemoryWorkspace, repo: FakeRepo): RestartDeps['commitWorkspace'] {
  return vi.fn(async () => {
    for (const path of await workspace.listAll()) {
      if (!isSuggestionPath(path)) continue;
      const content = await workspace.readFile(path);
      if (content !== null) repo.files.set(path, content);
    }
    return 'wip-sha';
  });
}

function makeCommitTree(repo: FakeRepo, trees: Trees): ReturnType<typeof vi.fn<CommitTree>> {
  return vi.fn<CommitTree>(async (_fs, _dir, opts) => {
    if (opts.baseTree !== undefined) repo.files = new Map(trees.get(opts.baseTree) ?? []);
    for (const [path, content] of opts.files) {
      if (content === null) repo.files.delete(path);
      else repo.files.set(path, content);
    }
    return 'commit-sha';
  });
}

type GitOps = Pick<
  RestartDeps,
  | 'openRepo' | 'fetch' | 'remoteHead' | 'headSha' | 'readWorkingFiles'
  | 'readCommitFiles' | 'mergeTree' | 'resolveTree' | 'listPathAuthors'
  | 'renameBranch' | 'relayUrl' | 'session' | 'findMergeBaseDeepening' | 'resetBranch'
>;

function makeGitOps(repo: FakeRepo, trees: Trees): GitOps {
  return {
    openRepo: vi.fn(async () => repo),
    fetch: vi.fn(async () => undefined),
    remoteHead: vi.fn(async () => REMOTE),
    headSha: vi.fn(async () => 'wip-sha'),
    readWorkingFiles: vi.fn(async () => new Map(repo.files)),
    readCommitFiles: vi.fn(async (_fs, _dir, oid) => trees.get(oid) ?? new Map()),
    mergeTree: (sides) => mergeTree(sides),
    resolveTree: (merge, decisions) => resolveTree(merge, decisions),
    listPathAuthors: vi.fn(async () => [{ name: 'Ava', timestamp: 1_700_000_000 }]),
    findMergeBaseDeepening: vi.fn(async () => MERGE_BASE),
    resetBranch: vi.fn(async (_fs, _dir, branch, sha) => {
      repo.branch = branch;
      repo.files = new Map(trees.get(sha) ?? []);
    }),
    renameBranch: vi.fn(async (_fs, _dir, _oldName, newName) => {
      repo.branch = newName;
    }),
    relayUrl: vi.fn((owner: string, name: string) => `${owner}/${name}.git`),
    session: SESSION,
  };
}

async function makeDeps(workspace: MemoryWorkspace, options: MakeDepsOptions = {}): Promise<{
  deps: RestartDeps; records: Map<string, ProjectRecord>; repo: FakeRepo;
  store: SessionStore; commitTree: ReturnType<typeof vi.fn<CommitTree>>;
}> {
  const records = new Map([['project-1', record(source())]]);
  const repo: FakeRepo = {
    fs: { name: 'project-fs' },
    dir: '/repo',
    branch: OLD_BRANCH,
    files: baseFiles(),
  };
  const store = createConflictSessionStore(createMemoryConflictStorage());
  const remote = new Map(baseFiles());
  remote.set(ADDED, '# Upstream addition\n');
  remote.set('README.md', '# Upstream readme\n');
  if (options.conflict === true) remote.set(ARTICLE, '# Latest upstream\n');
  const trees: Trees = new Map([
    [REMOTE, remote],
    [MERGE_BASE, baseFiles()],
    [LOCAL_MERGE, new Map([...baseFiles(), [ARTICLE, LOCAL_ARTICLE]])],
  ]);
  const commitTree = makeCommitTree(repo, trees);
  const deps: RestartDeps = {
    ...makeGitOps(repo, trees),
    registry: makeRegistry(records),
    getWorkspace: vi.fn(async () => workspace),
    commitWorkspace: makeCommitWorkspace(workspace, repo),
    checkoutToWorkspace: vi.fn(async () => checkout(workspace, repo.files)),
    commitTree,
    sessionStore: store,
    author: { name: 'Mona Lisa', email: 'mona@example.com' },
    clone: vi.fn(async () => ({ sha: REMOTE, files: new Map(repo.files) })),
    syncFork: vi.fn(async () => undefined),
  };
  return { deps, records, repo, store, commitTree };
}

describe('clean restart', () => {
  it('commits a single-parent merge on the latest default branch with only unsent edits', async () => {
    const workspace = await editedWorkspace();
    const { deps, repo, commitTree } = await makeDeps(workspace);

    await restartSuggestion('project-1', deps);

    expect(deps.commitWorkspace).toHaveBeenCalledWith('project-1', RESTART_COMMIT_MESSAGE);
    expect(deps.syncFork).toHaveBeenCalledWith('octocat', 'draft', 'main');
    expect(deps.fetch).toHaveBeenCalledWith({ name: 'project-fs' }, '/repo', 'konsulin-care/draft.git', 'main');
    expect(commitTree).toHaveBeenCalledTimes(1);
    const options = commitTree.mock.calls[0][2];
    expect(options.branch).toBe(OLD_BRANCH);
    expect(options.parents).toEqual([REMOTE]);
    expect(options.baseTree).toBe(REMOTE);
    expect(options.files.get(ARTICLE)).toBe(LOCAL_ARTICLE);
    expect(options.files.get('opendraft.yml')).toBe('project: edited\n');
    expect(options.files.get(ADDED)).toBe('# Upstream addition\n');
    expect(repo.files.get('README.md')).toBe('# Upstream readme\n');
  });
});

describe('restart branch reset', () => {
  it('moves to the placeholder branch and resets the stored source', async () => {
    const workspace = await editedWorkspace();
    const { deps, records, repo } = await makeDeps(workspace);
    records.set(
      'project-1',
      record(source({ syncedSha: LAST_PUSHED, forkBase: LAST_PUSHED })),
    );

    const result = await restartSuggestion('project-1', deps);

    expect(deps.renameBranch).toHaveBeenCalledWith({ name: 'project-fs' }, '/repo', OLD_BRANCH, NEW_BRANCH);
    expect(repo.branch).toBe(NEW_BRANCH);
    expect(records.get('project-1')?.source).toMatchObject({
      branch: NEW_BRANCH,
      pushed: false,
      pullNumber: null,
      syncedSha: REMOTE,
      forkBase: REMOTE,
    });
    expect(result).toEqual({ kind: 'restarted', projectId: 'project-1', branch: NEW_BRANCH, sha: 'commit-sha' });
    await expect(workspace.readFile(ARTICLE)).resolves.toBe(LOCAL_ARTICLE);
    await expect(workspace.readFile(ADDED)).resolves.toBe('# Upstream addition\n');
  });
});

describe('restart merge base', () => {
  it('reads the base side from the merge base of the local tip and remote head', async () => {
    const { deps } = await makeDeps(await editedWorkspace());

    await restartSuggestion('project-1', deps);

    expect(deps.findMergeBaseDeepening).toHaveBeenCalledWith({ name: 'project-fs' }, '/repo', 'wip-sha', REMOTE, expect.any(Function));
    expect(deps.readCommitFiles).toHaveBeenCalledWith({ name: 'project-fs' }, '/repo', MERGE_BASE, expect.any(Function));
  });

  it('keeps draft edits when the stored synced sha is a local commit', async () => {
    const { deps, records, repo } = await makeDeps(await editedWorkspace());
    records.set('project-1', record(source({ syncedSha: LOCAL_MERGE })));

    await restartSuggestion('project-1', deps);

    expect(repo.files.get(ARTICLE)).toBe(LOCAL_ARTICLE);
  });
});

describe('restart without local edits', () => {
  it('fast-forwards the draft branch to the remote head', async () => {
    const { deps } = await makeDeps(new MemoryWorkspace());
    deps.findMergeBaseDeepening = vi.fn(async () => 'wip-sha');

    const result = await restartSuggestion('project-1', deps);

    expect(deps.resetBranch).toHaveBeenCalledWith({ name: 'project-fs' }, '/repo', OLD_BRANCH, REMOTE);
    expect(result).toMatchObject({ sha: REMOTE });
  });
});

describe('restart with overlapping edits', () => {
  it('saves a restart session and leaves the branch and source unchanged', async () => {
    const workspace = await editedWorkspace();
    const { deps, records, repo, store, commitTree } = await makeDeps(workspace, { conflict: true });

    const result = await restartSuggestion('project-1', deps);

    expect(result).toEqual({ kind: 'conflicted' });
    expect(commitTree).not.toHaveBeenCalled();
    expect(deps.renameBranch).not.toHaveBeenCalled();
    expect(deps.registry.setSource).not.toHaveBeenCalled();
    expect(repo.branch).toBe(OLD_BRANCH);
    await expect(workspace.readFile(ARTICLE)).resolves.toBe(LOCAL_ARTICLE);

    const session = await store.loadSession();
    expect(session).toMatchObject({
      kind: 'restart',
      baseSha: MERGE_BASE,
      localSha: 'wip-sha',
      remoteSha: REMOTE,
      branch: OLD_BRANCH,
    });
    const conflicts = conflictsOf(session!.merge);
    expect(conflicts).toHaveLength(1);
    expect(session!.authors[ARTICLE]).toEqual([
      { name: 'Ava', timestamp: new Date(1_700_000_000_000).toISOString() },
    ]);    expect(records.get('project-1')?.source).toEqual(source());
  });
});
