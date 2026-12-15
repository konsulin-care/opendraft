/**
 * Route repository loading: plain routes, compare routes (head ref plus a diff
 * base at the compare merge base) and pull routes (proposal head over the
 * default-branch sessions, diffed at the proposal merge base).
 */

import { describe, expect, it, vi } from 'vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { LoadedRepo } from './load-repo';
import type { ReaderRoute } from './route';
import { loadRouteRepo } from './route-repo';

const MERGE_SHA = 'b'.repeat(40);
const HEAD_SHA = 'c'.repeat(40);
const SESSION_PATH = 'manuscripts/demo/_review/20240101-120000-ana.yml';

/** Build a loaded repository over an empty in-memory workspace. */
function makeRepo(sha: string): LoadedRepo {
  return {
    sha,
    workspace: new MemoryWorkspace(),
    isOpenDraft: false,
    manuscripts: [],
  };
}

/** Build a base snapshot with one manuscript block file and the given text. */
async function makeBaseRepo(sha: string, text: string): Promise<LoadedRepo> {
  const workspace = new MemoryWorkspace();
  await workspace.writeFile('manuscripts/demo/blocks/intro.md', text);
  return {
    sha,
    workspace,
    isOpenDraft: true,
    manuscripts: [{ id: 'demo', path: 'manuscripts/demo' }],
  };
}

/** Build injected route loading dependencies with inert defaults and spy hooks. */
function makeDeps(overrides: Record<string, unknown> = {}) {
  return {
    loadRepo: vi.fn(async (route: ReaderRoute) => makeRepo(route.ref ?? 'default-sha')),
    loadProposalContext: vi.fn(async () => ({
      headSha: HEAD_SHA,
      baseSha: MERGE_SHA,
      commitShas: new Set<string>(),
    })),
    loadDefaultBranchSessions: vi.fn(async () => ({
      sha: 'main-sha',
      files: new Map<string, string>(),
    })),
    compareRefs: vi.fn(async () => ({
      mergeBaseSha: MERGE_SHA,
      commits: [],
      totalCommits: 0,
      files: [],
    })),
    ...overrides,
  };
}

const PLAIN_ROUTE: ReaderRoute = { owner: 'konsulin-care', repo: 'citizen-science' };
const REQUEST = { fresh: false, nonce: 0 };

describe('loadRouteRepo plain route', () => {
  it('loads the route without a diff base or trusted sessions', async () => {
    const deps = makeDeps();

    const prepared = await loadRouteRepo(PLAIN_ROUTE, deps, REQUEST, () => undefined);

    expect(prepared.repo.sha).toBe('default-sha');
    expect(prepared.diffBase).toBeNull();
    expect(prepared.trusted).toBeNull();
    expect(deps.compareRefs).not.toHaveBeenCalled();
    expect(deps.loadProposalContext).not.toHaveBeenCalled();
  });
});

describe('loadRouteRepo compare route', () => {
  it('loads the head at the head ref and the diff base at the compare merge base', async () => {
    const baseRepo = await makeBaseRepo(MERGE_SHA, 'base text');
    const deps = makeDeps({
      loadRepo: vi.fn(async (route: ReaderRoute) =>
        route.ref === MERGE_SHA ? baseRepo : makeRepo(route.ref ?? 'default-sha'),
      ),
    });
    const route: ReaderRoute = {
      ...PLAIN_ROUTE,
      compare: { base: 'main', head: 'feature/x' },
    };
    const prepared = await loadRouteRepo(route, deps, REQUEST, () => undefined);
    expect(prepared.repo.sha).toBe('feature/x');
    expect(prepared.diffBase?.get('manuscripts/demo/blocks/intro.md')).toBe('base text');
    expect(prepared.trusted).toBeNull();
    expect(deps.compareRefs).toHaveBeenCalledWith(
      'konsulin-care',
      'citizen-science',
      'main',
      'feature/x',
    );
    expect(deps.loadRepo).toHaveBeenCalledWith(
      { ...route, ref: 'feature/x' },
      expect.any(Function),
      { fresh: false },
    );
    expect(deps.loadRepo).toHaveBeenCalledWith(
      { ...route, ref: MERGE_SHA },
      expect.any(Function),
      { fresh: false },
    );
  });

  it('loads the head at the default branch for a single-ref compare route', async () => {
    const deps = makeDeps();
    const route: ReaderRoute = { ...PLAIN_ROUTE, compare: { base: 'main' } };
    const prepared = await loadRouteRepo(route, deps, REQUEST, () => undefined);
    expect(prepared.repo.sha).toBe('default-sha');
    expect(deps.compareRefs).toHaveBeenCalledWith(
      'konsulin-care',
      'citizen-science',
      'main',
      'HEAD',
    );
    expect(deps.loadRepo).toHaveBeenCalledWith(route, expect.any(Function), { fresh: false });
  });
});

describe('loadRouteRepo pull route', () => {
  it('loads the head at the pull head sha over default-branch sessions, diffed at its merge base', async () => {
    const baseRepo = await makeBaseRepo(MERGE_SHA, 'base text');
    const files = new Map([[SESSION_PATH, 'schema: opendraft/review@1\n']]);
    const deps = makeDeps({
      loadRepo: vi.fn(async (route: ReaderRoute) =>
        route.ref === MERGE_SHA ? baseRepo : makeRepo(route.ref ?? 'default-sha'),
      ),
      loadDefaultBranchSessions: vi.fn(async () => ({ sha: 'main-sha', files })),
    });
    const route: ReaderRoute = { ...PLAIN_ROUTE, pull: 7 };

    const prepared = await loadRouteRepo(route, deps, REQUEST, () => undefined);

    expect(prepared.repo.sha).toBe(HEAD_SHA);
    expect(await prepared.repo.workspace.readFile(SESSION_PATH)).toBe(
      'schema: opendraft/review@1\n',
    );
    expect(prepared.reviewBase).toBe(HEAD_SHA);
    expect(prepared.trusted).toBe(files);
    expect(prepared.diffBase?.get('manuscripts/demo/blocks/intro.md')).toBe('base text');
    expect(deps.loadProposalContext).toHaveBeenCalledWith(
      'konsulin-care',
      'citizen-science',
      7,
    );
    expect(deps.loadDefaultBranchSessions).toHaveBeenCalledWith(
      'konsulin-care',
      'citizen-science',
    );
    expect(deps.loadRepo).toHaveBeenCalledWith(
      { ...route, ref: HEAD_SHA },
      expect.any(Function),
      { fresh: false },
    );
    expect(deps.loadRepo).toHaveBeenCalledWith(
      { ...route, ref: MERGE_SHA },
      expect.any(Function),
      { fresh: false },
    );
  });
});
