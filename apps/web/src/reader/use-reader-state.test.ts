import { describe, expect, it, vi } from 'vitest';
import { MemoryWorkspace } from '@opendraft/workspace';
import type { LoadedRepo } from './load-repo';
import type { ReaderRoute } from './route';
import { loadRouteRepo } from './use-reader-state';

/** Build a loaded repository over an empty in-memory workspace. */
function makeRepo(sha: string): LoadedRepo {
  return {
    sha,
    workspace: new MemoryWorkspace(),
    isOpenDraft: false,
    manuscripts: [],
  };
}

/** Build injected reader dependencies with inert defaults and spy hooks. */
function makeDeps(overrides: Record<string, unknown> = {}) {
  return {
    loadRepo: vi.fn(async () => makeRepo('head-sha')),
    getSessionState: vi.fn(async () => ({ session: null, loginEnabled: true })),
    logout: vi.fn(async () => undefined),
    loadProposalContext: vi.fn(async () => ({
      headSha: 'head-sha',
      baseSha: 'base-sha',
      commitShas: new Set<string>(),
    })),
    loadDefaultBranchSessions: vi.fn(async () => ({
      sha: 'main-sha',
      files: new Map<string, string>(),
    })),
    ...overrides,
  };
}

const PLAIN_ROUTE: ReaderRoute = { owner: 'konsulin-care', repo: 'citizen-science' };
const REVIEW_ROUTE: ReaderRoute = { ...PLAIN_ROUTE, review: 7 };
const REQUEST = { fresh: false, nonce: 0 };

describe('loadRouteRepo', () => {
  it('returns the default-branch session files as the trusted map for a proposal route', async () => {
    const files = new Map([
      ['manuscripts/demo/_review/20240101-120000-ana.yml', 'schema: opendraft/review@1\n'],
    ]);
    const deps = makeDeps({
      loadDefaultBranchSessions: vi.fn(async () => ({ sha: 'main-sha', files })),
    });

    const prepared = await loadRouteRepo(REVIEW_ROUTE, deps, REQUEST, () => undefined);

    expect(prepared.trusted).toBe(files);
    expect(deps.loadProposalContext).toHaveBeenCalledWith(
      'konsulin-care',
      'citizen-science',
      7,
    );
  });

  it('returns a null trusted map for a plain route', async () => {
    const deps = makeDeps();

    const prepared = await loadRouteRepo(PLAIN_ROUTE, deps, REQUEST, () => undefined);

    expect(prepared.trusted).toBeNull();
    expect(deps.loadDefaultBranchSessions).not.toHaveBeenCalled();
  });
});

describe('loadRouteRepo since route', () => {
  it('builds the diff base from the snapshot at the since sha for a plain route', async () => {
    const since = 'a'.repeat(40);
    const baseWorkspace = new MemoryWorkspace();
    await baseWorkspace.writeFile('manuscripts/demo/blocks/intro.md', 'base text');
    const baseRepo: LoadedRepo = {
      sha: since,
      workspace: baseWorkspace,
      isOpenDraft: true,
      manuscripts: [{ id: 'demo', path: 'manuscripts/demo' }],
    };
    const deps = makeDeps({
      loadRepo: vi.fn(async (route: ReaderRoute) =>
        route.ref === since ? baseRepo : makeRepo('head-sha'),
      ),
    });
    const route: ReaderRoute = { ...PLAIN_ROUTE, since };

    const prepared = await loadRouteRepo(route, deps, REQUEST, () => undefined);

    expect(prepared.diffBase?.get('blocks/intro.md')).toBe('base text');
    expect(deps.loadRepo).toHaveBeenCalledWith(
      { ...route, ref: since },
      expect.any(Function),
      { fresh: false },
    );
  });
});
